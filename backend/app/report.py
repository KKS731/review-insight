"""DeepSeek 生成的选品报告，以及针对上传数据自动归纳方面词典。

做法：统计部分全部由本地程序完成（情感、方面、关键性），只把汇总后的数字和少量代表性原句交给大模型，
让它负责「解读和写结论」。这样既省 token，结论也有数据可查。
报告缓存在 data/cache/，同一数据集不重复生成。
"""
import datetime as dt
import hashlib
import json

from . import analysis, llm
from .aspects import Lexicon, normalize_term
from .config import CACHE_DIR, SAMPLE_DIR
from .store import Dataset

REPORT_SCHEMA = """{
  "headline": "一句话结论（30 字以内）",
  "market_overview": "这个品类买家最在意什么、最常吐槽什么（2-3 句）",
  "products": [
    {"id": "商品 id", "verdict": "推荐 | 谨慎 | 不推荐", "strengths": ["优势，带数据"], "weaknesses": ["短板，带数据"],
     "summary": "一句话点评"}
  ],
  "opportunities": [
    {"title": "差异化机会（所有竞品共同的痛点）", "evidence": "数据依据", "suggestion": "产品 / 运营上怎么做"}
  ],
  "selection_advice": ["给跨境卖家的选品建议，3-5 条"],
  "listing_tips": ["Listing 文案可以强调的卖点，3 条"],
  "risks": ["需要注意的风险，2-3 条"]
}"""


def _payload(ds: Dataset) -> dict:
    prods = []
    for p in analysis.products_summary(ds):
        asp = analysis.aspects_summary(ds, p["id"])
        quotes = []
        for a in sorted(asp, key=lambda x: -x["complaint_rate"])[:3]:
            ex = analysis.aspect_examples(ds, a["id"], p["id"], "neg", limit=2)["examples"]
            quotes += [{"aspect": a["name"], "quote": e["sentence"]} for e in ex]
        prods.append({
            "id": p["id"], "name": p["short_name"], "title": (p.get("title") or "")[:120], "price": p.get("price"),
            "reviews": p["reviews"], "avg_rating": p["avg_rating"],
            "neg_share": p["sentiment_share"]["neg"], "pos_share": p["sentiment_share"]["pos"],
            "aspects": {a["name"]: {"吐槽率": a["complaint_rate"], "夸赞率": a["praise_rate"]} for a in asp},
            "complaint_quotes": quotes,
        })
    kn = analysis.keyness(ds, top=25)
    kp = analysis.keyness(ds, target="pos", reference="neg", top=25)
    return {
        "dataset": ds.name,
        "total_reviews": len(ds.reviews),
        "products": prods,
        "negative_keywords": [t["term"] for t in kn["terms"]],
        "positive_keywords": [t["term"] for t in kp["terms"]],
        "note": "吐槽率 = 差评且提到该方面的评论 / 该商品全部评论；夸赞率同理",
    }


def _cache_path(ds: Dataset, payload: dict):
    h = hashlib.sha1(json.dumps(payload, ensure_ascii=False, sort_keys=True, default=str).encode()).hexdigest()[:12]
    return CACHE_DIR / f"report_{ds.id}_{h}.json"


def get_report(ds: Dataset, regenerate: bool = False) -> dict:
    payload = _payload(ds)
    path = _cache_path(ds, payload)
    if not regenerate:
        cached = cached_report(ds)
        if cached:
            return cached
    if not llm.available():
        raise llm.LLMUnavailable("未配置 DeepSeek API Key，无法生成 AI 报告")
    prompt = (
        "你是一名跨境电商选品分析师。下面是亚马逊同类竞品的买家评论统计结果（已由程序算好，数字可信）。"
        "请据此写一份中文选品分析，所有结论必须引用下面的数据，不要编造数据。"
        f"严格按这个 JSON 结构输出：\n{REPORT_SCHEMA}\n\n数据：\n"
        + json.dumps(payload, ensure_ascii=False)
    )
    out = llm.chat_json(prompt, system="你是严谨的电商数据分析师，只输出 JSON。", temperature=0.3)
    report = {"generated_at": dt.datetime.now().strftime("%Y-%m-%d %H:%M"), "model": "DeepSeek",
              "report": out}
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")
    return report


def cached_report(ds: Dataset) -> dict | None:
    path = _cache_path(ds, _payload(ds))
    if path.exists():
        return json.loads(path.read_text(encoding="utf8"))
    # 示例数据集自带一份已生成的报告，没有 API Key 也能展示
    bundled = SAMPLE_DIR / "ice_makers.report.json"
    if ds.kind == "sample" and bundled.exists():
        return {**json.loads(bundled.read_text(encoding="utf8")), "bundled": True}
    return None


def induce_lexicon(ds: Dataset) -> Lexicon:
    """让 DeepSeek 根据该数据集差评 / 好评的关键词，归纳出 6~10 个评价方面。"""
    kn = analysis.keyness(ds, top=80, min_docs=3)
    kp = analysis.keyness(ds, target="pos", reference="neg", top=60, min_docs=3)
    sample_titles = ds.reviews["title"].replace("", None).dropna().head(40).tolist()
    prompt = (
        "下面是某类商品英文评论中，差评和好评里显著高频的词（已做词形还原）。"
        "请把它们归纳成 6~10 个买家评价「方面」（如耐用性、售后、噪音、尺寸……），"
        "每个方面给出中文名、英文名和 8~20 个英文词条（每条 1~2 个词，用原形）。只输出 JSON：\n"
        '{"title": "品类中文名", "aspects": [{"id": "snake_case", "name": "中文名", "en": "English", "terms": ["..."]}]}\n\n'
        f"差评关键词：{', '.join(t['term'] for t in kn['terms'])}\n"
        f"好评关键词：{', '.join(t['term'] for t in kp['terms'])}\n"
        f"部分评论标题：{' | '.join(sample_titles)}"
    )
    out = llm.chat_json(prompt, system="你是电商评论分析专家，只输出 JSON。")
    aspects = []
    for a in out.get("aspects", []):
        terms = [t for t in a.get("terms", []) if normalize_term(t)]
        if a.get("id") and a.get("name") and terms:
            aspects.append({"id": a["id"], "name": a["name"], "en": a.get("en", ""), "terms": terms})
    if not aspects:
        raise ValueError("模型没有返回可用的方面")
    return Lexicon.from_dict({"name": f"induced_{ds.id}", "title": out.get("title", "自动归纳"),
                              "note": "由 DeepSeek 根据该数据集的关键性分析结果自动归纳", "aspects": aspects})
