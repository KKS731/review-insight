"""训练评论情感分类器（好评 / 差评），并与情感词典、大模型做对比。

训练数据：Amazon Reviews 2023 Appliances 类，4–5 星为好评、1–2 星为差评，3 星不用；
          随机抽取好评、差评各 50,000 条，排除示例数据中的 6 款商品，避免「考试泄题」。
模型：     TF-IDF(1–2 元) + 逻辑回归；TF-IDF + 多项式朴素贝叶斯（课上方法）；
对照：     VADER 情感词典（不需要训练）；DeepSeek 零样本分类（--deepseek，抽 200 条）。
评估：     ① 同类其他商品的留出集  ② 示例制冰机评论  ③ 制冰机评论标题（短文本）

输出：data/models/sentiment.joblib、data/models/metrics.json
用法：python scripts/train_sentiment.py [--deepseek]
"""
import argparse
import json
import os
import random
import re
import sys
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import MultinomialNB

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app.textutil import clean_html  # noqa: E402

RAW = ROOT / "data" / "raw" / "Appliances.jsonl"
SAMPLE = ROOT / "data" / "sample"
MODELS = ROOT / "data" / "models"
PER_CLASS = 50_000
AUTO_TITLE = re.compile(r"^(one|two|three|four|five) stars?$", re.I)   # 亚马逊自动生成的标题，会泄露星级


def reservoir_sample(exclude: set, k: int, seed: int = 42):
    rng = random.Random(seed)
    pools = {"pos": [], "neg": []}
    seen = {"pos": 0, "neg": 0}
    with open(RAW, encoding="utf8") as f:
        for line in f:
            r = json.loads(line)
            if r["parent_asin"] in exclude:
                continue
            rating = r["rating"]
            label = "pos" if rating >= 4 else "neg" if rating <= 2 else None
            if label is None:
                continue
            text = clean_html(r.get("text"))
            if len(text) < 15:
                continue
            seen[label] += 1
            pool = pools[label]
            if len(pool) < k:
                pool.append(text)
            else:
                j = rng.randrange(seen[label])
                if j < k:
                    pool[j] = text
    print(f"  可用好评 {seen['pos']:,} 条，差评 {seen['neg']:,} 条，各抽 {k:,} 条")
    return pools


def evaluate(name, y_true, y_pred):
    return {
        "set": name,
        "n": int(len(y_true)),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "f1_neg": round(float(f1_score(y_true, y_pred, pos_label="neg")), 4),
        "confusion": confusion_matrix(y_true, y_pred, labels=["neg", "pos"]).tolist(),
    }


def vader_predict(texts):
    from nltk.sentiment import SentimentIntensityAnalyzer
    sia = SentimentIntensityAnalyzer()
    return np.array(["pos" if sia.polarity_scores(t)["compound"] >= 0.05 else "neg" for t in texts])


