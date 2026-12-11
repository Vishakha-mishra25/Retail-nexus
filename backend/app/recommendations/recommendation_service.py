from typing import Any
from backend.app.data_access.catalog_repository import CatalogRepository


class RecommendationService:
    """Deterministic, evidence-backed recommendations from confirmed Gold columns."""

    def __init__(self, repository: CatalogRepository | None = None):
        self.repository = repository or CatalogRepository()

    @staticmethod
    def _n(row: dict[str, Any], key: str) -> float:
        try:
            return float(row.get(key) or 0)
        except (TypeError, ValueError):
            return 0.0

    @staticmethod
    def _s(row: dict[str, Any], key: str, default: str = "") -> str:
        value = row.get(key)
        return str(value) if value is not None else default

    def get_recommendations(self) -> dict[str, Any]:
        inventory = self.repository.get_table_preview("demo_gold", "inventory_risk", 100)
        purchase_orders = self.repository.get_table_preview("demo_gold", "purchase_order_analytics", 100)
        promotions = self.repository.get_table_preview("demo_gold", "promotion_performance", 100)
        items: list[dict[str, Any]] = []

        for row in inventory:
            shortage = self._n(row, "shortage_quantity")
            risk = self._s(row, "inventory_risk_level", self._s(row, "promotion_risk")).upper()
            if shortage <= 0 and risk not in {"HIGH", "CRITICAL"}:
                continue
            product = self._s(row, "product_name", self._s(row, "sku", "Unknown product"))
            priority = "CRITICAL" if risk == "CRITICAL" or shortage > 0 else "HIGH"
            items.append({
                "recommendation_id": f"INV-{self._s(row, 'product_id')}-{self._s(row, 'store_id')}",
                "category": "INVENTORY", "priority": priority,
                "title": f"Review stock position for {product}",
                "product_id": self._s(row, "product_id"), "store_id": self._s(row, "store_id"),
                "shortage_quantity": shortage,
                "root_cause": f"Inventory risk level: {risk or 'UNSPECIFIED'}; shortage quantity: {shortage:,.0f}.",
                "business_risk": "Potential lost sales if available stock cannot meet store demand.",
                "recommended_action": "Review replenishment and confirm incoming purchase orders before changing campaign commitments.",
                "evidence": [f"Stock: {self._n(row, 'stock_quantity'):,.0f}", f"Incoming: {self._n(row, 'incoming_quantity'):,.0f}", f"Shortage: {shortage:,.0f}", f"Coverage: {self._n(row, 'stock_coverage_percent'):.1f}%"],
                "requires_human_approval": True, "source_table": "demo_gold.inventory_risk",
            })

        for row in purchase_orders:
            risk = self._s(row, "po_risk_level", self._s(row, "delivery_risk")).upper()
            delay = self._n(row, "delivery_delay_days")
            if risk not in {"HIGH", "CRITICAL"} and delay <= 0:
                continue
            po_id = self._s(row, "po_id", "UNKNOWN")
            items.append({
                "recommendation_id": f"PO-{po_id}", "category": "SUPPLY_CHAIN",
                "priority": "CRITICAL" if risk == "CRITICAL" else "HIGH",
                "title": f"Investigate purchase order {po_id}",
                "product_id": self._s(row, "product_id"), "store_id": self._s(row, "store_id"),
                "root_cause": f"Purchase order risk: {risk or 'DELAY'}; delivery delay: {delay:,.0f} days.",
                "business_risk": "Late replenishment may increase stockout exposure.",
                "recommended_action": "Confirm supplier commitment and revised delivery date; assess alternate replenishment.",
                "evidence": [f"Supplier: {self._s(row, 'supplier_name', self._s(row, 'supplier_id'))}", f"PO status: {self._s(row, 'po_status')}", f"Delay: {delay:,.0f} days", f"Expected delivery: {self._s(row, 'expected_delivery_date', 'Not available')}", f"Order value: {self._n(row, 'order_value'):,.2f}"],
                "requires_human_approval": True, "source_table": "demo_gold.purchase_order_analytics",
            })

        for row in promotions:
            high_risk = self._n(row, "high_risk_product_count")
            achievement = self._n(row, "demand_achievement_percent")
            gap = self._n(row, "demand_gap")
            if high_risk <= 0 and gap <= 0:
                continue
            promo_id = self._s(row, "promotion_id", "UNKNOWN")
            items.append({
                "recommendation_id": f"PROMO-{promo_id}", "category": "PROMOTION",
                "priority": "HIGH" if high_risk > 0 else "MEDIUM",
                "title": f"Review promotion {self._s(row, 'promotion_name', promo_id)}",
                "product_id": None, "store_id": None,
                "root_cause": f"{high_risk:,.0f} high-risk products; demand gap {gap:,.0f} units.",
                "business_risk": "Campaign performance or fulfilment may be below plan.",
                "recommended_action": "Review campaign scope, discount depth and stock readiness before extending the promotion.",
                "evidence": [f"Expected demand: {self._n(row, 'expected_demand'):,.0f}", f"Actual units sold: {self._n(row, 'actual_units_sold'):,.0f}", f"Demand achievement: {achievement:.1f}%", f"Average stock coverage: {self._n(row, 'avg_stock_coverage_percent'):.1f}%"],
                "requires_human_approval": True, "source_table": "demo_gold.promotion_performance",
            })

        order = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}
        items.sort(key=lambda x: order.get(x["priority"], 4))
        return {
            "data_environment": "DATABRICKS_DEMO_GOLD", "recommendation_count": len(items),
            "critical_count": sum(x["priority"] == "CRITICAL" for x in items),
            "high_count": sum(x["priority"] == "HIGH" for x in items),
            "human_approval_required": True, "recommendations": items,
        }
