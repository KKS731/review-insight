"""方面词典：把评论归到「耐用性」「噪音」「售后」等方面，并在原句中标出命中的词。

词条与评论用同一套处理（分词 → 去停用词 → 词形还原），只支持 1～2 个实词：
"stopped working" → "stop work"，"leaking" → "leak"。
"""
import json
from dataclasses import dataclass, field

from .config import ASPECT_DIR
from .textutil import TOKEN, lemma, stopwords


def normalize_term(term: str) -> str | None:
    sw = stopwords()
    toks = [lemma(t) for t in TOKEN.findall(term.lower()) if t not in sw and len(t) >= 2]
    if not toks or len(toks) > 2:
        return None
    return " ".join(toks)


@dataclass
class Aspect:
    id: str
    name: str
    en: str = ""
    terms: list = field(default_factory=list)       # 原始词条（展示用）
    keys: set = field(default_factory=set)          # 规范化后的词条

    def public(self) -> dict:
        return {"id": self.id, "name": self.name, "en": self.en, "terms": self.terms}


@dataclass
class Lexicon:
    name: str
    title: str
    aspects: list
    note: str = ""

    @classmethod
    def from_dict(cls, d: dict) -> "Lexicon":
        aspects = []
        for a in d["aspects"]:
            keys = {k for k in (normalize_term(t) for t in a["terms"]) if k}
            aspects.append(Aspect(id=a["id"], name=a["name"], en=a.get("en", ""), terms=a["terms"], keys=keys))
        return cls(name=d.get("name", "custom"), title=d.get("title", ""), aspects=aspects, note=d.get("note", ""))

    def to_dict(self) -> dict:
        return {"name": self.name, "title": self.title, "note": self.note,
                "aspects": [{"id": a.id, "name": a.name, "en": a.en, "terms": a.terms} for a in self.aspects]}

    def get(self, aspect_id: str) -> Aspect | None:
        return next((a for a in self.aspects if a.id == aspect_id), None)

    def match(self, terms: set) -> list:
        """一条评论（已提取的实词集合）命中了哪些方面。"""
        return [a.id for a in self.aspects if a.keys & terms]

    def matched_terms(self, aspect_id: str, terms: set) -> set:
        a = self.get(aspect_id)
        return (a.keys & terms) if a else set()


def load_lexicon(name: str) -> Lexicon:
    path = ASPECT_DIR / f"{name}.json"
    if not path.exists():
        raise FileNotFoundError(name)
    return Lexicon.from_dict(json.loads(path.read_text(encoding="utf8")))


def list_lexicons() -> list:
    out = []
    for p in sorted(ASPECT_DIR.glob("*.json")):
        d = json.loads(p.read_text(encoding="utf8"))
        out.append({"name": p.stem, "title": d.get("title", p.stem), "aspects": len(d.get("aspects", []))})
    return out


def highlight(text: str, keys: set) -> list:
    """返回 text 中命中 keys（规范化词条）的字符区间 [[start, end], ...]。"""
    if not keys:
        return []
    sw = stopwords()
    spans = []
    prev = None                                     # (lemma, start)
    for m in TOKEN.finditer(text.lower()):
        t = m.group(0)
        if t in sw or len(t) < 2:
            prev = None
            continue
        lt = lemma(t)
        if lt in keys:
            spans.append([m.start(), m.end()])
        if prev is not None and f"{prev[0]} {lt}" in keys:
            spans.append([prev[1], m.end()])
        prev = (lt, m.start())
    spans.sort()
    merged = []
    for s, e in spans:                              # 合并重叠区间
        if merged and s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    return merged
