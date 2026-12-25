from functools import lru_cache

from app.core.config import settings
from app.integrations.llm.base import LLMProvider
from app.integrations.llm.gemini_provider import GeminiProvider
from app.integrations.llm.groq_provider import GroqProvider
from app.integrations.llm.openai_provider import OpenAIProvider

_GROQ_MODEL_PREFIXES = (
    "groq/",
    "openai/gpt-oss",
    "gpt-oss",
    "qwen",
    "llama",
    "meta-llama/",
    "moonshotai/",
    "mixtral",
    "deepseek",
    "compound",
)


def infer_provider_name(model: str | None) -> str | None:
    """Infer provider name from a model identifier, or return ``None`` to use the default."""
    if not model:
        return None
    lower = model.strip().lower()
    if lower.startswith("gemini"):
        return "gemini"
    if lower.startswith(_GROQ_MODEL_PREFIXES):
        return "groq"
    if lower.startswith(("gpt-", "o1", "o3", "o4")):
        return "openai"
    return None


@lru_cache(maxsize=6)
def get_provider(name: str | None = None) -> LLMProvider:
    """
    Return a cached LLMProvider instance for the given provider name.

    Supported names
    ---------------
    ``"openai"``  → :class:`~app.integrations.llm.openai_provider.OpenAIProvider`
    ``"gemini"``  → :class:`~app.integrations.llm.gemini_provider.GeminiProvider`
    ``"groq"``    → :class:`~app.integrations.llm.groq_provider.GroqProvider`

    Raises
    ------
    ValueError
        If *name* does not match any known provider.
    """
    name = name or settings.LLM_PROVIDER
    if name == "openai":
        return OpenAIProvider()
    if name == "gemini":
        return GeminiProvider()
    if name == "groq":
        return GroqProvider()
    raise ValueError(f"Unknown LLM provider: {name!r}")
