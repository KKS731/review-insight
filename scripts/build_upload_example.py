"""生成一份「上传测试文件」：两款不在示例数据里的制冰机，各取 300 条评论，
导出成常见亚马逊评论导出工具的格式，用来演示上传功能。

输出：data/sample/upload_example.csv
"""
import collections
import datetime as dt
import json
import random
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
from build_sample import EXCLUDE, INCLUDE, brand_of  # noqa: E402
from backend.app.textutil import clean_html  # noqa: E402

RAW = ROOT / "data" / "raw"
PER_PRODUCT = 300


def main():
    demo = {p["id"] for p in json.load(open(ROOT / "data/sample/ice_makers.products.json", encoding="utf8"))["products"]}
    demo_brands = set()
    meta = {}
    with open(RAW / "meta_Appliances.jsonl", encoding="utf8") as f:
        for line in f:
            m = json.loads(line)
            t = m.get("title") or ""
            if m["parent_asin"] in demo:
                demo_brands.add(brand_of(m))
            elif INCLUDE.search(t) and not EXCLUDE.search(t):
                meta[m["parent_asin"]] = m
    counts = collections.Counter()
    with open(RAW / "Appliances.jsonl", encoding="utf8") as f:
        for line in f:
            pa = line[line.find('"parent_asin": "') + 16:].split('"', 1)[0]
            if pa in meta:
                counts[pa] += 1
    chosen, brands = [], set(demo_brands)
    for pa, _ in counts.most_common():
        b = brand_of(meta[pa])
        if b and b not in brands:
            brands.add(b)
            chosen.append(pa)
        if len(chosen) == 2:
            break

    rows = collections.defaultdict(list)
    with open(RAW / "Appliances.jsonl", encoding="utf8") as f:
        for line in f:
            pa = line[line.find('"parent_asin": "') + 16:].split('"', 1)[0]
            if pa in chosen:
                rows[pa].append(json.loads(line))
    rng = random.Random(1)
    out = []
    for pa in chosen:
        name = " ".join((meta[pa]["title"] or pa).split()[:6]).rstrip(",|-: ")
        for r in rng.sample(rows[pa], min(PER_PRODUCT, len(rows[pa]))):
            text = clean_html(r.get("text"))
            if not text:
                continue
            d = dt.datetime.fromtimestamp(r["timestamp"] / 1000, dt.timezone.utc)
            hv = int(r.get("helpful_vote") or 0)
            out.append({
                "Product Name": name,
                "Review Title": clean_html(r.get("title")),
                "Review Content": text,
                "Rating": f"{r['rating']:.1f} out of 5 stars",
                "Review Date": f"Reviewed in the United States on {d:%B} {d.day}, {d.year}",
                "Helpful": "" if hv == 0 else "One person found this helpful" if hv == 1 else f"{hv} people found this helpful",
                "Verified": "Verified Purchase" if r.get("verified_purchase") else "",
            })
    df = pd.DataFrame(out)
    df.to_csv(ROOT / "data/sample/upload_example.csv", index=False, encoding="utf-8-sig")
    print(df.groupby("Product Name").size())


if __name__ == "__main__":
    main()
