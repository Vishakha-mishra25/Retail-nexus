from backend.app.services.campaign_investigation_service import CampaignInvestigationService
from backend.app.llm.contracts import LLMResponse
import pytest


class FakeRepository:
    def __init__(self, mismatched_inventory=False):
        self.mismatched_inventory = mismatched_inventory

    def get_table_rows_by_column(self, schema, table, column, value, limit):
        if table == "marketing_campaign_plan_sim":
            return [{
                "campaign_id": "C1", "campaign_name": "Winter Campaign",
                "product_id": "PROD1", "sku_id": "SKU1", "store_id": "STORE1",
                "planned_start_date": "2027-02-08", "planned_end_date": "2027-03-03",
                "planned_quantity": 56, "planned_discount_pct": 10,
                "projected_stock_after_campaign": 48,
            }]
        if table == "campaign_risk_analysis":
            return [{
                "campaign_id": "C1", "product_id": "SKU1", "store_id": "STORE1",
                "stock_quantity": 160, "projected_stock_with_campaign": 48,
                "overdue_quantity": 145, "overdue_po_count": 1,
            }]
        if table == "sim_products":
            assert value == "PROD1"
            return [{"product_id": "PROD1", "selling_price": 100, "unit_cost": 60}]
        return []

    def get_simulator_rows(self, schema, table, sku, store, limit):
        assert sku == "SKU1"
        assert store in {"STORE1", None}
        if table == "sim_inventory":
            rows = [
                {"sku_id": "SKU1", "store_id": "STORE1", "snapshot_date": "2026-12-15",
                 "stock_quantity": 577, "avg_daily_units_28d": 25.07, "coverage_days": 23},
                {"sku_id": "SKU1", "store_id": "STORE1", "snapshot_date": "2026-12-17",
                 "stock_quantity": 160, "avg_daily_units_28d": 8.03125, "coverage_days": 20},
            ]
            if self.mismatched_inventory:
                rows.append({"sku_id": "SKU01980", "store_id": "STORE1", "snapshot_date": "2026-12-17",
                             "stock_quantity": 606, "avg_daily_units_28d": 25.07})
            return rows
        if table == "sim_sales_daily":
            return [{"sku_id": "SKU1", "store_id": "STORE1", "units_sold": 10,
                     "total_revenue": 1000, "gross_profit": 400}]
        if table == "sim_purchase_orders":
            return [
                {"sku_id": "SKU1", "store_id": "STORE1", "po_id": "PO1",
                 "outstanding_quantity": 100, "order_status": "DELAYED",
                 "expected_delivery_date": "2027-02-05"},
                {"sku_id": "SKU1", "store_id": "STORE1", "po_id": "PO2",
                 "outstanding_quantity": 45, "order_status": "OPEN",
                 "expected_delivery_date": "2027-02-06"},
                {"sku_id": "SKU1", "store_id": "STORE1", "po_id": "PO3",
                 "outstanding_quantity": 0, "order_status": "RECEIVED"},
            ]
        return []


class TruncatedLLM:
    def __init__(self):
        self.request = None

    def generate(self, request):
        self.request = request
        return LLMResponse(
            content='{"priority":"HIGH","root_cause":"partial',
            provider="amazon_bedrock", model="claude-test",
            usage={"prompt_tokens": 1000, "completion_tokens": 1400, "total_tokens": 2400},
            metadata={"stop_reason": "max_tokens", "is_mock": False},
        )


