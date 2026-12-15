import time
from typing import Any

from google import genai
from google.genai import types as genai_types

from app.core.config import settings
from app.integrations.llm.base import LLMProvider, LLMResponse


class GeminiProvider(LLMProvider):
    """LLMProvider implementation backed by Google Gemini via the google-genai SDK.

    Uses ``google.genai.Client`` (async-capable) — the modern replacement for
    the legacy ``google.generativeai`` package.  A single client is created at
    construction time and reused across calls (SDK best practice).

    Supports current Gemini models including ``gemini-3.8-flash``,
    ``gemini-3.5-flash-lite``, and ``gemini-4-hydrogen``.

    Token fields
    ------------
    The Gemini response exposes:
        - ``usage_metadata.prompt_token_count``     → prompt_tokens
        - ``usage_metadata.candidates_token_count`` +
          ``usage_metadata.thoughts_token_count``   → completion_tokens
        - ``prompt_tokens + completion_tokens``     → total_tokens

    Gemini 3.x / 4 reasoning models report internal thinking tokens separately
    in ``thoughts_token_count`` and bill them at the output token rate.
    Including them in ``completion_tokens`` keeps cost calculation accurate and
    preserves the ``TraceIn`` invariant ``total_tokens == prompt_tokens + completion_tokens``.

    Model echoing
    -------------
    The Gemini API does not echo the requested model alias in the response body,
    so we echo back ``resolved_model`` ourselves — consistent with what
    OpenAIProvider does by reading ``response.model``.
    """

    def __init__(
        self,
        api_key: str | None = None,
        default_model: str | None = None,
    ) -> None:
        self._client = genai.Client(
            api_key=api_key or settings.GEMINI_API_KEY,
        )
        self._default_model = default_model or settings.GEMINI_DEFAULT_MODEL

    async def complete(
        self,
        prompt: str,
        *,
        model: str | None = None,
        temperature: float | None = None,
    ) -> LLMResponse:
        resolved_model = model or self._default_model
        config_kwargs: dict[str, Any] = {
            "automatic_function_calling": genai_types.AutomaticFunctionCallingConfig(
                disable=True,
            ),
        }
        if temperature is not None:
            config_kwargs["temperature"] = temperature

        t0 = time.perf_counter()
        response = await self._client.aio.models.generate_content(
            model=resolved_model,
            contents=prompt,
            config=genai_types.GenerateContentConfig(**config_kwargs),
        )
        latency_ms = int((time.perf_counter() - t0) * 1000)

        usage = response.usage_metadata
        prompt_tokens = (usage.prompt_token_count or 0) if usage is not None else 0
        candidates_tokens = (
            (usage.candidates_token_count or 0) if usage is not None else 0
        )
        thoughts_tokens = (
            (getattr(usage, "thoughts_token_count", None) or 0)
            if usage is not None
            else 0
        )
        completion_tokens = candidates_tokens + thoughts_tokens
        total_tokens = prompt_tokens + completion_tokens

        return LLMResponse(
            output=response.text or "",
            model=resolved_model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            latency_ms=latency_ms,
        )
