"""文本清洗、分词、分句等基础工具。"""
import html
import re
from functools import lru_cache

_TAG = re.compile(r"<[^>]+>")
_VIDEO = re.compile(r"\[\[VIDEOID:[^\]]*\]\]\s*", re.I)   # 亚马逊视频评论的占位符
_BR = re.compile(r"<br\s*/?>", re.I)
TOKEN = re.compile(r"[a-z]+(?:'[a-z]+)?")


def clean_html(s) -> str:
    """去掉评论里的 HTML 标签和实体（亚马逊评论常带 <br />）。"""
    if not isinstance(s, str):
        return ""
    s = html.unescape(s)
    s = _VIDEO.sub("", s)
    s = _BR.sub("\n", s)
    s = _TAG.sub(" ", s)
    s = re.sub(r"[ \t]+", " ", s)
    return re.sub(r"\n{3,}", "\n\n", s).strip()


@lru_cache(maxsize=1)
def stopwords() -> frozenset:
    from nltk.corpus import stopwords as sw
    words = set(sw.words("english"))
    # 评论里高频但没有信息量的词
    words |= {"would", "could", "also", "get", "got", "one", "even", "really", "much", "us", "im", "ive",
              "it's", "i'm", "i've", "don't", "didn't", "doesn't", "can't", "won't", "isn't", "wasn't",
              "that's", "there's", "they're", "you're", "we're", "i'd", "i'll", "thing", "things",
              "amazon", "product", "item", "bought", "buy", "purchase", "purchased"}
    return frozenset(words)


@lru_cache(maxsize=200_000)
def lemma(word: str) -> str:
    """词形还原：先按名词、再按动词（leaks→leak，leaking→leak）。"""
    wnl = _wnl()
    return wnl.lemmatize(wnl.lemmatize(word, "n"), "v")


@lru_cache(maxsize=1)
def _wnl():
    from nltk.stem import WordNetLemmatizer
    return WordNetLemmatizer()


def tokens(text: str) -> list:
    if not isinstance(text, str):
        return []
    return TOKEN.findall(text.lower())


def content_terms(text: str, bigrams: bool = True) -> set:
    """一条评论里出现的「实词」及原文中紧邻的实词二元组（都做了词形还原）。

    二元组只在原文相邻的两个实词之间构造，不在去掉停用词之后拼接，
    避免把「not working」去掉 not 后拼出不存在的搭配。
    """
    sw = stopwords()
    toks = tokens(text)
    out = set()
    prev = None
    for t in toks:
        if t in sw or len(t) < 2:
            prev = None
            continue
        lt = lemma(t)
        out.add(lt)
        if bigrams and prev is not None:
            out.add(prev + " " + lt)
        prev = lt
    return out


_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'])|\n+")


def sentences(text: str) -> list:
    """轻量分句（比 nltk.sent_tokenize 快很多，评论场景够用）。"""
    return [s.strip() for s in _SENT.split(text) if len(s.strip()) > 2]
