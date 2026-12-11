
from backend.app.recommendations.recommendation_service import (
    RecommendationService,
)


class FakeRepository:
    def get_table_preview(self, schema, table, limit):
        data = {
            "inventory_risk": [
                {
                    "product_id": "SKU001",
                    "store_id": "STORE001",
                    "stock_quantity": 1200,
                    "promotional_demand": 2000,
                    "incoming_quantity": 1500,
                    "shortage_quantity": 800,
                    "inventory_risk_level": "HIGH",
                    "promotion_risk": "HIGH",
                    "delivery_after_promotion_start": True,
                    "inventory_risk_reason": (
                        "PROMOTION_STARTS_BEFORE_REPLENISHMENT"
                    ),
                    "next_promotion_date": "2026-11-04",
                    "next_delivery_date": "2026-11-08",
                }
            ],
            "purchase_order_analytics": [
                {
                    "po_id": "PO001",
                    "product_id": "SKU001",
                    "store_id": "STORE001",
                    "order_quantity": 1500,
                    "stock_quantity": 1200,
                    "promotion_stock_gap": 800,
                    "expected_delivery_date": "2026-11-08",
                    "delivery_delay_days": 4,
                    "days_delivery_delay": 4,
                    "po_risk_level": "HIGH",
                    "supply_chain_risk": "HIGH",
                }
            ],
            "promotion_performance": [
                {
                    "promotion_id": "PROMO001",
                    "promotion_name": "Festive Electronics Sale",
                    "product_id": "SKU001",
                    "store_id": "STORE001",
                    "expected_demand": 2000,
                    "stock_quantity": 1200,
                    "demand_gap": 800,
                    "start_date": "2026-11-04",
                    "inventory_risk_level": "HIGH",
                    "promotion_risk": "HIGH",
                }
            ],
        }
        return data[table]


def test_recommendations_are_generated_from_gold_data():
    service = RecommendationService(repository=FakeRepository())

    result = service.get_recommendations()

    assert result["recommendation_count"] == 3
    assert result["critical_count"] == 1
    assert result["high_count"] == 1


def test_inventory_recommendation_contains_evidence():
    service = RecommendationService(repository=FakeRepository())

    result = service.get_recommendations()

    inventory = next(
        item for item in result["recommendations"]
        if item["category"] == "INVENTORY"
    )

    assert inventory["product_id"] == "SKU001"
    assert inventory["shortage_quantity"] == 800
    assert inventory["requires_human_approval"] is True
    assert len(inventory["evidence"]) >= 4


def test_recommendations_are_prioritized():
    service = RecommendationService(repository=FakeRepository())

    result = service.get_recommendations()
    priorities = [
        item["priority"] for item in result["recommendations"]
    ]

    assert priorities == ["CRITICAL", "HIGH", "MEDIUM"]


def test_no_risk_records_produce_no_recommendations():
    class EmptyRepository:
        def get_table_preview(self, schema, table, limit):
            return []

    service = RecommendationService(repository=EmptyRepository())

    result = service.get_recommendations()

    assert result["recommendation_count"] == 0
    assert result["recommendations"] == []
