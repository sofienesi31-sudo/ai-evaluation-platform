"""Application settings, loaded from environment variables (see .env.example)."""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PLACEHOLDER_SECRET = "change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "AI Evaluation Platform"
    environment: str = Field(default="development", pattern="^(development|test|production)$")
    database_url: str = "sqlite:///./ai_eval.db"
    jwt_secret: str = PLACEHOLDER_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    cors_origins: list[str] = ["http://localhost:5173"]
    max_upload_bytes: int = 5 * 1024 * 1024
    allow_registration: bool = True
    sql_echo: bool = False

    def validate_for_runtime(self) -> None:
        """Refuse to run in production with an insecure secret."""
        if self.environment == "production" and (
            self.jwt_secret == PLACEHOLDER_SECRET or len(self.jwt_secret) < 32
        ):
            raise RuntimeError("JWT_SECRET must be a random value of 32+ chars in production")


@lru_cache
def get_settings() -> Settings:
    return Settings()
