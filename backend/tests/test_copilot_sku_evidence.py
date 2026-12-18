from types import SimpleNamespace

from backend.app.copilot.copilot_service import CopilotService


class FakeRepository:
    def __init__(self):
        self.calls = []

    def get_simulator_rows(self, schema, table, sku, store_id=None, limit=1000):
        self.calls.append((schema, table, sku, store_id, limit))
        fixtures = {
            ("bronze", "sim_inventory"): [
                {"product_id": "SKU01549", "store_id": "STORE003", "stock_quantity": 70},
                {"product_id": "SKU01549", "store_id": "STORE019", "stock_quantity": 255},
                {"product_id": "SKU09999", "store_id": "STORE003", "stock_quantity": 999},
            ],
            ("bronze", "sim_purchase_orders"): [
                {"product_id": "SKU01549", "store_id": "STORE003", "po_id": "PO-TEST", "outstanding_quantity": 145, "order_status": "DELAYED"},
                {"product_id": "SKU01549", "store_id": "STORE019", "po_id": "PO-OTHER"},
            ],
            ("bronze", "sim_products"): [
                {"product_id": "SKU01549", "product_name": "Grocery Product 01549"},
            ],
            ("bronze", "sim_sales_daily"): [
                {"product_id": "SKU01549", "store_id": "STORE003", "units_sold": 8},
            ],
            ("demo_gold", "marketing_campaign_plan_sim"): [
                {"product_id": "SKU01549", "store_id": "STORE003", "campaign_id": "SIM-CAMP-0032"},
            ],
        }
        return fixtures.get((schema, table), [])


def test_extracts_sku_and_store_from_question():
    assert CopilotService._extract_sku_and_store(
        "Investigate SKU01549 at STORE003: purchase order exception", {}
    ) == ("SKU01549", "STORE003")


def test_retrieves_exact_sku_from_simulator_tables_and_scopes_store_data():
    repository = FakeRepository()
    service = CopilotService.__new__(CopilotService)
    service.decision_service = SimpleNamespace(repository=repository)

    result, errors = service._retrieve_sku_evidence(
        "Investigate SKU01549 at STORE003",
        {},
    )

    assert errors == {}
    assert result["sku"] == "SKU01549"
    assert result["record_counts"]["inventory"] == 2
    assert result["record_counts"]["purchase_orders"] == 1
    assert result["records"]["purchase_orders"][0]["outstanding_quantity"] == 145
    assert result["record_counts"]["campaigns"] == 1
    assert all(row["product_id"] == "SKU01549" for rows in result["records"].values() for row in rows)


def test_selected_finding_context_can_supply_sku():
    assert CopilotService._extract_sku_and_store(
        "Investigate this selected finding",
        {"evidence": {"product_id": "SKU01549", "store_id": "STORE003"}},
    ) == ("SKU01549", "STORE003")
