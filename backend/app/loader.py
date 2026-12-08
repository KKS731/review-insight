"""读取用户上传的评论文件，自动识别列，统一成标准表结构。

支持 CSV / TSV / Excel / JSON / JSONL。识别不了的列可以通过 mapping 手动指定，
例如 {"text": "Review Content", "rating": "Stars"}。

标准列：product_id, rating, title, text, date, helpful_votes, verified_purchase
"""
import io
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

from .textutil import clean_html

FIELDS = ["text", "rating", "title", "date", "product_id", "helpful_votes", "verified_purchase"]

SYNONYMS = {
    "text": ["text", "review", "reviews", "review_text", "reviewtext", "review_body", "body", "content", "comment",
             "comments", "review_content", "description", "评论", "评论内容", "内容", "正文", "评价", "评价内容"],
    "title": ["title", "review_title", "summary", "headline", "subject", "标题", "评论标题"],
    "rating": ["rating", "ratings", "stars", "star", "star_rating", "score", "overall", "review_rating", "rate",
               "评分", "星级", "打分", "分数"],
    "date": ["date", "review_date", "time", "timestamp", "created_at", "reviewtime", "review_time", "posted",
             "日期", "时间", "评论时间", "评论日期"],
    "product_id": ["product_id", "asin", "parent_asin", "product", "product_name", "product_title", "item", "item_id",
                   "sku", "model", "商品", "商品名", "商品名称", "产品", "产品名称", "型号"],
    "helpful_votes": ["helpful_votes", "helpful", "helpful_vote", "helpful_count", "votes", "helpfulness", "有用",
                      "有用数"],
    "verified_purchase": ["verified_purchase", "verified", "verified_buyer", "vp", "认证购买", "已验证购买"],
}


class UploadError(ValueError):
    pass


def _norm(name: str) -> str:
    return re.sub(r"[\s\-.]+", "_", str(name).strip().lower())


def read_table(filename: str, raw: bytes) -> pd.DataFrame:
    ext = Path(filename).suffix.lower()
    if ext in (".xlsx", ".xlsm", ".xls"):
        return pd.read_excel(io.BytesIO(raw), dtype=object)
    if ext in (".json", ".jsonl", ".ndjson"):
        txt = raw.decode("utf-8-sig", errors="replace").strip()
        if txt.startswith("["):
            return pd.DataFrame(json.loads(txt))
        if txt.startswith("{") and ext == ".json":
            obj = json.loads(txt)
            for v in obj.values():                       # {"reviews": [...]} 这种包了一层的
                if isinstance(v, list):
                    return pd.DataFrame(v)
            return pd.DataFrame([obj])
        return pd.DataFrame([json.loads(l) for l in txt.splitlines() if l.strip()])
    sep = "\t" if ext == ".tsv" else None
    for enc in ("utf-8-sig", "utf-8", "gb18030", "latin-1"):
        try:
            return pd.read_csv(io.BytesIO(raw), sep=sep, engine="python", encoding=enc, dtype=object,
                               keep_default_na=False)
        except UnicodeDecodeError:
            continue
    raise UploadError("无法识别文件编码")


def detect_mapping(df: pd.DataFrame) -> dict:
    cols = {_norm(c): c for c in df.columns}
    mapping = {}
    for field, names in SYNONYMS.items():
        for n in names:
            if _norm(n) in cols and cols[_norm(n)] not in mapping.values():
                mapping[field] = cols[_norm(n)]
                break
    if "text" not in mapping:                      # 兜底：平均长度最长的文本列
        best, best_len = None, 0
        for c in df.columns:
            if c in mapping.values():
                continue
            s = df[c].dropna().astype(str)
            avg = s.str.len().mean() if len(s) else 0
            if avg > best_len:
                best, best_len = c, avg
        if best is not None and best_len >= 20:
            mapping["text"] = best
    return mapping


_NUM = re.compile(r"(\d+(?:\.\d+)?)")


