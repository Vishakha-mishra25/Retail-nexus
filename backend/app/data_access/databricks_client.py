from contextlib import contextmanager
from collections.abc import Iterator

from databricks import sql

from backend.app.core.config import Settings, get_settings


class DatabricksNotConfiguredError(RuntimeError):
    pass


@contextmanager
def open_databricks_connection(settings: Settings | None = None) -> Iterator[object]:
    # No network connection is opened at import time.
    config = settings or get_settings()
    if not config.databricks_configured:
        raise DatabricksNotConfiguredError(
            "Databricks is not configured. Set approved connection values in your local .env."
        )

    connection = sql.connect(
        server_hostname=config.databricks_server_hostname,
        http_path=config.databricks_http_path,
        access_token=config.databricks_token,
    )
    try:
        yield connection
    finally:
        connection.close()
