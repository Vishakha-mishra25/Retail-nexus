from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "retail-nexus-api"
    app_env: str = "development"
    app_host: str = "127.0.0.1"
    app_port: int = 8000
    log_level: str = "INFO"
    cors_origins_raw: str = "http://localhost:5173,http://127.0.0.1:5173"

    warehouse_provider: str = "databricks"
    databricks_server_hostname: str | None = None
    databricks_http_path: str | None = None
    databricks_token: str | None = None
    databricks_catalog: str = "retail_nexus"
    databricks_schema: str = "gold"
    approval_db_path: str = "data/retail_nexus_ops.db"

    # Authentication (local SQLite session store; bootstrap admin via environment).
    auth_db_path: str = "data/retail_nexus_auth.db"
    auth_secret_key: SecretStr = SecretStr("CHANGE-ME-BEFORE-DEPLOYMENT-USE-A-LONG-RANDOM-SECRET")
    auth_token_expire_minutes: int = Field(default=60, gt=0, le=1440)
    auth_bootstrap_admin_email: str | None = None
    auth_bootstrap_admin_password: SecretStr | None = None
    auth_bootstrap_admin_name: str = "Retail Nexus Administrator"

    # LLM settings: Amazon Bedrock with Claude is the production provider.
    llm_enabled: bool = False
    llm_provider: Literal["mock", "bedrock"] = "mock"
    llm_timeout_seconds: int = Field(default=90, gt=0)
    llm_max_retries: int = Field(default=2, ge=0, le=5)
    llm_max_output_tokens: int = Field(default=6000, gt=0)

    # Amazon Bedrock / Claude settings. Credentials are optional when boto3
    # can resolve an IAM role, AWS profile, or standard environment variables.
    aws_region: str = "us-east-1"
    bedrock_model_id: str = "us.anthropic.claude-sonnet-4-6"
    aws_access_key_id: SecretStr | None = None
    aws_secret_access_key: SecretStr | None = None
    aws_session_token: SecretStr | None = None

    @property
    def bedrock_configured(self) -> bool:
        # Credentials may be supplied by boto3's default credential chain.
        return bool(self.llm_enabled and self.llm_provider == "bedrock" and self.bedrock_model_id and self.aws_region)

    @property
    def llm_configured(self) -> bool:
        if not self.llm_enabled:
            return False
        if self.llm_provider == "mock":
            return True
        if self.llm_provider == "bedrock":
            return self.bedrock_configured
        return False

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]

    @property
    def databricks_configured(self) -> bool:
        return all([self.databricks_server_hostname, self.databricks_http_path, self.databricks_token])


@lru_cache
def get_settings() -> Settings:
    return Settings()