def parse_rating(v):
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return np.nan
    if isinstance(v, (int, float, np.number)):
        x = float(v)
    else:
        s = str(v).strip()
        if not s:
            return np.nan
        stars = s.count("★")
        if stars:
            return float(min(stars, 5))
        m = _NUM.search(s)                          # "4.0 out of 5 stars"
        if not m:
            return np.nan
        x = float(m.group(1))
    return x


def normalize_ratings(series: pd.Series) -> pd.Series:
    r = series.map(parse_rating).astype(float)
    mx = r.max(skipna=True)
    if pd.notna(mx):
        if 5 < mx <= 10:
            r = r / 2
        elif 10 < mx <= 100:
            r = r / 20
    return r.clip(1, 5).round()


_ON_DATE = re.compile(r"^.*\bon\s+(.+)$", re.I)    # "Reviewed in the United States on March 3, 2023"


def parse_dates(series: pd.Series) -> pd.Series:
    s = series.copy()
    num = pd.to_numeric(s, errors="coerce")
    if num.notna().mean() > 0.8:                   # 时间戳
        unit = "ms" if num.median() > 1e11 else "s"
        return pd.to_datetime(num, unit=unit, errors="coerce")
    s = s.astype(str).str.replace(_ON_DATE, r"\1", regex=True).str.strip()
    out = pd.to_datetime(s, errors="coerce", format="mixed")
    return out


def parse_helpful(v) -> int:
    if v is None or v == "":
        return 0
    s = str(v).lower()
    if s.startswith("one person"):
        return 1
    m = re.search(r"\d[\d,]*", s)
    return int(m.group(0).replace(",", "")) if m else 0


def parse_bool(v) -> bool:
    return str(v).strip().lower() in {"true", "1", "yes", "y", "verified", "verified purchase", "是", "已验证"}


def normalize(df: pd.DataFrame, mapping: dict | None = None) -> tuple[pd.DataFrame, dict, list]:
    """把任意表格转换为标准评论表。返回 (表, 实际使用的列映射, 提示信息)。"""
    if df.empty:
        raise UploadError("文件里没有数据")
    auto = detect_mapping(df)
    mapping = {**auto, **{k: v for k, v in (mapping or {}).items() if v}}
    missing = [v for v in mapping.values() if v not in df.columns]
    if missing:
        raise UploadError(f"列不存在：{', '.join(map(str, missing))}")
    if "text" not in mapping:
        raise UploadError("没有找到评论正文列，请用 mapping 指定，例如 {\"text\": \"Review\"}")

    notes = []
    out = pd.DataFrame()
    out["text"] = df[mapping["text"]].map(clean_html)
    out["title"] = df[mapping["title"]].map(clean_html) if "title" in mapping else ""
    out["rating"] = normalize_ratings(df[mapping["rating"]]) if "rating" in mapping else np.nan
    out["date"] = parse_dates(df[mapping["date"]]) if "date" in mapping else pd.NaT
    if "product_id" in mapping:
        out["product_id"] = df[mapping["product_id"]].astype(str).str.strip().replace("", "未标注商品")
    else:
        out["product_id"] = "全部评论"
        notes.append("没有商品列，所有评论视为同一个商品")
    out["helpful_votes"] = df[mapping["helpful_votes"]].map(parse_helpful) if "helpful_votes" in mapping else 0
    out["verified_purchase"] = (df[mapping["verified_purchase"]].map(parse_bool)
                                if "verified_purchase" in mapping else False)

    before = len(out)
    out = out[out["text"].str.len() > 0].reset_index(drop=True)
    if len(out) < before:
        notes.append(f"跳过 {before - len(out)} 条空评论")
    if "rating" not in mapping:
        notes.append("没有星级列，好评 / 差评由情感模型根据文字判断")
    elif out["rating"].isna().any():
        notes.append(f"{int(out['rating'].isna().sum())} 条评论的星级无法识别，改由情感模型判断")
    if "date" in mapping and out["date"].isna().mean() > 0.5:
        notes.append("超过一半的日期无法识别，趋势分析可能不完整")
    return out, mapping, notes
