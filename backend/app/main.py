"""Review Insight 后端接口。

启动：uvicorn backend.app.main:app --reload --port 8000
文档：http://127.0.0.1:8000/docs
"""
import json
import mimetypes
import queue
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

# Windows 注册表常把 .js 登记成 text/plain，浏览器会拒绝执行，这里强制改正
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("font/woff2", ".woff2")

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import analysis, llm, report, sentiment
from .aspects import list_lexicons, load_lexicon
from .config import MAX_UPLOAD_MB, MAX_UPLOAD_ROWS, ROOT
from .loader import UploadError, normalize, read_table
from .store import registry

Label = Literal["pos", "neu", "neg"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    registry.load_all()
    yield


app = FastAPI(title="Review Insight", version="0.1.0",
              description="跨境电商英文评论洞察：情感分析、吐槽 / 夸赞点提炼、竞品对比、AI 选品报告",
              lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def _ds(ds_id: str):
    try:
        return registry.get(ds_id)
    except KeyError:
        raise HTTPException(404, f"数据集不存在：{ds_id}")


def _call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except KeyError as e:
        raise HTTPException(404, f"不存在：{e.args[0] if e.args else ''}")
    except ValueError as e:
        raise HTTPException(400, str(e))


# ------------------------------------------------------------------ 基础
@app.get("/api/health", tags=["基础"])
def health():
    return {"ok": True, "llm": llm.available(), "model": sentiment.available(), "datasets": len(registry.list())}


@app.get("/api/model", tags=["基础"], summary="情感模型的训练信息与各方法准确率对比")
def model_metrics():
    return sentiment.metrics()


class ClassifyIn(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=500)
    explain: bool = False


@app.post("/api/classify", tags=["基础"], summary="对任意英文文本做好评 / 差评判断")
def classify(body: ClassifyIn):
    if not sentiment.available():
        raise HTTPException(503, "情感模型未训练（运行 scripts/train_sentiment.py）")
    probs = sentiment.predict_proba(body.texts)
    out = []
    for t, p in zip(body.texts, probs):
        item = {"text": t, "p_pos": round(float(p), 4), "label": sentiment.label_from_proba(p)}
        if body.explain:
            item["explanation"] = sentiment.explain(t)
        out.append(item)
    return {"items": out}


@app.get("/api/lexicons", tags=["基础"], summary="可用的方面词典")
def lexicons():
    return list_lexicons()


# ------------------------------------------------------------------ 数据集
@app.get("/api/datasets", tags=["数据集"])
def datasets():
    return [{"id": d.id, "name": d.name, "kind": d.kind, "reviews": len(d.reviews),
             "products": len(d.product_ids()), "created_at": d.created_at} for d in registry.list()]


@app.get("/api/datasets/{ds_id}", tags=["数据集"])
def dataset_info(ds_id: str):
    return _ds(ds_id).info()


async def _parse_upload(file: UploadFile, mapping: str, lexicon: str):
    raw = await file.read()
    if len(raw) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"文件不能超过 {MAX_UPLOAD_MB}MB")
    try:
        manual = json.loads(mapping) if mapping.strip() else None
        table = read_table(file.filename or "upload.csv", raw)
        if len(table) > MAX_UPLOAD_ROWS:
            raise UploadError(f"最多 {MAX_UPLOAD_ROWS:,} 条评论")
        reviews, used, notes = normalize(table, manual)
        lex = load_lexicon(lexicon)
    except json.JSONDecodeError:
        raise HTTPException(400, "mapping 不是合法的 JSON")
    except FileNotFoundError:
        raise HTTPException(400, f"方面词典不存在：{lexicon}")
    except (UploadError, ValueError) as e:
        raise HTTPException(400, str(e))
    return reviews, used, notes, lex


@app.post("/api/datasets", tags=["数据集"], summary="上传评论文件（CSV / Excel / JSON / JSONL）")
async def upload(file: UploadFile = File(...), name: str = Form(""), lexicon: str = Form("generic"),
                 mapping: str = Form("", description='手动指定列，如 {"text": "Review", "rating": "Stars"}')):
    reviews, used, notes, lex = await _parse_upload(file, mapping, lexicon)
    ds = registry.add_upload(name.strip() or Path(file.filename or "上传数据").stem, reviews, lex,
                             source=file.filename or "", mapping=used, notes=notes)
    return ds.info()


@app.post("/api/datasets/stream", tags=["数据集"],
          summary="上传并分析，逐行返回处理进度（NDJSON），最后一行包含数据集信息")
async def upload_stream(file: UploadFile = File(...), name: str = Form(""), lexicon: str = Form("generic"),
                        mapping: str = Form(""), induce: bool = Form(False)):
    reviews, used, notes, lex = await _parse_upload(file, mapping, lexicon)
    q: queue.Queue = queue.Queue()

    def emit(stage, status, **info):
        q.put({"stage": stage, "status": status, **info})

    def work():
        try:
            n_products = reviews["product_id"].nunique()
            emit("parse", "done", rows=len(reviews), products=int(n_products), notes=notes)
            ds = registry.add_upload(name.strip() or Path(file.filename or "上传数据").stem, reviews, lex,
                                     source=file.filename or "", mapping=used, notes=notes, progress=emit)
            if induce and llm.available():
                emit("induce", "start")
                try:
                    ds = registry.set_lexicon(ds.id, report.induce_lexicon(ds))
                    emit("induce", "done", aspects=len(ds.lexicon.aspects))
                except Exception as e:                       # 归纳失败时沿用原词典
                    emit("induce", "skipped", message=str(e)[:120])
            emit("done", "done", dataset=ds.info())
        except Exception as e:
            emit("error", "error", message=str(e))
        finally:
            q.put(None)

    threading.Thread(target=work, daemon=True).start()

    def lines():
        while (item := q.get()) is not None:
            yield json.dumps(item, ensure_ascii=False, default=str) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/datasets/preview", tags=["数据集"], summary="只解析不保存：查看自动识别的列和前几行")
async def upload_preview(file: UploadFile = File(...), mapping: str = Form("")):
    raw = await file.read()
    try:
        table = read_table(file.filename or "upload.csv", raw)
        reviews, used, notes = normalize(table, json.loads(mapping) if mapping.strip() else None)
    except (UploadError, ValueError) as e:
        raise HTTPException(400, str(e))
    head = reviews.head(5).copy()
    head["date"] = head["date"].astype(str)
    # 按内容推荐方面词典：三成以上评论提到 ice 就用制冰机词典
    ice_share = reviews["text"].str.contains(r"\bice\b", case=False, regex=True).mean() if len(reviews) else 0
    suggested = "ice_maker" if ice_share >= 0.3 else "generic"
    return {"columns": [str(c) for c in table.columns], "rows": len(table), "mapping": used, "notes": notes,
            "suggested_lexicon": suggested,
            "preview": json.loads(head.to_json(orient="records", force_ascii=False))}


@app.delete("/api/datasets/{ds_id}", tags=["数据集"])
def delete_dataset(ds_id: str):
    _ds(ds_id)
    try:
        registry.delete(ds_id)
    except PermissionError as e:
        raise HTTPException(403, str(e))
    return {"ok": True}


@app.post("/api/datasets/{ds_id}/aspects/induce", tags=["数据集"], summary="用 DeepSeek 为上传数据自动归纳方面词典")
def induce_aspects(ds_id: str, apply: bool = True):
    ds = _ds(ds_id)
    try:
        lex = report.induce_lexicon(ds)
    except llm.LLMUnavailable as e:
        raise HTTPException(503, str(e))
    except ValueError as e:
        raise HTTPException(502, str(e))
    if apply:
        try:
            ds = registry.set_lexicon(ds_id, lex)
        except PermissionError as e:
            raise HTTPException(403, str(e))
    return {"applied": apply, "lexicon": lex.to_dict()}


# ------------------------------------------------------------------ 分析
@app.get("/api/datasets/{ds_id}/overview", tags=["分析"], summary="总览：评分分布、好评 / 差评占比")
def overview(ds_id: str, product: str | None = None):
    return _call(analysis.overview, _ds(ds_id), product)


@app.get("/api/datasets/{ds_id}/products", tags=["分析"], summary="各商品概况及主要吐槽 / 夸赞点")
def products(ds_id: str):
    return analysis.products_summary(_ds(ds_id))


@app.get("/api/datasets/{ds_id}/trend", tags=["分析"], summary="评分与差评占比随时间变化")
def trend(ds_id: str, product: str | None = None, freq: Literal["auto", "M", "Q", "Y"] = "auto",
          aspect: str | None = None):
    return _call(analysis.trend, _ds(ds_id), product, freq, aspect)


@app.get("/api/datasets/{ds_id}/keyness", tags=["分析"], summary="关键性分析：差评（或好评）中显著高频的词")
def keyness(ds_id: str, product: str | None = None, target: Label = "neg", reference: Label = "pos",
            top: int = Query(40, ge=1, le=200), min_docs: int = Query(5, ge=1),
            ngram: Literal["all", "uni", "bi"] = "all"):
    if target == reference:
        raise HTTPException(400, "target 和 reference 不能相同")
    return _call(analysis.keyness, _ds(ds_id), product, target, reference, top, min_docs, ngram)


@app.get("/api/datasets/{ds_id}/aspects", tags=["分析"], summary="各方面的吐槽率、夸赞率")
def aspects(ds_id: str, product: str | None = None):
    return _call(analysis.aspects_summary, _ds(ds_id), product)


@app.get("/api/datasets/{ds_id}/aspects/{aspect_id}/examples", tags=["分析"], summary="某方面的代表性原句")
def aspect_examples(ds_id: str, aspect_id: str, product: str | None = None, label: Label = "neg",
                    limit: int = Query(6, ge=1, le=30), verified_only: bool = False):
    return _call(analysis.aspect_examples, _ds(ds_id), aspect_id, product, label, limit, verified_only)


@app.get("/api/datasets/{ds_id}/compare", tags=["分析"], summary="竞品 × 方面 对比矩阵")
def compare(ds_id: str):
    return analysis.compare(_ds(ds_id))


@app.get("/api/datasets/{ds_id}/kwic", tags=["分析"], summary="关键词索引行（concordance）")
def kwic(ds_id: str, term: str, product: str | None = None, label: Label | None = None,
         width: int = Query(60, ge=10, le=200), limit: int = Query(50, ge=1, le=500),
         mode: Literal["auto", "lemma", "text"] = "auto"):
    return _call(analysis.kwic, _ds(ds_id), term, product, label, width, limit, mode)


@app.get("/api/datasets/{ds_id}/reviews", tags=["分析"], summary="评论检索与筛选")
def reviews(ds_id: str, product: str | None = None, label: Label | None = None,
            rating: int | None = Query(None, ge=1, le=5), aspect: str | None = None, q: str | None = None,
            mismatch: bool = False, sort: Literal["helpful", "newest", "oldest", "rating_asc", "rating_desc"] = "helpful",
            limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0)):
    return _call(analysis.reviews, _ds(ds_id), product, label, rating, aspect, q, mismatch, sort, limit, offset)


@app.get("/api/datasets/{ds_id}/reviews/{rid}", tags=["分析"], summary="单条评论详情（含模型判断依据）")
def review_detail(ds_id: str, rid: int):
    return _call(analysis.review_detail, _ds(ds_id), rid)


# ------------------------------------------------------------------ 选品建议
@app.get("/api/datasets/{ds_id}/report", tags=["选品建议"],
         summary="选品建议（Markdown，逐段流式返回；已生成过的直接返回缓存）")
def stream_report(ds_id: str, regenerate: bool = False):
    ds = _ds(ds_id)
    if (regenerate or report.cached_report(ds) is None) and not llm.available():
        raise HTTPException(503, "未配置 DeepSeek API Key，无法生成选品建议")
    return StreamingResponse(report.stream_report(ds, regenerate), media_type="text/plain; charset=utf-8",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ------------------------------------------------------------------ 前端（之后放在 frontend/dist）
FRONTEND = ROOT / "frontend" / "dist"
if FRONTEND.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = FRONTEND / path
        return FileResponse(f if path and f.is_file() else FRONTEND / "index.html")
