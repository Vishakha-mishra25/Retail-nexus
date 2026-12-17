from typing import Any

from backend.app.data_access.warehouse_adapter import WarehouseAdapter
from backend.app.data_access.warehouse_factory import get_warehouse_adapter


class CatalogRepository:
    """Warehouse-neutral, read-only repository for Retail Nexus data."""

    def __init__(self, adapter: WarehouseAdapter | None = None):
        self.adapter = adapter or get_warehouse_adapter()

    def _validate_schema(self, schema: str) -> str:
        if schema not in {
                "bronze", "silver", "gold", "ops",
                "demo_bronze", "demo_silver", "demo_gold",
            }:
            raise ValueError(
                f"Schema '{schema}' is not an approved Retail Nexus schema."
            )
        return schema

    def _validate_table(self, table: str) -> str:
        if not table or not table.replace("_", "").isalnum():
            raise ValueError("Invalid table name.")
        return table

    def get_active_catalog(self) -> str:
        return self.adapter.get_active_catalog()

    def list_schemas(self) -> list[str]:
        return self.adapter.list_schemas()

    def list_tables(self, schema: str) -> list[str]:
        return self.adapter.list_tables(self._validate_schema(schema))

    def table_exists(self, schema: str, table: str) -> bool:
        schema = self._validate_schema(schema)
        table = self._validate_table(table)
        return table in self.adapter.list_tables(schema)

    def get_table_preview(
        self, schema: str, table: str, limit: int = 10
    ) -> list[dict[str, Any]]:
        schema = self._validate_schema(schema)
        table = self._validate_table(table)
        if not 1 <= limit <= 20000:
            raise ValueError("Preview limit must be between 1 and 20000.")
        return self.adapter.get_table_preview(schema, table, limit)

    
    def get_table_rows_by_column(
        self,
        schema: str,
        table: str,
        column: str,
        value: str,
        limit: int = 1000,
    ) -> list[dict[str, Any]]:
        """Read rows matching one exact column value for a focused investigation."""
        schema = self._validate_schema(schema)
        table = self._validate_table(table)
        if not column or not column.replace("_", "").isalnum():
            raise ValueError("Invalid column name.")
        if value is None or not str(value).strip():
            raise ValueError("A non-empty filter value is required.")
        if not 1 <= limit <= 1000:
            raise ValueError("Row limit must be between 1 and 1000.")

        query_method = getattr(self.adapter, "get_table_rows_by_column", None)
        if callable(query_method):
            return query_method(schema, table, column, str(value).strip(), limit)

        # Safe adapter-neutral fallback. The filter column is validated and
        # compared exactly; it is never interpolated into SQL by this layer.
        rows = self.adapter.get_table_preview(schema, table, 20000)
        target = str(value).strip().casefold()
        return [
            row for row in rows
            if row.get(column) is not None
            and str(row.get(column)).strip().casefold() == target
        ][:limit]

    def get_table_rows_by_sku(
        self, schema: str, table: str, sku: str, limit: int = 100
    ) -> list[dict[str, Any]]:
        schema = self._validate_schema(schema)
        table = self._validate_table(table)
        if not sku or not sku.strip():
            raise ValueError("SKU is required.")
        if not 1 <= limit <= 100:
            raise ValueError("SKU query limit must be between 1 and 100.")

        query_method = getattr(self.adapter, "get_table_rows_by_sku", None)
        if callable(query_method):
            return query_method(schema, table, sku.strip(), limit)
        # Compatibility fallback for adapters that have not implemented the
        # targeted query contract yet.
        rows = self.adapter.get_table_preview(schema, table, 100)
        target = sku.strip().casefold()
        keys = ("sku", "sku_id", "product_sku", "product_id", "item_sku")
        return [
            row for row in rows
            if any(
                row.get(key) is not None
                and str(row.get(key)).strip().casefold() == target
                for key in keys
            )
        ][:limit]

    def get_simulator_rows(
        self,
        schema: str,
        table: str,
        sku: str,
        store_id: str | None = None,
        limit: int = 1000,
    ) -> list[dict[str, Any]]:
        """Return rows explicitly scoped to one SKU (and optionally one store)."""
        schema = self._validate_schema(schema)
        table = self._validate_table(table)
        if not sku or not sku.strip():
            raise ValueError("SKU is required.")
        if not 1 <= limit <= 1000:
            raise ValueError("Simulator query limit must be between 1 and 1000.")
        query_method = getattr(self.adapter, "get_simulator_rows", None)
        if callable(query_method):
            return query_method(schema, table, sku.strip(), store_id, limit)
        # Safe compatibility fallback: use the same single canonical SKU key
        # as the Databricks adapter. OR-ing identifier columns can match a
        # different SKU when product_id and sku_id belong to different domains.
        rows = self.get_table_preview(schema, table, min(limit, 100))
        keys = ("sku_id", "sku", "product_sku", "item_sku", "product_id")
        target = sku.strip().casefold()
        matched = []
        for row in rows:
            row_sku = next(
                (str(row[key]).strip() for key in keys
                 if row.get(key) is not None and str(row[key]).strip()),
                None,
            )
            if row_sku is None or row_sku.casefold() != target:
                continue
            if store_id:
                row_store = next(
                    (str(row[key]).strip() for key in ("store_id", "store_code", "location_id")
                     if row.get(key) is not None and str(row[key]).strip()),
                    None,
                )
                if row_store is None or row_store.casefold() != store_id.strip().casefold():
                    continue
            matched.append(row)
        return matched[:limit]

    def get_decisions(
        self,
        filters: dict[str, str],
        limit: int = 25,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        if not 1 <= limit <= 100:
            raise ValueError("Decision limit must be between 1 and 100.")

        if offset < 0:
            raise ValueError("Decision offset cannot be negative.")

        return self.adapter.get_decisions(filters, limit, offset)

    def get_decision_by_id(
        self, decision_id: str
    ) -> dict[str, Any] | None:
        if not decision_id or len(decision_id) > 256:
            raise ValueError("Invalid decision ID.")

        return self.adapter.get_decision_by_id(decision_id)

    def get_decision_summary(self) -> dict[str, Any]:
        return self.adapter.get_decision_summary()
    def get_sales_history(self) -> list[dict[str, Any]]:
        return self.adapter.get_sales_history()

    def insert_marketing_campaign(self, campaign: dict[str, Any]) -> None:
        writer = getattr(self.adapter, "insert_marketing_campaign", None)
        if not callable(writer):
            raise RuntimeError("The configured warehouse does not support campaign creation.")
        writer(campaign)
