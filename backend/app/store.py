"""数据集管理：内置示例数据 + 用户上传的数据（保存在 data/uploads/，重启后仍在）。"""
import datetime as dt
import hashlib
import json
import re
import shutil
import threading
import uuid
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from . import sentiment
from .aspects import Lexicon, load_lexicon
from .config import ASPECT_DIR, CACHE_DIR, SAMPLE_DIR, UPLOAD_DIR
from .textutil import content_terms

SAMPLE_ID = "ice-makers"


@dataclass
class Dataset:
    id: str
    name: str
    kind: str                       # sample | upload
    reviews: pd.DataFrame
    products: dict                  # product_id -> 商品信息
    lexicon: Lexicon
    created_at: str = ""
    source: str = ""
    mapping: dict = field(default_factory=dict)
    notes: list = field(default_factory=list)
    cache: dict = field(default_factory=dict)

    def info(self) -> dict:
        r = self.reviews
        dates = r["date"].dropna()
        return {
            "id": self.id,
            "name": self.name,
            "kind": self.kind,
            "source": self.source,
            "created_at": self.created_at,
            "reviews": int(len(r)),
            "products": [self.product_info(pid) for pid in self.product_ids()],
            "has_rating": bool(r["rating"].notna().any()),
            "date_range": [dates.min().strftime("%Y-%m-%d"), dates.max().strftime("%Y-%m-%d")] if len(dates) else None,
            "lexicon": {"name": self.lexicon.name, "title": self.lexicon.title,
                        "aspects": [a.public() for a in self.lexicon.aspects]},
            "mapping": self.mapping,
            "notes": self.notes,
        }

    def product_ids(self) -> list:
        order = self.reviews["product_id"].value_counts().index.tolist()
        return [p for p in self.products if p in order] + [p for p in order if p not in self.products]

    def product_info(self, pid: str) -> dict:
        p = dict(self.products.get(pid) or {})
        p.setdefault("id", pid)
        p.setdefault("title", pid)
        p["short_name"] = p.get("short_name") or short_name(p)
        return p

    def subset(self, product: str | None = None) -> pd.DataFrame:
        if not product:
            return self.reviews
        if product not in set(self.reviews["product_id"]):
            raise KeyError(product)
        return self.reviews[self.reviews["product_id"] == product]


def short_name(p: dict) -> str:
    brand = (p.get("brand") or "").strip()
    if brand:
        return brand.title() if brand.isupper() and len(brand) > 4 else brand
    # 上传数据的商品名常是整段标题：先在逗号、竖线、括号处截断，再取前 4 个词
    head = re.split(r"[,，|｜(（]| - ", str(p.get("title") or p.get("id")))[0]
    return " ".join(head.split()[:4]) or str(p.get("id"))


def _noop(*_args, **_kwargs):
    pass


def enrich(reviews: pd.DataFrame, lexicon: Lexicon, progress=_noop) -> pd.DataFrame:
    """补充分析用的列：模型情感概率、好评/差评标签、实词集合、命中的方面。

    progress(stage, status, **info) 用于向前端汇报进度：stage 为 sentiment / aspects。
    """
    progress("sentiment", "start", rows=len(reviews))
    df = reviews.copy()
    df["rating"] = pd.to_numeric(df["rating"], errors="coerce")
    df["date"] = pd.to_datetime(df["date"], errors="coerce")
    df["helpful_votes"] = pd.to_numeric(df["helpful_votes"], errors="coerce").fillna(0).astype(int)
    df["title"] = df["title"].fillna("").astype(str)
    df["text"] = df["text"].fillna("").astype(str)
    df["product_id"] = df["product_id"].astype(str)
    if sentiment.available():
        df["p_pos"] = sentiment.predict_proba((df["title"] + ". " + df["text"]).tolist())
    else:
        df["p_pos"] = np.nan
    has_r = df["rating"].notna()
    df["label"] = np.where(has_r, df["rating"].map(lambda r: sentiment.label_from_rating(r) if pd.notna(r) else ""),
                           df["p_pos"].map(lambda p: sentiment.label_from_proba(p) if pd.notna(p) else "neu"))
    df["label_source"] = np.where(has_r, "rating", "model")
    counts = df["label"].value_counts()
    progress("sentiment", "done", pos=int(counts.get("pos", 0)), neg=int(counts.get("neg", 0)),
             neu=int(counts.get("neu", 0)), source="rating" if has_r.all() else "model" if not has_r.any() else "mixed")
    progress("aspects", "start", aspects=len(lexicon.aspects))
    df["terms"] = [content_terms(f"{t}. {x}") for t, x in zip(df["title"], df["text"])]
    df["aspects"] = [lexicon.match(t) for t in df["terms"]]
    df = df.reset_index(drop=True)
    df["rid"] = np.arange(len(df))
    progress("aspects", "done", aspects=len(lexicon.aspects),
             matched=int(df["aspects"].map(bool).sum()))
    return df


