from typing import Literal, Optional
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    APP_NAME: str = "Prism"
    APP_ENV: Literal["dev", "staging", "prod"] = "dev"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/v1"
    DATABASE_URL: Optional[str] = "postgresql+asyncpg://postgres:postgres@localhost:5432/prism"
    LOG_LEVEL: str = "INFO"

    # Auth — SECRET_KEY has no default; the app will refuse to start if it is
    # absent from the environment (pydantic-settings raises ValidationError).
    SECRET_KEY: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours
    JWT_ALGORITHM: str = "HS256"
    PASSWORD_MIN_LENGTH: int = 8

    # LLM
    OPENAI_API_KEY: str | None = None
    LLM_DEFAULT_MODEL: str = "gpt-4o-mini"
    LLM_PROVIDER: str = "openai"

    # Gemini
    GEMINI_API_KEY: str | None = None
    GEMINI_DEFAULT_MODEL: str = "gemini-3.8-flash"

    # Groq (OpenAI-compatible endpoint)
    GROQ_API_KEY: str | None = None
    GROQ_DEFAULT_MODEL: str = "openai/gpt-oss-120b"
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"

    # Evaluation pipeline
    EVAL_CONCURRENCY: int = 5
    EVAL_PER_ROW_TIMEOUT_SEC: int = 60

    # LLM-as-judge
    JUDGE_MODEL: str = "gpt-4o-mini"
    JUDGE_TEMPERATURE: float = 0.0

    # Regression detection
    REGRESSION_SCORE_THRESHOLD: float = 0.05
    REGRESSION_COST_PCT_THRESHOLD: float = 20.0
    REGRESSION_LATENCY_PCT_THRESHOLD: float = 20.0

    @model_validator(mode="after")
    def validate_database_url(self) -> "Settings":
        if self.APP_ENV in ("staging", "prod"):
            if not self.DATABASE_URL or not self.DATABASE_URL.strip():
                raise ValueError(
                    f"DATABASE_URL must be set and non-empty in '{self.APP_ENV}' environment."
                )
        return self


settings = Settings()