def test_reconciliation_exposes_gold_projection_mismatch_and_keeps_seven_findings():
    llm = TruncatedLLM()
    result = CampaignInvestigationService(FakeRepository(), llm).investigate("C1")

    assert result["status"] == "completed_with_fallback"
    assert len(result["agent_findings"]) == 7
    assert result["product_id"] == "PROD1"
    assert result["sku_id"] == "SKU1"
    assert result["evidence"]["scope_validation"]["status"] == "PASSED"
    assert result["evidence"]["scope_validation"]["inventory_snapshot_date"] == "2026-12-17"
    calc = result["evidence"]["calculated_scenario"]
    assert calc["starting_stock_units"] == 160
    assert calc["baseline_demand_units"] == pytest.approx(192.75)
    assert calc["planned_campaign_units"] == 56
    assert calc["required_stock_units"] == pytest.approx(248.75)
    assert calc["projected_stock_after_baseline_and_campaign"] == pytest.approx(-88.75)
    assert calc["stock_shortfall_units"] == pytest.approx(88.75)
    assert result["evidence"]["calculation_reconciliation"]["reported_projected_stock_units"] == 48
    assert result["evidence"]["calculation_reconciliation"]["status"] == "MISMATCH"
    assert set(result["evidence"]["calculation_reconciliation"]["mismatch_fields"]) == {"projected_stock", "delayed_po_units"}
    po = result["evidence"]["purchase_order_summary"]
    assert po["rows_returned"] == 3
    assert po["outstanding_po_count"] == 2
    assert po["delayed_po_count"] == 1
    assert po["outstanding_units"] == 145
    assert po["delayed_outstanding_units"] == 100
    assert result["ai_investigation"]["priority"] == "HIGH"
    assert "hold" in result["ai_investigation"]["recommended_action"].lower()
    assert llm.request.max_output_tokens == 2600


def test_scope_validation_rejects_wrong_sku_even_when_store_matches():
    llm = TruncatedLLM()
    with pytest.raises(ValueError, match="scope validation failed"):
        CampaignInvestigationService(FakeRepository(mismatched_inventory=True), llm).investigate("C1")
    assert llm.request is None


def test_latest_inventory_snapshot_is_selected_before_calculation():
    result = CampaignInvestigationService(FakeRepository(), TruncatedLLM()).investigate("C1")
    assert result["evidence"]["inventory"]["stock_quantity"] == 160
    assert result["evidence"]["inventory"]["avg_daily_units_28d"] == pytest.approx(8.03125)


def test_po_counts_and_units_are_reported_separately():
    result = CampaignInvestigationService(FakeRepository(), TruncatedLLM()).investigate("C1")
    po = result["evidence"]["purchase_order_summary"]
    assert po["outstanding_po_count"] == 2
    assert po["outstanding_units"] == 145
    assert po["delayed_po_count"] == 1
    assert po["delayed_outstanding_units"] == 100


class ConfidentButUnsafeLLM:
    def generate(self, request):
        return LLMResponse(
            content='{"priority":"LOW","root_cause":"Campaign looks fine","business_impact":"No issue","what_happens_if_no_action":"None","recommended_action":"Proceed with the campaign","prevention_plan":[],"alternatives":[]}',
            provider="amazon_bedrock", model="claude-test",
            usage={"prompt_tokens": 100, "completion_tokens": 100, "total_tokens": 200},
            metadata={"stop_reason": "end_turn", "is_mock": False},
        )


def test_reconciliation_hold_gate_overrides_model_recommendation():
    result = CampaignInvestigationService(FakeRepository(), ConfidentButUnsafeLLM()).investigate("C1")
    assert result["status"] == "completed"
    assert result["evidence_status"] == "RECONCILIATION_REQUIRED"
    assert result["ai_investigation"]["validation_gate"] == "HOLD_RECONCILIATION_REQUIRED"
    assert "HOLD campaign approval" in result["ai_investigation"]["recommended_action"]
    assert result["ai_investigation"]["priority"] == "HIGH"
    assert result["evidence"]["evidence_classification"]["calculated_estimates"]



def test_scope_validation_accepts_matching_sku_alias_when_surrogate_alias_differs():
    rows = [{
        "sku_id": "SKU01980",
        "sku": "SKU01549",
        "store_id": "STORE003",
        "stock_quantity": 160,
    }]
    validated = CampaignInvestigationService._validate_scope(
        rows, "SKU01549", "STORE003", "bronze.sim_inventory"
    )
    assert validated == rows


def test_scope_validation_still_rejects_rows_with_no_matching_sku_alias():
    rows = [{
        "sku_id": "SKU01980",
        "sku": "SKU00502",
        "store_id": "STORE003",
    }]
    import pytest
    with pytest.raises(ValueError, match="scope validation failed"):
        CampaignInvestigationService._validate_scope(
            rows, "SKU01549", "STORE003", "bronze.sim_inventory"
        )
