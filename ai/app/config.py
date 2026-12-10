import os
from dataclasses import dataclass


@dataclass(frozen=True)
class AIConfig:
    llm_api_key: str = os.getenv("LLM_API_KEY", "").strip()
    llm_api_url: str = os.getenv("LLM_API_URL", "https://api.openai.com/v1/chat/completions").strip()
    llm_model: str = os.getenv("LLM_MODEL", "gpt-4o-mini").strip()
    llm_timeout_seconds: float = float(os.getenv("LLM_TIMEOUT_SECONDS", "6.0"))


def get_config() -> AIConfig:
    return AIConfig()
