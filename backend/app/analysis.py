"""统计分析：总览、趋势、关键性分析、方面分析、竞品对比、索引行、评论检索。

术语：
- 吐槽率 complaint_rate：每 100 条评论里，有几条是差评并且提到了这个方面
- 夸赞率 praise_rate：每 100 条评论里，有几条是好评并且提到了这个方面
- 差评占比 share_of_neg：差评中提到这个方面的比例
- 净口碑 net：(好评提及 - 差评提及) / (好评提及 + 差评提及)，-1 全是吐槽，+1 全是夸赞
"""
import collections
import math
import re

import numpy as np
import pandas as pd

from .aspects import highlight, normalize_term
from .store import Dataset
from .textutil import sentences

LABELS = ("pos", "neu", "neg")


def _cached(ds: Dataset, key, fn):
    if key not in ds.cache:
        ds.cache[key] = fn()
    return ds.cache[key]


def _r(x, n=4):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(float(x), n)


# ------------------------------------------------------------------ 总览
def overview(ds: Dataset, product: str | None = None) -> dict:
    def build():
        df = ds.subset(product)
        n = len(df)
        counts = df["label"].value_counts()
        rating = df["rating"].dropna()
        dist = {str(s): int((rating == s).sum()) for s in range(1, 6)}
        mismatch = int((((df["rating"] >= 4) & (df["p_pos"] < 0.3)) | ((df["rating"] <= 2) & (df["p_pos"] > 0.7))).sum())
        return {
            "product": ds.product_info(product) if product else None,
            "reviews": n,
            "avg_rating": _r(rating.mean(), 2) if len(rating) else None,
            "rating_distribution": dist if len(rating) else None,
            "sentiment": {k: int(counts.get(k, 0)) for k in LABELS},
            "sentiment_share": {k: _r(counts.get(k, 0) / n) if n else 0 for k in LABELS},
            "label_source": "rating" if (df["label_source"] == "rating").all() else
                            "model" if (df["label_source"] == "model").all() else "mixed",
            "model_agreement": _r(((df["p_pos"] >= 0.5) == (df["label"] == "pos"))[df["label"] != "neu"].mean())
                               if df["p_pos"].notna().any() and (df["label_source"] == "rating").any() else None,
            "rating_text_mismatch": mismatch,
            "verified_share": _r(df["verified_purchase"].astype(bool).mean()),
            "avg_length_words": _r(df["text"].str.split().str.len().mean(), 1),
            "date_range": [df["date"].min().strftime("%Y-%m-%d"), df["date"].max().strftime("%Y-%m-%d")]
                          if df["date"].notna().any() else None,
        }
    return _cached(ds, ("overview", product), build)


def products_summary(ds: Dataset) -> list:
    def build():
        out = []
        for pid in ds.product_ids():
            o = overview(ds, pid)
            asp = aspects_summary(ds, pid)
            top_c = sorted(asp, key=lambda a: -a["complaint_rate"])[:3]
            top_p = sorted(asp, key=lambda a: -a["praise_rate"])[:3]
            out.append({
                **ds.product_info(pid),
                "reviews": o["reviews"],
                "avg_rating": o["avg_rating"],
                "sentiment_share": o["sentiment_share"],
                "top_complaints": [{"id": a["id"], "name": a["name"], "rate": a["complaint_rate"]} for a in top_c],
                "top_praises": [{"id": a["id"], "name": a["name"], "rate": a["praise_rate"]} for a in top_p],
            })
        return out
    return _cached(ds, ("products",), build)


# ------------------------------------------------------------------ 趋势
def trend(ds: Dataset, product: str | None = None, freq: str = "auto", aspect: str | None = None) -> dict:
    def build():
        df = ds.subset(product)
        df = df[df["date"].notna()]
        if df.empty:
            return {"freq": None, "points": []}
        f = freq
        if f == "auto":
            span = (df["date"].max() - df["date"].min()).days
            f = "M" if span <= 900 else "Q"
        period = df["date"].dt.to_period(f)
        points = []
        for p, g in df.groupby(period):
            n = len(g)
            pt = {
                "period": str(p),
                "start": p.start_time.strftime("%Y-%m-%d"),
                "reviews": n,
                "avg_rating": _r(g["rating"].mean(), 2) if g["rating"].notna().any() else None,
                "neg_share": _r((g["label"] == "neg").mean()),
                "pos_share": _r((g["label"] == "pos").mean()),
            }
            if aspect:
                hit = g["aspects"].map(lambda a: aspect in a)
                pt["aspect_complaint_rate"] = _r((hit & (g["label"] == "neg")).mean())
                pt["aspect_praise_rate"] = _r((hit & (g["label"] == "pos")).mean())
            points.append(pt)
        return {"freq": f, "points": points}
    return _cached(ds, ("trend", product, freq, aspect), build)


