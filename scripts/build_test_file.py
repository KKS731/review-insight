"""从原始语料里挑某类商品，导出一份「上传测试文件」（Excel，亚马逊评论导出工具的列格式）。

例：python scripts/build_test_file.py --category Appliances --include "freezer|mini fridge" --out 测试.xlsx
每个品牌只取评论最多的一款，取前 --brands 个品牌，每款随机 --per 条评论。
"""
import argparse
import collections
import datetime as dt
import json
import random
import re
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
from build_sample import brand_of  # noqa: E402
from backend.app.textutil import clean_html  # noqa: E402

RAW = ROOT / "data" / "raw"
PARTS = re.compile(r"\b(filter|replacement|part|parts|valve|hose|kit|cover|compatible|fits|for)\b", re.I)


def pa_of(line: str) -> str:
    return line[line.find('"parent_asin": "') + 16:].split('"', 1)[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--category", required=True)
    ap.add_argument("--include", required=True, help="商品标题需匹配的正则")
    ap.add_argument("--brands", type=int, default=3)
    ap.add_argument("--per", type=int, default=300)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    inc = re.compile(args.include, re.I)
    meta = {}
    with open(RAW / f"meta_{args.category}.jsonl", encoding="utf8") as f:
        for line in f:
            m = json.loads(line)
            t = m.get("title") or ""
            if inc.search(t) and not PARTS.search(t):
                meta[m["parent_asin"]] = m
    counts = collections.Counter()
    with open(RAW / f"{args.category}.jsonl", encoding="utf8") as f:
        for line in f:
            pa = pa_of(line)
            if pa in meta:
                counts[pa] += 1
    chosen, seen = [], set()
    for pa, n in counts.most_common():
        b = brand_of(meta[pa])
        if b in seen or n < args.per:
            continue
        seen.add(b)
        chosen.append(pa)
        print(f"  {n:>5}  [{b}] {meta[pa]['title'][:80]}")
        if len(chosen) == args.brands:
            break

    rows = collections.defaultdict(list)
    with open(RAW / f"{args.category}.jsonl", encoding="utf8") as f:
        for line in f:
            pa = pa_of(line)
            if pa in chosen:
                rows[pa].append(json.loads(line))
    rng = random.Random(1)
    out = []
    for pa in chosen:
        name = " ".join(re.split(r"[,|(]| - ", meta[pa]["title"])[0].split()[:6])
        for r in rng.sample(rows[pa], args.per):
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
    with pd.ExcelWriter(args.out, engine="openpyxl") as w:
        df.to_excel(w, index=False, sheet_name="Reviews")
        ws = w.sheets["Reviews"]
        for col, width in zip("ABCDEFG", [34, 30, 80, 18, 44, 30, 18]):
            ws.column_dimensions[col].width = width
        ws.freeze_panes = "A2"
    print(f"→ {args.out}  {len(df)} 条", df["Product Name"].value_counts().to_dict())


if __name__ == "__main__":
    main()
