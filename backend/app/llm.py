"""DeepSeek 调用（OpenAI 兼容接口）。未配置 API Key 时抛出 LLMUnavailable。"""
import json
from functools import lru_cache

from . import config


class LLMUnavailable(RuntimeError):
    pass


def available() -> bool:
    return bool(config.DEEPSEEK_API_KEY)


@lru_cache(maxsize=1)
def _client():
    if not available():
        raise LLMUnavailable("未配置 DEEPSEEK_API_KEY（见 .env.example）")
    from openai import OpenAI
    return OpenAI(api_key=config.DEEPSEEK_API_KEY, base_url=config.DEEPSEEK_BASE_URL, timeout=120)


def chat_json(prompt: str, system: str = "You are a helpful assistant.", temperature: float = 0.0,
              max_tokens: int = 4000) -> dict:
    """要求模型只返回 JSON，并解析成 dict。"""
    resp = _client().chat.completions.create(
        model=config.DEEPSEEK_MODEL,
        messages=[{"role": "system", "content": system}, {"role": "user", "content": prompt}],
        temperature=temperature,
        max_tokens=max_tokens,
        response_format={"type": "json_object"},
    )
    return json.loads(resp.choices[0].message.content)


def chat_stream(prompt: str, system: str = "You are a helpful assistant.", temperature: float = 0.4,
                max_tokens: int = 3000):
    """流式调用：模型每生成一小段文字就 yield 一次。"""
    stream = _client().chat.completions.create(
        model=config.DEEPSEEK_MODEL,
        messages=[{"role": "system", "content": system}, {"role": "user", "content": prompt}],
        temperature=temperature,
        max_tokens=max_tokens,
        stream=True,
    )
    for chunk in stream:
        if chunk.choices and chunk.choices[0].delta.content:
            yield chunk.choices[0].delta.content
