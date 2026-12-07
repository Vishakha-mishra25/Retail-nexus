from backend.app.core.config import Settings


def test_default_databricks_configuration_is_not_enabled(monkeypatch):
    for name in (
        "DATABRICKS_SERVER_HOSTNAME",
        "DATABRICKS_HTTP_PATH",
        "DATABRICKS_TOKEN",
    ):
        monkeypatch.delenv(name, raising=False)

    settings = Settings(
        _env_file=None,
        databricks_server_hostname=None,
        databricks_http_path=None,
        databricks_token=None,
    )

    assert settings.databricks_configured is False
    assert settings.databricks_catalog == "retail_nexus"
    assert settings.databricks_schema == "gold"


def test_cors_origins_are_parsed():
    settings = Settings(
        _env_file=None,
        cors_origins_raw="http://localhost:5173, http://127.0.0.1:5173",
    )

    assert settings.cors_origins == [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
def test_llm_is_disabled_by_default():
    settings = Settings(_env_file=None)

    assert settings.llm_enabled is False
    assert settings.llm_provider == "mock"
    assert settings.llm_configured is False


def test_mock_llm_can_be_enabled():
    settings = Settings(
        _env_file=None,
        llm_enabled=True,
        llm_provider="mock",
    )

    assert settings.llm_configured is True


def test_openai_requires_model_and_api_key():
    settings = Settings(
        _env_file=None,
        llm_enabled=True,
        llm_provider="openai",
        llm_model="",
        llm_api_key=None,
    )

    assert settings.llm_configured is False