import os
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ai_env: str = Field(default="development", alias="AI_ENV")
    ai_service_host: str = Field(default="0.0.0.0", alias="AI_SERVICE_HOST")
    ai_service_port: int = Field(default=8000, alias="AI_SERVICE_PORT")
    internal_service_key: str = Field(default="", alias="INTERNAL_SERVICE_KEY")
    dataset_path: str = Field(default="../data", alias="DATASET_PATH")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")

    service_name: str = "skillgraph-ai-service"
    service_version: str = "0.1.0"
    model_version: str = "phase1-scaffold"
    scoring_version: str = "1.0.0"

    @property
    def resolved_dataset_path(self) -> Path:
        return Path(self.dataset_path).resolve()

    @property
    def is_production(self) -> bool:
        return self.ai_env.lower() == "production"


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.is_production and len(settings.internal_service_key) < 16:
        raise RuntimeError(
            "INTERNAL_SERVICE_KEY must be set to at least 16 characters in production."
        )
    return settings


def dataset_dir_exists(path: Path | None = None) -> bool:
    target = path if path is not None else get_settings().resolved_dataset_path
    return target.exists() and target.is_dir() and os.access(target, os.R_OK)
