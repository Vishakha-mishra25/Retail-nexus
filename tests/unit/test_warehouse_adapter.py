from backend.app.core.config import Settings
from backend.app.data_access.warehouse_factory import get_warehouse_adapter
from backend.app.data_access.databricks_adapter import DatabricksAdapter


def test_warehouse_provider_defaults_to_databricks():
    settings = Settings(_env_file=None)
    assert settings.warehouse_provider == "databricks"


def test_databricks_adapter_uses_configured_catalog():
    settings = Settings(
        _env_file=None,
        databricks_catalog="retail_nexus",
        databricks_server_hostname="example.cloud.databricks.com",
        databricks_http_path="/sql/1.0/warehouses/test",
        databricks_token="unit-test-token",
    )
    adapter = DatabricksAdapter(settings)
    assert adapter.catalog == "retail_nexus"


def test_unsupported_provider_fails_clearly(monkeypatch):
    from backend.app.core.config import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("WAREHOUSE_PROVIDER", "unknown")
    try:
        try:
            get_warehouse_adapter()
            assert False, "Expected unsupported provider to fail"
        except ValueError as exc:
            assert "Unsupported warehouse provider" in str(exc)
    finally:
        get_settings.cache_clear()
