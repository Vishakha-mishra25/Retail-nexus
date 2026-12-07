
from typing import Any

from backend.app.data_access.catalog_repository import CatalogRepository


class DashboardService:
    """Reads Retail Nexus analytics from the enriched demo_gold schema."""

    def __init__(self, repository: CatalogRepository | None = None):
        self.repository = repository or CatalogRepository()

    def get_overview(self) -> dict[str, Any]:
        schema = "demo_gold"

        summary_rows = self.repository.get_table_preview(
            schema, "business_kpi_summary", 1
        )
        sales = self.repository.get_table_preview(
            schema, "sales_performance", 100
        )
        inventory = self.repository.get_table_preview(
            schema, "inventory_risk", 2500
        )
        purchase_orders = self.repository.get_table_preview(
            schema, "purchase_order_analytics", 1000
        )
        products = self.repository.get_table_preview(
            schema, "product_performance", 100
        )
        promotions = self.repository.get_table_preview(
            schema, "promotion_performance", 100
        )
        # Planned campaigns are a separate source from historical promotion outcomes.
        try:
            campaign_plans = self.repository.get_table_preview(
                schema, "marketing_campaign_plan", 100
            )
        except Exception:
            # Keep the rest of the dashboard available if this optional table
            # has not been created in a workspace yet.
            campaign_plans = []
        stores = self.repository.get_table_preview(
            schema, "store_performance", 100
        )
        # The risk centre must use the same SKU/store simulation dataset as
        # Campaign Calendar and Recommendation Simulator. The legacy Gold
        # aggregates use a different ID namespace (SKU-xxxx vs SKUxxxxx).
        try:
            sim_inventory = self.repository.get_table_preview("bronze", "sim_inventory", 15000)
        except Exception:
            sim_inventory = []
        try:
            sim_purchase_orders = self.repository.get_table_preview("bronze", "sim_purchase_orders", 5000)
        except Exception:
            sim_purchase_orders = []
        # Campaign-level risks and recommendations are separate from SKU/store
        # inventory risks. Read them explicitly so the Risk Centre can show the
        # HIGH campaign records instead of silently filtering them out.
        try:
            campaign_plan_sim = self.repository.get_table_preview(schema, "marketing_campaign_plan_sim", 500)
        except Exception:
            campaign_plan_sim = []
        try:
            campaign_risk_analysis = self.repository.get_table_preview(schema, "campaign_risk_analysis", 500)
        except Exception:
            campaign_risk_analysis = []
        try:
            campaign_recommendations = self.repository.get_table_preview(schema, "campaign_recommendations", 500)
        except Exception:
            campaign_recommendations = []

        summary = summary_rows[0] if summary_rows else {}

        return {
            "data_environment": "DATABRICKS_DEMO_GOLD",
            "summary": summary,
            "sales_performance": sales,
            "inventory_risks": inventory,
            "purchase_order_analytics": purchase_orders,
            "product_performance": products,
            "promotion_performance": promotions,
            "marketing_campaign_plan": campaign_plans,
            "store_performance": stores,
            "sim_inventory": sim_inventory,
            "sim_purchase_orders": sim_purchase_orders,
            "marketing_campaign_plan_sim": campaign_plan_sim,
            "campaign_risk_analysis": campaign_risk_analysis,
            "campaign_recommendations": campaign_recommendations,
            "supply_chain_risks": purchase_orders,
            "promotion_impact": promotions,
            "record_counts": {
                "sales": len(sales),
                "inventory": len(inventory),
                "purchase_orders": len(purchase_orders),
                "products": len(products),
                "promotions": len(promotions),
                "campaign_plans": len(campaign_plans),
                "stores": len(stores),
                "sim_inventory": len(sim_inventory),
                "sim_purchase_orders": len(sim_purchase_orders),
                "campaign_plan_sim": len(campaign_plan_sim),
                "campaign_risk_analysis": len(campaign_risk_analysis),
                "campaign_recommendations": len(campaign_recommendations),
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