class Registry:
    def __init__(self):
        self._lock = threading.Lock()
        self._items: dict[str, Dataset] = {}

    # ---------- 加载
    def load_all(self):
        self.load_sample()
        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        for d in sorted(UPLOAD_DIR.iterdir()):
            if (d / "meta.json").exists():
                try:
                    self._load_upload(d)
                except Exception as e:                      # 坏掉的上传不影响启动
                    print(f"[store] 跳过 {d.name}: {e}")

    def load_sample(self):
        meta = json.loads((SAMPLE_DIR / "ice_makers.products.json").read_text(encoding="utf8"))
        lex = load_lexicon("ice_maker")
        ds = Dataset(id=SAMPLE_ID, name="亚马逊评论最多的 6 款便携制冰机", kind="sample",
                     reviews=self._sample_reviews(lex), products={p["id"]: p for p in meta["products"]},
                     lexicon=lex, source=meta["source"], created_at="2026-12-08")
        self._items[ds.id] = ds

    @staticmethod
    def _sample_reviews(lex: Lexicon) -> pd.DataFrame:
        """示例数据的分析列计算一次后缓存；数据、词典、模型或处理代码有改动时自动重算。"""
        src = SAMPLE_DIR / "ice_makers.reviews.csv.gz"
        here = Path(__file__).parent
        deps = [src, ASPECT_DIR / "ice_maker.json", sentiment.MODEL_FILE,
                here / "textutil.py", here / "aspects.py", here / "store.py"]
        key = hashlib.sha1("|".join(f"{p.name}:{p.stat().st_mtime_ns}:{p.stat().st_size}"
                                    for p in deps if p.exists()).encode()).hexdigest()[:12]
        cache = CACHE_DIR / f"sample_{key}.pkl"
        if cache.exists():
            return pd.read_pickle(cache)
        reviews = enrich(pd.read_csv(src, keep_default_na=False, dtype={"product_id": str}), lex)
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        for old in CACHE_DIR.glob("sample_*.pkl"):
            old.unlink()
        reviews.to_pickle(cache)
        return reviews

    def _load_upload(self, d, progress=_noop):
        meta = json.loads((d / "meta.json").read_text(encoding="utf8"))
        reviews = pd.read_pickle(d / "reviews.pkl")
        lex = Lexicon.from_dict(meta["lexicon"])
        ds = Dataset(id=meta["id"], name=meta["name"], kind="upload", reviews=enrich(reviews, lex, progress),
                     products=meta.get("products", {}), lexicon=lex, created_at=meta["created_at"],
                     source=meta.get("source", ""), mapping=meta.get("mapping", {}), notes=meta.get("notes", []))
        self._items[ds.id] = ds

    # ---------- 增删查
    def list(self) -> list:
        return [ds for ds in self._items.values()]

    def get(self, ds_id: str) -> Dataset:
        if ds_id not in self._items:
            raise KeyError(ds_id)
        return self._items[ds_id]

    def add_upload(self, name: str, reviews: pd.DataFrame, lexicon: Lexicon, source: str, mapping: dict,
                   notes: list, progress=_noop) -> Dataset:
        ds_id = uuid.uuid4().hex[:10]
        d = UPLOAD_DIR / ds_id
        d.mkdir(parents=True, exist_ok=True)
        reviews.to_pickle(d / "reviews.pkl")
        meta = {"id": ds_id, "name": name, "source": source, "mapping": mapping, "notes": notes,
                "created_at": dt.datetime.now().strftime("%Y-%m-%d %H:%M"), "lexicon": lexicon.to_dict(),
                "products": {}}
        (d / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf8")
        with self._lock:
            self._load_upload(d, progress)
        return self._items[ds_id]

    def set_lexicon(self, ds_id: str, lexicon: Lexicon) -> Dataset:
        ds = self.get(ds_id)
        if ds.kind != "upload":
            raise PermissionError("示例数据集的方面词典不可修改")
        d = UPLOAD_DIR / ds_id
        meta = json.loads((d / "meta.json").read_text(encoding="utf8"))
        meta["lexicon"] = lexicon.to_dict()
        (d / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf8")
        with self._lock:
            self._load_upload(d)
        return self._items[ds_id]

    def delete(self, ds_id: str):
        ds = self.get(ds_id)
        if ds.kind != "upload":
            raise PermissionError("示例数据集不能删除")
        with self._lock:
            shutil.rmtree(UPLOAD_DIR / ds_id, ignore_errors=True)
            self._items.pop(ds_id, None)


registry = Registry()
