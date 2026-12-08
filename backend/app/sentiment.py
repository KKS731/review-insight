"""情感判断：TF-IDF + 逻辑回归（scripts/train_sentiment.py 训练）。"""
import json
from functools import lru_cache

import joblib
import numpy as np

from .config import MODEL_DIR

MODEL_FILE = MODEL_DIR / "sentiment.joblib"
METRICS_FILE = MODEL_DIR / "metrics.json"

# 概率落在这个区间内视为「中性 / 拿不准」
NEUTRAL_BAND = (0.35, 0.65)


def available() -> bool:
    return MODEL_FILE.exists()


@lru_cache(maxsize=1)
def _bundle():
    return joblib.load(MODEL_FILE)


def predict_proba(texts) -> np.ndarray:
    """返回每条文本为好评的概率。"""
    b = _bundle()
    X = b["vectorizer"].transform(list(texts))
    lr = b["lr"]
    return lr.predict_proba(X)[:, list(lr.classes_).index("pos")]


def label_from_proba(p: float) -> str:
    lo, hi = NEUTRAL_BAND
    return "neg" if p < lo else "pos" if p > hi else "neu"


def label_from_rating(r) -> str:
    return "pos" if r >= 4 else "neg" if r <= 2 else "neu"


def explain(text: str, top: int = 8) -> dict:
    """列出对这条文本判断贡献最大的词（逻辑回归权重 × TF-IDF 值）。"""
    b = _bundle()
    vec, lr = b["vectorizer"], b["lr"]
    X = vec.transform([text])
    coef = lr.coef_[0] if lr.classes_[1] == "pos" else -lr.coef_[0]
    names = vec.get_feature_names_out()
    idx = X.nonzero()[1]
    contrib = sorted(((names[i], float(X[0, i] * coef[i])) for i in idx), key=lambda x: x[1])
    return {
        "neg": [{"term": t, "weight": round(w, 3)} for t, w in contrib[:top] if w < 0],
        "pos": [{"term": t, "weight": round(w, 3)} for t, w in contrib[::-1][:top] if w > 0],
    }


def metrics() -> dict:
    if not METRICS_FILE.exists():
        return {}
    return json.loads(METRICS_FILE.read_text(encoding="utf8"))
