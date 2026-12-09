"""
Enterprise Configuration & Secret-Redacting JSON Logger.
Validates environment variables and masks API keys/DB credentials in logs.
"""
import logging
import re
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), env_file_encoding="utf-8", extra="ignore"
    )

    # Co-located Cloud Databases (AWS eu-central-1)
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/chronograph"
    ZILLIZ_URI: str = ""
    ZILLIZ_TOKEN: str = ""
    UPSTASH_REDIS_URL: str = "redis://localhost:6379/0"

    # NVIDIA NIM Unified Multi-Model Gateway
    NVIDIA_API_KEY: str = ""
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"

    # Versatile Model Routing Pool (40 RPM per model on NIM)
    NIM_MODEL_GOOGLE_OPEN: str = "google/gemma-4-31b-it"
    NIM_MODEL_CODING_AGENT: str = "moonshotai/kimi-k3.1-pro"
    NIM_MODEL_DEEP_REASONING: str = "nvidia/nemotron-3-ultra-550b-a55b"
    NIM_MODEL_FAST_FALLBACK: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    NIM_MODEL_EMBEDDING: str = "nvidia/nemotron-3.5-embed-1b"
    NIM_MODEL_RERANKER: str = "nvidia/nemotron-3.5-rerank-8b"

    # Security Caps
    MAX_REPO_SIZE_KB: int = 51200  # 50 MB hard cap
    MAX_FILE_SIZE_BYTES: int = 256000  # 250 KB per source file
    AST_TIMEOUT_MICROS: int = 500000  # 500ms C-parser timeout per file


class SecretRedactingFilter(logging.Filter):
    """Automatically masks NVIDIA keys, Postgres URIs, and tokens from logs."""
    PATTERNS = [
        re.compile(r"nvapi-[a-zA-Z0-9_-]+"),
        re.compile(r"postgresql\+asyncpg://[^@\s]+@"),
        re.compile(r"rediss?://[^@\s]+@"),
    ]

    def filter(self, record: logging.LogRecord) -> bool:
        msg = str(record.getMessage())
        for pattern in self.PATTERNS:
            msg = pattern.sub("[REDACTED_SECRET]", msg)
        record.msg = msg
        record.args = ()
        return True


def setup_logger(name: str = "chronograph") -> logging.Logger:
    logger = logging.getLogger(name)
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.addFilter(SecretRedactingFilter())
        formatter = logging.Formatter(
            '{"time":"%(asctime)s", "level":"%(levelname)s", "module":"%(module)s", "msg":"%(message)s"}'
        )
        handler.setFormatter(formatter)
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
    return logger


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
logger = setup_logger()