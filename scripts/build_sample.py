"""从 Amazon Reviews 2023（Appliances）原始语料中抽取示例数据集。

默认抽取评论数最多的 6 款便携 / 台式制冰机整机（排除配件），输出：
  data/sample/ice_makers.reviews.csv.gz   评论
  data/sample/ice_makers.products.json    商品信息

用法：python scripts/build_sample.py [--top 6]
原始文件需先放到 data/raw/（见 README「数据准备」）。
"""
import argparse
import collections
import datetime as dt
import gzip
import html
import json
import re
from pathlib import Path

import sys

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app.textutil import clean_html as clean_text  # noqa: E402
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "sample"

INCLUDE = re.compile(r"\bice (maker|machine)s?\b", re.I)
# 只要整机：排除滤芯、水管、模具、维修件等配件。
# 注意不能排除 scoop / bag / self-cleaning 这类词——整机标题里常把「附冰铲、冰袋、自清洁」当卖点。
EXCLUDE = re.compile(
    r"\b(filter|replacement|part|parts|valve|tubing|hose|line kit|mold|mould|descaler|assembly|"
    r"compatible|fits|for (frigidaire|whirlpool|ge|samsung|lg|kenmore))\b",
    re.I,
)


# 展示用的品牌短名（元数据里的店铺名大小写不统一，如 "E EUHOMY"）
SHORT_NAMES = {"AGLUCKY": "AGLUCKY", "GE PROFILE": "GE Profile Opal", "E EUHOMY": "EUHOMY", "SILONN": "Silonn",
               "HOMELABS": "hOmeLabs", "FRIGIDAIRE": "Frigidaire"}


def brand_of(m: dict) -> str:
    return ((m.get("store") or (m.get("details") or {}).get("Brand") or "").strip().upper()
            .replace("FIRSTBUILD", "GE PROFILE"))  # FirstBuild Opal 是 GE Opal 的上一代，算同一品牌



def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--top", type=int, default=6)
    ap.add_argument("--name", default="ice_makers")
    args = ap.parse_args()

    print("读取商品信息 …")
    meta = {}
    with open(RAW / "meta_Appliances.jsonl", encoding="utf8") as f:
        for line in f:
            m = json.loads(line)
            title = m.get("title") or ""
            if INCLUDE.search(title) and not EXCLUDE.search(title):
                meta[m["parent_asin"]] = m
    print(f"  候选整机 {len(meta)} 款")

    print("统计评论数 …")
    counts = collections.Counter()
    with open(RAW / "Appliances.jsonl", encoding="utf8") as f:
        for line in f:
            pa = line[line.find('"parent_asin": "') + 16:].split('"', 1)[0]
            if pa in meta:
                counts[pa] += 1
    chosen, brands = [], set()
    for pa, _ in counts.most_common():          # 每个品牌只取评论最多的一款，保证是不同竞品
        b = brand_of(meta[pa])
        if b and b in brands:
            continue
        brands.add(b)
        chosen.append(pa)
        if len(chosen) == args.top:
            break
    for pa in chosen:
        print(f"  {counts[pa]:>5}  [{brand_of(meta[pa])}] {meta[pa]['title'][:70]}")

    print("抽取评论 …")
    rows = []
    with open(RAW / "Appliances.jsonl", encoding="utf8") as f:
        for line in f:
            pa = line[line.find('"parent_asin": "') + 16:].split('"', 1)[0]
            if pa not in chosen:
                continue
            r = json.loads(line)
            text = clean_text(r.get("text"))
            if not text:
                continue
            rows.append({
                "product_id": pa,
                "rating": int(r["rating"]),
                "title": clean_text(r.get("title")),
                "text": text,
                "date": dt.datetime.fromtimestamp(r["timestamp"] / 1000, dt.timezone.utc).strftime("%Y-%m-%d"),
                "helpful_votes": int(r.get("helpful_vote") or 0),
                "verified_purchase": bool(r.get("verified_purchase")),
            })
    df = pd.DataFrame(rows).sort_values(["product_id", "date"]).reset_index(drop=True)
    OUT.mkdir(parents=True, exist_ok=True)
    df.to_csv(OUT / f"{args.name}.reviews.csv.gz", index=False, compression="gzip")

    products = []
    for pa in chosen:
        m = meta[pa]
        images = [i.get("large") or i.get("hi_res") for i in (m.get("images") or []) if i.get("large") or i.get("hi_res")]
        products.append({
            "id": pa,
            "title": m.get("title"),
            "brand": m.get("store") or (m.get("details") or {}).get("Brand"),
            "short_name": SHORT_NAMES.get(brand_of(m), brand_of(m).title()),
            "price": m.get("price"),
            "average_rating": m.get("average_rating"),
            "rating_number": m.get("rating_number"),
            "features": m.get("features") or [],
            "image": images[0] if images else None,
            "url": f"https://www.amazon.com/dp/{pa}",
        })
    with open(OUT / f"{args.name}.products.json", "w", encoding="utf8") as f:
        json.dump({"name": args.name, "source": "Amazon Reviews 2023 (McAuley Lab), Appliances", "products": products},
                  f, ensure_ascii=False, indent=2)

    print(f"完成：{len(df)} 条评论，{len(products)} 款商品 → {OUT}")
    print(df.groupby("product_id")["rating"].agg(["count", "mean"]).round(2))


if __name__ == "__main__":
    main()
