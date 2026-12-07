
from unittest.mock import MagicMock

import pytest

from backend.app.core.config import Settings
from backend.app.data_access.databricks_client import (
    DatabricksNotConfiguredError,
    open_databricks_connection,
)


def test_missing_credentials_raise_error(monkeypatch):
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

    with pytest.raises(DatabricksNotConfiguredError):
        with open_databricks_connection(settings):
            pass


def test_connection_uses_configured_credentials(monkeypatch):
    mock_connection = MagicMock()

    captured = {}

    def fake_connect(**kwargs):
        captured.update(kwargs)
        return mock_connection

    monkeypatch.setattr(
        "backend.app.data_access.databricks_client.sql.connect",
        fake_connect,
    )

    settings = Settings(
        _env_file=None,
        databricks_server_hostname="example.cloud.databricks.com",
        databricks_http_path="/sql/1.0/warehouses/test123",
        databricks_token="test-token",
    )

    with open_databricks_connection(settings) as connection:
        assert connection is mock_connection

    assert captured["server_hostname"] == (
        "example.cloud.databricks.com"
    )
    assert captured["http_path"] == (
        "/sql/1.0/warehouses/test123"
    )
    assert captured["access_token"] == "test-token"

    mock_connection.close.assert_called_once()


def test_connection_closes_after_exception(monkeypatch):
    mock_connection = MagicMock()

    monkeypatch.setattr(
        "backend.app.data_access.databricks_client.sql.connect",
        lambda **kwargs: mock_connection,
    )

    settings = Settings(
        _env_file=None,
        databricks_server_hostname="example.cloud.databricks.com",
        databricks_http_path="/sql/1.0/warehouses/test123",
        databricks_token="test-token",
    )

    with pytest.raises(ValueError):
        with open_databricks_connection(settings):
            raise ValueError("Simulated query failure")

    mock_connection.close.assert_called_once()
