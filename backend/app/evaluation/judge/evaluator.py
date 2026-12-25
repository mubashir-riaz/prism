"""LLM-as-judge evaluator with persistent content-addressed caching."""

from __future__ import annotations

from typing import TYPE_CHECKING

from app.core.config import settings
from app.core.judge_cache import get_cached_judge_score, set_cached_judge_score
from app.evaluation.base import Evaluator, Score
from app.evaluation.judge.parser import JudgeParseError, parse_judge_response
from app.evaluation.judge.prompt import DEFAULT_RUBRIC, build_judge_prompt
from app.utils.hashing import sha256_hex

if TYPE_CHECKING:
    from app.integrations.llm.base import LLMProvider


class JudgeEvaluator(Evaluator):
    """Qualitative pointwise 1–5 evaluator backed by an LLM and persistent cache.

    Fail-soft guarantees:
    - Provider/network errors return ``Score(value=0.0, rationale="judge_error: ...")``
      and are **not** cached so transient outages retry on the next run.
    - Unparseable judge responses return ``Score(value=0.0, rationale="parse_error: ...")``
      and **are** cached so deterministic bad outputs don't waste repeat calls.
    """

    name = "judge"

    def __init__(
        self,
        *,
        rubric: str = DEFAULT_RUBRIC,
        model: str | None = None,
    ) -> None:
        self.rubric = rubric
        # Read settings at construction time, not module import time.
        self.model = model or settings.JUDGE_MODEL
        self._provider: LLMProvider | None = None

    def _get_provider(self) -> LLMProvider:
        """Lazily import and instantiate the LLM provider for ``self.model``."""
        if self._provider is None:
            from app.integrations.llm.factory import infer_provider_name

            provider_name = infer_provider_name(self.model)
            if provider_name == "gemini":
                from app.integrations.llm.gemini_provider import GeminiProvider

                self._provider = GeminiProvider()
            elif provider_name == "groq":
                from app.integrations.llm.groq_provider import GroqProvider

                self._provider = GroqProvider()
            else:
                from app.integrations.llm.openai_provider import OpenAIProvider

                self._provider = OpenAIProvider()
        return self._provider

    def _cache_key(
        self,
        *,
        input: str,
        output: str,
        expected: str,
    ) -> tuple[str, str]:
        """Return ``(cache_key_hex_64, rubric_hash_16)`` for the given inputs."""
        rubric_hash = sha256_hex(self.rubric.encode("utf-8"))[:16]
        payload = f"{self.model}|{rubric_hash}|{input}|{output}|{expected}"
        key_hex = sha256_hex(payload.encode("utf-8"))
        return key_hex, rubric_hash

    async def score(
        self,
        *,
        input: str,
        output: str,
        expected: str,
    ) -> Score:
        cache_key, rubric_hash = self._cache_key(
            input=input,
            output=output,
            expected=expected,
        )

        # 1. Persistent cache lookup
        cached = await get_cached_judge_score(cache_key=cache_key)
        if cached is not None:
            cached_value, cached_rationale = cached
            return Score(
                name=self.name,
                value=cached_value,
                rationale=cached_rationale,
            )

        # 2. Call judge LLM (fail-soft, uncached on provider error)
        prompt = build_judge_prompt(
            input=input,
            output=output,
            expected=expected,
            rubric=self.rubric,
        )
        try:
            provider = self._get_provider()
            resp = await provider.complete(
                prompt,
                model=self.model,
                temperature=settings.JUDGE_TEMPERATURE,
            )
            raw_text = resp.output
        except Exception as exc:
            return Score(
                name=self.name,
                value=0.0,
                rationale=f"judge_error: {type(exc).__name__}: {exc}",
            )

        # 3. Parse response (fail-soft, cached on parse error)
        try:
            normalized_score, rationale, raw_score = parse_judge_response(raw_text)
        except JudgeParseError as exc:
            error_rationale = f"parse_error: {exc}"
            await set_cached_judge_score(
                cache_key=cache_key,
                model=self.model,
                rubric_hash=rubric_hash,
                score=0.0,
                rationale=error_rationale,
                raw_response=raw_text,
            )
            return Score(name=self.name, value=0.0, rationale=error_rationale)

        # 4. Cache and return successful score
        formatted_rationale = f"[raw={raw_score}] {rationale}"
        await set_cached_judge_score(
            cache_key=cache_key,
            model=self.model,
            rubric_hash=rubric_hash,
            score=normalized_score,
            rationale=formatted_rationale,
            raw_response=raw_text,
        )
        return Score(
            name=self.name,
            value=normalized_score,
            rationale=formatted_rationale,
        )
