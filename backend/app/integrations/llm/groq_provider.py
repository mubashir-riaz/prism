import time
from typing import Any

from openai import AsyncOpenAI

from app.core.config import settings
from app.integrations.llm.base import LLMProvider, LLMResponse

# Convenient shorthand aliases → official Groq model IDs
_MODEL_ALIASES: dict[str, str] = {
    "gpt-oss-120b": "openai/gpt-oss-120b",
    "gpt-oss-20b": "openai/gpt-oss-20b",
    "qwen-3.8-27b": "qwen/qwen3.8-27b",
    "qwen3.8-27b": "qwen/qwen3.8-27b",
}


def normalize_groq_model(model: str) -> str:
    """Normalize shorthand names and strip optional ``groq/`` prefix."""
    cleaned = model.strip()
    if cleaned.lower().startswith("groq/"):
        cleaned = cleaned[5:]
    return _MODEL_ALIASES.get(cleaned.lower(), cleaned)


class GroqProvider(LLMProvider):
    """LLMProvider backed by Groq's OpenAI-compatible Chat Completions API.

    Reuses ``openai.AsyncOpenAI`` pointed at ``https://api.groq.com/openai/v1``
    so no extra SDK dependency is required. Supports open-weight models such as
    ``openai/gpt-oss-120b``, ``openai/gpt-oss-20b``, ``qwen/qwen3.8-27b``,
    and ``llama-3.3-70b-versatile``.
    """

    def __init__(
        self,
        api_key: str | None = None,
        default_model: str | None = None,
        base_url: str | None = None,
    ) -> None:
        self._client = AsyncOpenAI(
            api_key=api_key or settings.GROQ_API_KEY,
            base_url=base_url or settings.GROQ_BASE_URL,
        )
        self._default_model = default_model or settings.GROQ_DEFAULT_MODEL

    async def complete(
        self,
        prompt: str,
        *,
        model: str | None = None,
        temperature: float | None = None,
    ) -> LLMResponse:
        resolved_model = normalize_groq_model(model or self._default_model)
        request_kwargs: dict[str, Any] = {
            "model": resolved_model,
            "messages": [{"role": "user", "content": prompt}],
        }
        if temperature is not None:
            request_kwargs["temperature"] = temperature

        t0 = time.perf_counter()
        response = await self._client.chat.completions.create(**request_kwargs)
        latency_ms = int((time.perf_counter() - t0) * 1000)

        output = (
            response.choices[0].message.content
            if response.choices and response.choices[0].message
            else ""
        ) or ""

        usage = response.usage
        prompt_tokens = (usage.prompt_tokens or 0) if usage is not None else 0
        completion_tokens = (usage.completion_tokens or 0) if usage is not None else 0
        total_tokens = prompt_tokens + completion_tokens

        return LLMResponse(
            output=output,
            model=resolved_model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            latency_ms=latency_ms,
        )
