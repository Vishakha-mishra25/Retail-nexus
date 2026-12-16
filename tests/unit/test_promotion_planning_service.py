from datetime import date, timedelta

from backend.app.services.promotion_planning_service import PromotionPlanningService


class FakeRepository:
    def __init__(self, inventory=None, purchase_orders=None, product=None):
        self.inventory = inventory if inventory is not None else [{
            "sku": "SKU-4001",
            "store_id": "STORE001",
            "store_name": "Retail Nexus New York",
            "stock_quantity": 152,
            "inventory_risk_level": "LOW",
            "as_of_date": (date.today() - timedelta(days=3)).isoformat(),
            "shortage_quantity": 0,
            "incoming_quantity": 0,
        }]
        self.purchase_orders = purchase_orders or []
        self.product = product or {
            "sku": "SKU-4001",
            "product_id": "PROD-4001",
            "product_name": "Wireless Headphones",
            "selling_price": 2294.38,
            "unit_cost": 1905.48,
        }

    def get_table_preview(self, schema, table, limit):
        if table == "product_performance":
            return [self.product]
        if table == "inventory_risk":
            return self.inventory
        if table == "purchase_order_analytics":
            return self.purchase_orders
        return []


def payload(**overrides):
    data = {
        "sku": "SKU-4001",
        "store_id": "STORE001",
        "start_date": "2027-01-06",
        "end_date": "2027-01-12",
        "planned_quantity": 100,
        "discount_pct": 10,
        "budget": 0,
    }
    data.update(overrides)
    return data


def test_three_day_old_low_risk_snapshot_is_warning_not_business_risk():
    result = PromotionPlanningService(FakeRepository()).evaluate(payload())

    assert result["decision"] == "SAFE"
    assert result["can_create"] is True
    assert result["risks"] == []
    assert result["warnings"][0]["type"] == "AGING_INVENTORY_SNAPSHOT"


def test_very_old_snapshot_requires_verification_not_at_risk():
    inventory = [{
        "sku": "SKU-4001",
        "store_id": "STORE001",
        "stock_quantity": 152,
        "inventory_risk_level": "LOW",
        "as_of_date": (date.today() - timedelta(days=10)).isoformat(),
        "shortage_quantity": 0,
        "incoming_quantity": 0,
    }]
    result = PromotionPlanningService(FakeRepository(inventory=inventory)).evaluate(payload())

    assert result["decision"] == "NEEDS_VERIFICATION"
    assert result["can_create"] is False
    assert result["risks"] == []


def test_real_stock_shortfall_remains_at_risk():
    inventory = [{
        "sku": "SKU-4001",
        "store_id": "STORE001",
        "stock_quantity": 50,
        "inventory_risk_level": "LOW",
        "as_of_date": date.today().isoformat(),
        "shortage_quantity": 0,
        "incoming_quantity": 0,
    }]
    result = PromotionPlanningService(FakeRepository(inventory=inventory)).evaluate(payload())

    assert result["decision"] == "AT_RISK"
    assert result["can_create"] is False
    assert any(risk["type"] == "STOCK_SHORTFALL" for risk in result["risks"])


def test_us_demo_store_label_is_used_without_changing_store_id():
    result = PromotionPlanningService(FakeRepository()).evaluate(payload())
    assert result["store_id"] == "STORE001"
    assert result["store_name"] == "Retail Nexus New York"
