from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from time import monotonic
from typing import Any

from backend.app.data_access.catalog_repository import CatalogRepository


class DashboardService:
    """Reads and briefly caches Retail Nexus analytics from Databricks."""

    _cache_lock = Lock()
    _cached_payload: dict[str, Any] | None = None
    _cached_at = 0.0
    _cache_ttl_seconds = 60

    def __init__(self, repository: CatalogRepository | None = None):
        self.repository = repository or CatalogRepository()

    def get_overview(self, force_refresh: bool = False) -> dict[str, Any]:
        # Avoid repeating the same expensive warehouse reads on every page refresh.
        with self._cache_lock:
            if (
                not force_refresh
                and self.__class__._cached_payload is not None
                and monotonic() - self.__class__._cached_at < self._cache_ttl_seconds
            ):
                return self.__class__._cached_payload

            schema = "demo_gold"

            # Databricks calls are I/O-bound. Run a bounded number concurrently
            # rather than opening 14 connections one after another.
            jobs = {
                "summary": (schema, "business_kpi_summary", 1, True),
                "sales": (schema, "sales_performance", 20000, True),
                "inventory": (schema, "inventory_risk", 2500, True),
                "purchase_orders": (schema, "purchase_order_analytics", 1000, True),
                "products": (schema, "product_performance", 100, True),
                "promotions": (schema, "promotion_performance", 100, True),
                "campaign_plans": (schema, "marketing_campaign_plan", 100, False),
                "stores": (schema, "store_performance", 100, True),
                "sim_inventory": ("bronze", "sim_inventory", 15000, False),
                "sim_purchase_orders": ("bronze", "sim_purchase_orders", 5000, False),
                "campaign_plan_sim": (schema, "marketing_campaign_plan_sim", 500, False),
                "campaign_risk_analysis": (schema, "campaign_risk_analysis", 500, False),
                "campaign_recommendations": (schema, "campaign_recommendations", 500, False),
            }

            def read_table(spec):
                table_schema, table_name, limit, required = spec
                try:
                    return self.repository.get_table_preview(table_schema, table_name, limit)
                except Exception:
                    if required:
                        raise
                    return []

            with ThreadPoolExecutor(max_workers=6, thread_name_prefix="databricks-read") as pool:
                futures = {
                    name: pool.submit(read_table, spec)
                    for name, spec in jobs.items()
                }
                rows = {name: future.result() for name, future in futures.items()}

            summary_rows = rows["summary"]
            summary = summary_rows[0] if summary_rows else {}
            inventory_dates = [
                str(row.get("as_of_date") or row.get("snapshot_date") or "")[:10]
                for row in [*rows["inventory"], *rows["sim_inventory"]]
                if row.get("as_of_date") or row.get("snapshot_date")
            ]
            inventory_snapshot_as_of = max(inventory_dates) if inventory_dates else None

            payload = {
                "data_environment": "DATABRICKS_DEMO_GOLD",
                "inventory_snapshot_as_of": inventory_snapshot_as_of,
                "summary": summary,
                "sales_performance": rows["sales"],
                "inventory_risks": rows["inventory"],
                "purchase_order_analytics": rows["purchase_orders"],
                "product_performance": rows["products"],
                "promotion_performance": rows["promotions"],
                "marketing_campaign_plan": rows["campaign_plans"],
                "store_performance": rows["stores"],
                "sim_inventory": rows["sim_inventory"],
                "sim_purchase_orders": rows["sim_purchase_orders"],
                "marketing_campaign_plan_sim": rows["campaign_plan_sim"],
                "campaign_risk_analysis": rows["campaign_risk_analysis"],
                "campaign_recommendations": rows["campaign_recommendations"],
                "supply_chain_risks": rows["purchase_orders"],
                "promotion_impact": rows["promotions"],
                "record_counts": {
                    "sales": len(rows["sales"]),
                    "inventory": len(rows["inventory"]),
                    "purchase_orders": len(rows["purchase_orders"]),
                    "products": len(rows["products"]),
                    "promotions": len(rows["promotions"]),
                    "campaign_plans": len(rows["campaign_plans"]),
                    "stores": len(rows["stores"]),
                    "sim_inventory": len(rows["sim_inventory"]),
                    "sim_purchase_orders": len(rows["sim_purchase_orders"]),
                    "campaign_plan_sim": len(rows["campaign_plan_sim"]),
                    "campaign_risk_analysis": len(rows["campaign_risk_analysis"]),
                    "campaign_recommendations": len(rows["campaign_recommendations"]),
                },
                "available_gold_tables": [
                    "business_kpi_summary",
                    "sales_performance",
                    "inventory_risk",
                    "promotion_performance",
                    "marketing_campaign_plan",
                    "purchase_order_analytics",
                    "product_performance",
                    "store_performance",
                ],
            }
            self.__class__._cached_payload = payload
            self.__class__._cached_at = monotonic()
            return payload
