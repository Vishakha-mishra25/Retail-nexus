
from typing import Any, Protocol


class WarehouseAdapter(Protocol):
    """Warehouse-neutral contract for Retail Nexus data access."""

    def get_active_catalog(self) -> str:
        ...

    def list_schemas(self) -> list[str]:
        ...

    def list_tables(self, schema: str) -> list[str]:
        ...

    def get_table_preview(
        self, schema: str, table: str, limit: int = 10
    ) -> list[dict[str, Any]]:
        ...

    def get_table_rows_by_column(
        self, schema: str, table: str, column: str, value: str, limit: int = 1000
    ) -> list[dict[str, Any]]:
        ...

    def get_table_rows_by_sku(
        self, schema: str, table: str, sku: str, limit: int = 100
    ) -> list[dict[str, Any]]:
        ...

    def get_decisions(
        self,
        filters: dict[str, str],
        limit: int,
        offset: int,
    ) -> list[dict[str, Any]]:
        ...

    def get_decision_by_id(
        self, decision_id: str
    ) -> dict[str, Any] | None:
        ...

    def get_decision_summary(self) -> dict[str, Any]:
        ...
    def get_sales_history(self) -> list[dict[str, Any]]:
        ...