# ------------------------------------------------------------------ 关键性分析
def _ll(a, b, na, nb):
    """对数似然比（Dunning 1993）。a/b 为两组中含该词的评论数，na/nb 为两组评论总数。"""
    e1 = na * (a + b) / (na + nb)
    e2 = nb * (a + b) / (na + nb)
    return 2 * ((a * math.log(a / e1) if a else 0) + (b * math.log(b / e2) if b else 0))


def keyness(ds: Dataset, product: str | None = None, target: str = "neg", reference: str = "pos",
            top: int = 40, min_docs: int = 5, ngram: str = "all") -> dict:
    """找出 target 组（默认差评）中显著多于 reference 组（默认好评）的词，按对数似然比排序。

    以「评论数」而非「词次」计数，避免一条长评反复刷同一个词。
    """
    def build():
        df = ds.subset(product)
        a_df, b_df = df[df["label"] == target], df[df["label"] == reference]
        na, nb = len(a_df), len(b_df)
        if na == 0 or nb == 0:
            return {"target": target, "reference": reference, "n_target": na, "n_reference": nb, "terms": []}
        ca = collections.Counter(t for s in a_df["terms"] for t in s)
        cb = collections.Counter(t for s in b_df["terms"] for t in s)
        rows = []
        for t, a in ca.items():
            if a < min_docs:
                continue
            if ngram == "uni" and " " in t or ngram == "bi" and " " not in t:
                continue
            b = cb.get(t, 0)
            if a / na <= b / nb:
                continue
            ll = _ll(a, b, na, nb)
            if ll < 10.83:                      # p < 0.001
                continue
            rows.append({
                "term": t, "ll": _r(ll, 1),
                "target_docs": a, "reference_docs": b,
                "target_share": _r(a / na), "reference_share": _r(b / nb),
                "log_ratio": _r(math.log2(((a + 0.5) / na) / ((b + 0.5) / nb)), 2),
            })
        rows.sort(key=lambda r: -r["ll"])
        # 去掉被二元组完全覆盖的单词（如已有 "stop work" 时，若 "stop" 几乎都出现在其中就不重复列）
        kept, covered = [], {}
        for r in rows:
            if " " in r["term"]:
                for w in r["term"].split():
                    covered[w] = max(covered.get(w, 0), r["target_docs"])
        for r in rows:
            if " " not in r["term"] and covered.get(r["term"], 0) >= 0.8 * r["target_docs"]:
                continue
            kept.append(r)
        return {"target": target, "reference": reference, "n_target": na, "n_reference": nb, "terms": kept[:top]}
    return _cached(ds, ("keyness", product, target, reference, top, min_docs, ngram), build)


# ------------------------------------------------------------------ 方面分析
def aspects_summary(ds: Dataset, product: str | None = None) -> list:
    def build():
        df = ds.subset(product)
        n = len(df)
        n_neg = int((df["label"] == "neg").sum())
        n_pos = int((df["label"] == "pos").sum())
        out = []
        for a in ds.lexicon.aspects:
            hit = df["aspects"].map(lambda x: a.id in x)
            sub = df[hit]
            neg = sub[sub["label"] == "neg"]
            pos = sub[sub["label"] == "pos"]
            m_neg, m_pos = len(neg), len(pos)
            term_neg = collections.Counter(t for s in neg["terms"] for t in (s & a.keys))
            term_pos = collections.Counter(t for s in pos["terms"] for t in (s & a.keys))
            out.append({
                "id": a.id, "name": a.name, "en": a.en,
                "mentions": int(len(sub)),
                "mention_rate": _r(len(sub) / n) if n else 0,
                "neg_mentions": m_neg, "pos_mentions": m_pos,
                "complaint_rate": _r(m_neg / n) if n else 0,
                "praise_rate": _r(m_pos / n) if n else 0,
                "share_of_neg": _r(m_neg / n_neg) if n_neg else 0,
                "share_of_pos": _r(m_pos / n_pos) if n_pos else 0,
                "net": _r((m_pos - m_neg) / (m_pos + m_neg)) if m_pos + m_neg else None,
                "avg_rating": _r(sub["rating"].mean(), 2) if sub["rating"].notna().any() else None,
                "top_terms_neg": [{"term": t, "docs": c} for t, c in term_neg.most_common(6)],
                "top_terms_pos": [{"term": t, "docs": c} for t, c in term_pos.most_common(6)],
            })
        return out
    return _cached(ds, ("aspects", product), build)