def deepseek_predict(texts, batch=25):
    from backend.app.llm import chat_json
    preds = []
    for i in range(0, len(texts), batch):
        chunk = texts[i:i + batch]
        prompt = ("Classify each Amazon review as positive (pos) or negative (neg) toward the product. "
                  'Return JSON {"labels": {"0": "pos", "1": "neg", ...}} with one label per id.\n\n'
                  + "\n\n".join(f"[{j}] {t[:1500]}" for j, t in enumerate(chunk)))
        out = chat_json(prompt, system="You are a careful sentiment classifier.")
        preds += [out["labels"].get(str(j), "pos") for j in range(len(chunk))]
        time.sleep(0.5)
    return np.array(preds)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--deepseek", action="store_true", help="同时评估 DeepSeek 零样本分类（需 .env 中的 API Key）")
    args = ap.parse_args()

    products = json.load(open(SAMPLE / "ice_makers.products.json", encoding="utf8"))["products"]
    demo_ids = {p["id"] for p in products}

    print("抽样训练数据 …")
    pools = reservoir_sample(demo_ids, PER_CLASS)
    texts = pools["pos"] + pools["neg"]
    labels = np.array(["pos"] * len(pools["pos"]) + ["neg"] * len(pools["neg"]))
    X_tr, X_te, y_tr, y_te = train_test_split(texts, labels, test_size=0.1, random_state=42, stratify=labels)

    print("训练 …")
    vec = TfidfVectorizer(ngram_range=(1, 2), min_df=5, max_features=60_000, sublinear_tf=True,
                          token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z']+\b", lowercase=True)
    Xtr = vec.fit_transform(X_tr)
    lr = LogisticRegression(C=4.0, max_iter=3000, solver="liblinear").fit(Xtr, y_tr)
    nb = MultinomialNB(alpha=0.3).fit(Xtr, y_tr)

    # 评估集 ② ③：示例制冰机评论正文、评论标题（去掉 3 星和自动标题）
    demo = pd.read_csv(SAMPLE / "ice_makers.reviews.csv.gz", keep_default_na=False)
    demo = demo[demo.rating != 3]
    demo_y = np.where(demo.rating >= 4, "pos", "neg")
    titles = demo[(demo.title.fillna("").str.len() > 0) & ~demo.title.fillna("").str.match(AUTO_TITLE)]
    titles_y = np.where(titles.rating >= 4, "pos", "neg")

    sets = {
        "同类其他商品（留出集）": (list(X_te), y_te),
        "示例制冰机评论": (demo.text.tolist(), demo_y),
        "制冰机评论标题（短文本）": (titles.title.tolist(), titles_y),
    }
    results = []
    for set_name, (xs, ys) in sets.items():
        X = vec.transform(xs)
        for model_name, pred in [("逻辑回归", lr.predict(X)), ("朴素贝叶斯", nb.predict(X)),
                                 ("VADER 情感词典", vader_predict(xs))]:
            r = evaluate(set_name, ys, pred)
            r["model"] = model_name
            results.append(r)
            print(f"  {set_name:<14} {model_name:<12} acc={r['accuracy']:.3f}  F1(差评)={r['f1_neg']:.3f}")

    if args.deepseek:
        print("DeepSeek 零样本（示例制冰机评论，好评差评各 100 条）…")
        rng = np.random.RandomState(7)
        idx = np.concatenate([rng.choice(np.where(demo_y == c)[0], 100, replace=False) for c in ["pos", "neg"]])
        xs, ys = [demo.text.iloc[i] for i in idx], demo_y[idx]
        X = vec.transform(xs)
        for model_name, pred in [("DeepSeek 零样本", deepseek_predict(xs)), ("逻辑回归", lr.predict(X)),
                                 ("朴素贝叶斯", nb.predict(X)), ("VADER 情感词典", vader_predict(xs))]:
            r = evaluate("示例制冰机评论（200 条抽样）", ys, pred)
            r["model"] = model_name
            results.append(r)
            print(f"  200 条抽样       {model_name:<12} acc={r['accuracy']:.3f}  F1(差评)={r['f1_neg']:.3f}")

    # 逻辑回归学到的最强好评 / 差评特征词
    names = vec.get_feature_names_out()
    coef = lr.coef_[0] if lr.classes_[1] == "pos" else -lr.coef_[0]
    top_pos = [names[i] for i in np.argsort(-coef)[:30]]
    top_neg = [names[i] for i in np.argsort(coef)[:30]]

    MODELS.mkdir(parents=True, exist_ok=True)
    joblib.dump({"vectorizer": vec, "lr": lr, "nb": nb}, MODELS / "sentiment.joblib", compress=3)
    json.dump({
        "train": {"source": "Amazon Reviews 2023 · Appliances", "per_class": PER_CLASS,
                  "n_train": len(X_tr), "n_test": len(X_te), "features": len(names),
                  "label_rule": "4–5 星 = 好评，1–2 星 = 差评，3 星不参与训练"},
        "results": results,
        "top_features": {"pos": top_pos, "neg": top_neg},
    }, open(MODELS / "metrics.json", "w", encoding="utf8"), ensure_ascii=False, indent=2)
    print(f"已保存 → {MODELS}  ({os.path.getsize(MODELS / 'sentiment.joblib') / 1e6:.1f} MB)")
    print("差评特征词：", ", ".join(top_neg[:15]))
    print("好评特征词：", ", ".join(top_pos[:15]))


if __name__ == "__main__":
    main()
