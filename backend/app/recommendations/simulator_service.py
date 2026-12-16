from __future__ import annotations

from typing import Any

from backend.app.data_access.catalog_repository import CatalogRepository
from backend.app.services.store_locations import store_location


class RecommendationSimulatorService:
    """Read-only, SKU-scoped evidence provider for deterministic what-if scenarios."""

    SCHEMA = "demo_gold"
    CORE_TABLES = (
        "product_performance",
        "inventory_risk",
        "sales_performance",
        "purchase_order_analytics",
        "promotion_performance",
    )
    CALENDAR_TABLE_CANDIDATES = (
        "holiday_calendar",
        "festival_calendar",
        "calendar_events",
        "seasonality_calendar",
        "campaign_calendar",
        "promotion_calendar",
    )

    def __init__(self, repository: CatalogRepository | None = None):
        self.repository = repository or CatalogRepository()

    @staticmethod
    def _get(row: dict[str, Any], *keys: str) -> Any:
        lookup = {str(k).casefold(): v for k, v in row.items()}
        for key in keys:
            value = lookup.get(key.casefold())
            if value is not None and value != "":
                return value
        return None

    @classmethod
    def _sku(cls, row: dict[str, Any]) -> str | None:
        value = cls._get(row, "sku", "product_sku", "product_id", "item_sku")
        return str(value).strip() if value is not None else None

    def get_products(self) -> dict[str, Any]:
        rows = self.repository.get_table_preview(self.SCHEMA, "product_performance", 100)
        products: dict[str, dict[str, Any]] = {}
        for row in rows:
            sku = self._sku(row)
            if not sku:
                continue
            products.setdefault(sku.casefold(), {
                "sku": sku,
                "name": self._get(row, "product_name", "name", "description") or sku,
                "category": self._get(row, "category", "product_category"),
            })
        return {
            "data_environment": "DATABRICKS_DEMO_GOLD",
            "source_table": f"{self.SCHEMA}.product_performance",
            "products": list(products.values()),
            "products_without_sku_excluded": True,
        }

    def get_inputs(self, sku: str, store_id: str | None = None, po_id: str | None = None) -> dict[str, Any]:
        if not sku or not sku.strip():
            raise ValueError("A SKU is required.")
        tables = set(self.repository.list_tables(self.SCHEMA))
        datasets: dict[str, list[dict[str, Any]]] = {}
        source_status: dict[str, dict[str, Any]] = {}

        for table in self.CORE_TABLES:
            if table not in tables:
                datasets[table] = []
                source_status[table] = {"status": "TABLE_NOT_FOUND", "rows": 0}
                continue
            # Product attributes are usually SKU-level, while operational
            # datasets may also be store-level. Keep the product lookup SKU-only.
            scoped_store = store_id if table != "product_performance" else None
            rows = self.repository.get_simulator_rows(
                self.SCHEMA, table, sku.strip(), store_id=scoped_store, limit=1000
            )
            if table == "purchase_order_analytics" and po_id:
                rows = [row for row in rows if str(self._get(row, "po_id", "purchase_order_id") or "").strip().casefold() == po_id.strip().casefold()]
            datasets[table] = rows
            source_status[table] = {
                "status": "AVAILABLE" if rows else "NO_MATCHING_SELECTED_RECORD" if table == "purchase_order_analytics" and po_id else "NO_MATCHING_SKU_ROWS",
                "rows": len(rows),
                "scope": "SKU_STORE_AND_PO" if table == "purchase_order_analytics" and po_id else "SKU_AND_STORE" if store_id else "SKU",
            }

        calendar: dict[str, list[dict[str, Any]]] = {}
        calendar_tables = set(self.CALENDAR_TABLE_CANDIDATES).intersection(tables)
        calendar_tables.update(
            table for table in tables
            if any(token in table.casefold() for token in ("calendar", "holiday", "festival", "seasonality", "campaign"))
        )
        for table in sorted(calendar_tables):
            rows = self.repository.get_table_preview(self.SCHEMA, table, 100)
            calendar[table] = rows
            source_status[table] = {
                "status": "AVAILABLE" if rows else "NO_ROWS",
                "rows": len(rows),
                "scope": "TABLE_CONTEXT_ONLY",
            }

        store_options: dict[str, str] = {}
        for table in ("inventory_risk", "sales_performance", "purchase_order_analytics"):
            # Keep the complete store selector even after the user filters one store.
            store_rows = datasets[table]
            if store_id and table in tables:
                store_rows = self.repository.get_simulator_rows(
                    self.SCHEMA, table, sku.strip(), store_id=None, limit=1000
                )
            for row in store_rows:
                store = self._get(row, "store_id", "store_code", "location_id")
                if store is not None:
                    store_key = str(store)
                    location = store_location(store_key, {
                        "store_name": self._get(row, "store_name", "location_name"),
                        "city": self._get(row, "city"),
                        "region": self._get(row, "region", "state"),
                    })
                    store_options[store_key] = location["store_name"]

        # Campaign risk analysis is the joined campaign-level source of truth
        # for planned demand, projected stock, supplier enrichment and PO ETA.
        try:
            gold_tables = set(self.repository.list_tables("demo_gold"))
            if "campaign_risk_analysis" in gold_tables:
                campaign_rows = self.repository.get_simulator_rows(
                    "demo_gold", "campaign_risk_analysis", sku.strip(),
                    store_id=store_id, limit=1000
                )
                datasets["campaign_risk_analysis"] = campaign_rows
                source_status["campaign_risk_analysis"] = {
                    "status": "AVAILABLE" if campaign_rows else "NO_MATCHING_SKU_ROWS",
                    "rows": len(campaign_rows), "scope": "SKU_AND_STORE" if store_id else "SKU",
                }
            else:
                datasets["campaign_risk_analysis"] = []
                source_status["campaign_risk_analysis"] = {"status": "TABLE_NOT_FOUND", "rows": 0}
        except Exception as exc:
            datasets["campaign_risk_analysis"] = []
            source_status["campaign_risk_analysis"] = {"status": "READ_ERROR", "rows": 0, "detail": str(exc)[:240]}

        # The operational simulation dataset is the authoritative SKU/store source
        # for this workspace. Read it separately from legacy Demo Gold aggregates.
        try:
            bronze_tables = set(self.repository.list_tables("bronze"))
        except Exception:
            bronze_tables = set()
        sim_sources = {
            "sim_products": ("sim_products", None),
            "sim_inventory": ("sim_inventory", store_id),
            "sim_sales_daily": ("sim_sales_daily", store_id),
            "sim_purchase_orders": ("sim_purchase_orders", store_id),
        }
        for output_key, (table_name, scoped_store) in sim_sources.items():
            if table_name in bronze_tables:
                try:
                    rows = self.repository.get_simulator_rows(
                        "bronze", table_name, sku.strip(), store_id=scoped_store, limit=1000
                    )
                    datasets[output_key] = rows
                    source_status[output_key] = {
                        "status": "AVAILABLE" if rows else "NO_MATCHING_SKU_ROWS",
                        "rows": len(rows),
                        "scope": "SKU_AND_STORE" if scoped_store else "SKU",
                    }
                except Exception as exc:
                    datasets[output_key] = []
                    source_status[output_key] = {"status": "READ_ERROR", "rows": 0, "detail": str(exc)[:240]}
            else:
                datasets[output_key] = []
                source_status[output_key] = {"status": "TABLE_NOT_FOUND", "rows": 0}

        return {
            "data_environment": "DATABRICKS_BRONZE_SIMULATION_PLUS_DEMO_GOLD",
            "selected_sku": sku.strip(),
            "selected_store_id": store_id,
            "selected_po_id": po_id,
            "datasets": datasets,
            "calendar_context": calendar,
            "source_status": source_status,
            "store_options": [{"store_id": key, "store_name": value} for key, value in store_options.items()],
            "calculation_policy": {
                "demand_uplift": "NOT_ASSUMED",
                "missing_values": "UNAVAILABLE_NOT_ZERO",
                "sku_scope": "EXACT_MATCH_ONLY",
                "store_scope": "EXACT_MATCH_ONLY_WHEN_AVAILABLE",
                "purchase_order_scope": "EXACT_PO_ID_WHEN_SUPPLIED",
                "aggregate_sales_policy": "NOT_USED_FOR_SKU_STORE_DEMAND",
                "writes_to_source": False,
            },
        }
