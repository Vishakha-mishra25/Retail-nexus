from backend.app.core.config import get_settings
from backend.app.data_access.databricks_adapter import DatabricksAdapter
from backend.app.data_access.warehouse_adapter import WarehouseAdapter


def get_warehouse_adapter() -> WarehouseAdapter:
    settings = get_settings()
    provider = settings.warehouse_provider.strip().lower()

    if provider == "databricks":
        return DatabricksAdapter(settings)

    raise ValueError(
        f"Unsupported warehouse provider '{provider}'. "
        "This build currently implements Databricks; additional adapters "
        "can be registered without changing business services."
    )