def aspect_examples(ds: Dataset, aspect_id: str, product: str | None = None, label: str = "neg",
                    limit: int = 6, verified_only: bool = False) -> dict:
    """某个方面下最有代表性的原句：优先「有用」票数高的评论，句子里标出命中的词。"""
    a = ds.lexicon.get(aspect_id)
    if a is None:
        raise KeyError(aspect_id)
    df = ds.subset(product)
    sub = df[df["aspects"].map(lambda x: aspect_id in x) & (df["label"] == label)]
    if verified_only:
        sub = sub[sub["verified_purchase"].astype(bool)]
    sub = sub.sort_values(["helpful_votes", "date"], ascending=[False, False])
    # 候选：每条评论中命中该方面、长度适中的句子
    cands = []
    for _, r in sub.head(limit * 10).iterrows():
        for s in sentences(r["text"]):
            spans = highlight(s, a.keys)
            if spans and 30 <= len(s) <= 320:
                cands.append((r, s, spans))
    if not cands:
        return {"aspect": a.public(), "label": label, "total": int(len(sub)), "examples": []}
    # 每条评论只取一句：差评取模型判断最负面的那句，好评取最正面的那句，避免选到只是顺带提到的句子
    from . import sentiment
    probs = sentiment.predict_proba([c[1] for c in cands]) if sentiment.available() else [0.5] * len(cands)
    # 句子本身的倾向要和好评 / 差评一致：好评里「别家的机器用一年就坏了」这种句子不算夸耐用
    agree = [(c, p) for c, p in zip(cands, probs) if (p < 0.5 if label == "neg" else p > 0.5)]
    pool = agree if agree else list(zip(cands, probs))
    best = {}
    for (r, s, spans), p in pool:
        score = -p if label == "neg" else p
        if r["rid"] not in best or score > best[r["rid"]][0]:
            best[r["rid"]] = (score, r, s, spans)
    picked = sorted(best.values(), key=lambda x: (-x[1]["helpful_votes"], -x[0]))[:limit]
    out = [{**_review_brief(ds, r), "sentence": s, "highlights": spans} for _, r, s, spans in picked]
    return {"aspect": a.public(), "label": label, "total": int(len(sub)), "examples": out}


# ------------------------------------------------------------------ 竞品对比
def compare(ds: Dataset) -> dict:
    def build():
        prods = ds.product_ids()
        rows = []
        for pid in prods:
            asp = {a["id"]: a for a in aspects_summary(ds, pid)}
            o = overview(ds, pid)
            rows.append({
                "product": ds.product_info(pid),
                "reviews": o["reviews"], "avg_rating": o["avg_rating"],
                "neg_share": o["sentiment_share"]["neg"], "pos_share": o["sentiment_share"]["pos"],
                "aspects": {k: {"complaint_rate": v["complaint_rate"], "praise_rate": v["praise_rate"],
                                "net": v["net"], "mentions": v["mentions"]} for k, v in asp.items()},
            })
        # 每个方面在各竞品间的最好 / 最差
        best_worst = {}
        for a in ds.lexicon.aspects:
            rates = [(r["product"]["id"], r["aspects"][a.id]["complaint_rate"]) for r in rows]
            if rates:
                best_worst[a.id] = {"least_complaints": min(rates, key=lambda x: x[1])[0],
                                    "most_complaints": max(rates, key=lambda x: x[1])[0]}
        return {"aspects": [a.public() for a in ds.lexicon.aspects], "rows": rows, "best_worst": best_worst}
    return _cached(ds, ("compare",), build)


