"""Unit tests for GroqProvider, model alias normalization, and provider routing."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.integrations.llm.factory import get_provider, infer_provider_name
from app.integrations.llm.groq_provider import GroqProvider, normalize_groq_model


def test_normalize_groq_model_aliases_and_prefix() -> None:
    assert normalize_groq_model("gpt-oss-120b") == "openai/gpt-oss-120b"
    assert normalize_groq_model("gpt-oss-20b") == "openai/gpt-oss-20b"
    assert normalize_groq_model("qwen-3.8-27b") == "qwen/qwen3.8-27b"
    assert normalize_groq_model("groq/openai/gpt-oss-120b") == "openai/gpt-oss-120b"
    assert normalize_groq_model("llama-3.3-70b-versatile") == "llama-3.3-70b-versatile"


def test_infer_provider_name_routes_groq_gemini_openai() -> None:
    assert infer_provider_name("gemini-4-hydrogen") == "gemini"
    assert infer_provider_name("openai/gpt-oss-120b") == "groq"
    assert infer_provider_name("gpt-oss-120b") == "groq"
    assert infer_provider_name("qwen/qwen3.8-27b") == "groq"
    assert infer_provider_name("qwen-3.8-27b") == "groq"
    assert infer_provider_name("llama-3.3-70b-versatile") == "groq"
    assert infer_provider_name("groq/custom-model") == "groq"
    assert infer_provider_name("gpt-4o-mini") == "openai"


def test_get_provider_groq_returns_groq_provider() -> None:
    get_provider.cache_clear()
    try:
        with patch("app.integrations.llm.groq_provider.AsyncOpenAI"):
            provider = get_provider("groq")
        assert isinstance(provider, GroqProvider)
    finally:
        get_provider.cache_clear()


@pytest.mark.asyncio
async def test_groq_provider_complete_normalizes_model_and_parses_usage() -> None:
    fake_response = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content="POSITIVE"))],
        usage=SimpleNamespace(prompt_tokens=20, completion_tokens=5),
    )

    mock_client = MagicMock()
    mock_client.chat.completions.create = AsyncMock(return_value=fake_response)

    with patch("app.integrations.llm.groq_provider.AsyncOpenAI", return_value=mock_client):
        provider = GroqProvider(api_key="gsk_test_key")
        resp = await provider.complete("Say POSITIVE", model="gpt-oss-120b", temperature=0.0)

    mock_client.chat.completions.create.assert_awaited_once_with(
        model="openai/gpt-oss-120b",
        messages=[{"role": "user", "content": "Say POSITIVE"}],
        temperature=0.0,
    )
    assert resp.output == "POSITIVE"
    assert resp.model == "openai/gpt-oss-120b"
    assert resp.prompt_tokens == 20
    assert resp.completion_tokens == 5
    assert resp.total_tokens == 25
    assert resp.latency_ms >= 0