# ------------------------------------------------------------------ 索引行（KWIC）
def kwic(ds: Dataset, term: str, product: str | None = None, label: str | None = None,
         width: int = 60, limit: int = 50, mode: str = "auto") -> dict:
    """索引行。

    mode=lemma：按词形还原后的词匹配（"stop work" 能命中 stopped working / stops working，"break" 能命中 broke），
                与关键性分析的结果一一对应；
    mode=text： 按原文字面匹配（任意字符串检索）；
    mode=auto： 能按词形匹配就按词形，否则按字面。
    """
    term = term.strip()
    if not term:
        raise ValueError("term 不能为空")
    df = ds.subset(product)
    if label:
        df = df[df["label"] == label]

    key = normalize_term(term) if mode in ("auto", "lemma") else None
    use_lemma = key is not None and (mode == "lemma" or df["terms"].map(lambda s: key in s).any())
    if use_lemma:
        df = df[df["terms"].map(lambda s: key in s)]
        finder = lambda text: highlight(text, {key})            # noqa: E731
    else:
        words = [re.escape(w) for w in term.split()]
        pat = re.compile(r"\b" + r"\w*\s+".join(words) + r"\w*", re.I)
        df = df[df["text"].str.contains(pat)]                  # 先向量化筛出包含该词的评论
        finder = lambda text: [[m.start(), m.end()] for m in pat.finditer(text)]  # noqa: E731

    lines, total = [], 0
    for rid, title, text, rating, lab, pid in zip(df["rid"], df["title"], df["text"], df["rating"],
                                                  df["label"], df["product_id"]):
        spans = finder(text)
        total += len(spans)
        for s, e in spans:
            if len(lines) >= limit:
                break
            lines.append({"left": text[max(0, s - width):s].replace("\n", " "),
                          "match": text[s:e],
                          "right": text[e:e + width].replace("\n", " "),
                          "rid": int(rid), "rating": _r(rating, 1), "label": lab, "product_id": pid,
                          "product": ds.product_info(pid)["short_name"]})
    by_label = df["label"].value_counts().to_dict()
    return {"term": term, "mode": "lemma" if use_lemma else "text", "total_hits": total, "reviews": int(len(df)),
            "reviews_by_label": {k: int(v) for k, v in by_label.items()}, "lines": lines}


# ------------------------------------------------------------------ 评论检索
SORTS = {
    "helpful": (["helpful_votes", "date"], [False, False]),
    "newest": (["date"], [False]),
    "oldest": (["date"], [True]),
    "rating_asc": (["rating", "helpful_votes"], [True, False]),
    "rating_desc": (["rating", "helpful_votes"], [False, False]),
}


def _review_brief(ds: Dataset, r) -> dict:
    return {
        "rid": int(r["rid"]),
        "product_id": r["product_id"],
        "product": ds.product_info(r["product_id"])["short_name"],
        "rating": _r(r["rating"], 1),
        "label": r["label"],
        "p_pos": _r(r["p_pos"], 3),
        "title": r["title"],
        "date": r["date"].strftime("%Y-%m-%d") if pd.notna(r["date"]) else None,
        "helpful_votes": int(r["helpful_votes"]),
        "verified_purchase": bool(r["verified_purchase"]),
    }


def reviews(ds: Dataset, product: str | None = None, label: str | None = None, rating: int | None = None,
            aspect: str | None = None, q: str | None = None, mismatch: bool = False, sort: str = "helpful",
            limit: int = 20, offset: int = 0) -> dict:
    df = ds.subset(product)
    if label:
        df = df[df["label"] == label]
    if rating:
        df = df[df["rating"] == rating]
    keys = set()
    if aspect:
        a = ds.lexicon.get(aspect)
        if a is None:
            raise KeyError(aspect)
        keys = a.keys
        df = df[df["aspects"].map(lambda x: aspect in x)]
    q_pat = None
    if q:
        q_pat = re.compile(re.escape(q.strip()), re.I)
        df = df[df["text"].str.contains(q_pat) | df["title"].str.contains(q_pat)]
    if mismatch:
        df = df[((df["rating"] >= 4) & (df["p_pos"] < 0.3)) | ((df["rating"] <= 2) & (df["p_pos"] > 0.7))]
    cols, asc = SORTS.get(sort, SORTS["helpful"])
    df = df.sort_values(cols, ascending=asc, na_position="last")
    items = []
    for _, r in df.iloc[offset:offset + limit].iterrows():
        text = r["text"]
        spans = highlight(text, keys) if keys else []
        if q_pat:
            spans += [[m.start(), m.end()] for m in q_pat.finditer(text)]
        items.append({**_review_brief(ds, r), "text": text, "aspects": r["aspects"], "highlights": sorted(spans)})
    return {"total": int(len(df)), "offset": offset, "limit": limit, "items": items}


def review_detail(ds: Dataset, rid: int) -> dict:
    df = ds.reviews
    if rid < 0 or rid >= len(df):
        raise KeyError(rid)
    r = df.iloc[rid]
    from . import sentiment
    expl = sentiment.explain(f"{r['title']}. {r['text']}") if sentiment.available() else None
    return {**_review_brief(ds, r), "text": r["text"], "aspects": r["aspects"],
            "aspect_names": [ds.lexicon.get(a).name for a in r["aspects"]], "explanation": expl}
