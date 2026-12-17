from backend.app.services.campaign_investigation_service import CampaignInvestigationService
from backend.app.llm.contracts import LLMResponse


class FakeRepository:
    def get_table_rows_by_column(self, schema, table, column, value, limit):
        if table == "marketing_campaign_plan_sim":
            return [{
                "campaign_id": "C1", "campaign_name": "Demo Campaign",
                "product_id": "PROD1", "sku_id": "SKU1", "store_id": "STORE1",
                "planned_start_date": "2026-12-18", "planned_end_date": "2026-12-24",
                "planned_quantity": 50, "planned_discount_pct": 10,
            }]
        if table == "sim_products":
            return [{"product_id": "PROD1", "selling_price": 100, "unit_cost": 60}]
        return []

    def get_simulator_rows(self, schema, table, sku, store, limit):
        if table == "sim_inventory":
            return [{"product_id": sku, "store_id": store, "snapshot_date": "2026-12-17",
                     "stock_quantity": 40, "avg_daily_units_28d": 5, "coverage_days": 8}]
        if table == "sim_sales_daily":
            return [{"product_id": sku, "store_id": store, "units_sold": 10,
                     "total_revenue": 1000, "gross_profit": 400}]
        if table == "sim_purchase_orders":
            return [{"product_id": sku, "store_id": store, "outstanding_quantity": 20,
                     "order_status": "DELAYED"}]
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


def test_truncated_claude_response_preserves_findings_and_returns_safe_fallback():
    llm = TruncatedLLM()
    result = CampaignInvestigationService(FakeRepository(), llm).investigate("C1")

    assert result["status"] == "completed_with_fallback"
    assert result["sku_id"] == "SKU1"
    assert result["product_id"] == "PROD1"
    assert len(result["agent_findings"]) == 7
    assert result["ai_investigation"]["recommended_action"]
    assert result["ai_investigation"]["recommendation_source"] == "RULE_BASED_EVIDENCE_FALLBACK"
    assert result["execution"]["synthesis_status"] == "FALLBACK_USED"
    assert llm.request.max_output_tokens == 2600



def test_campaign_investigation_rejects_cross_sku_or_store_evidence():
    class MismatchedRepository(FakeRepository):
        def get_simulator_rows(self, schema, table, sku, store, limit):
            rows = super().get_simulator_rows(schema, table, sku, store, limit)
            if table == "sim_inventory":
                return rows + [{
                    "product_id": "SKU00346", "store_id": store,
                    "snapshot_date": "2026-12-17", "stock_quantity": 577,
                }]
            return rows

    llm = TruncatedLLM()
    try:
        CampaignInvestigationService(MismatchedRepository(), llm).investigate("C1")
        assert False, "Mismatched inventory evidence must block the investigation."
    except ValueError as exc:
        assert "scope validation failed" in str(exc)
    assert llm.request is None



def test_latest_inventory_snapshot_is_used_not_first_returned_row():
    class MultipleSnapshotsRepository(FakeRepository):
        def get_simulator_rows(self, schema, table, sku, store, limit):
            if table == "sim_inventory":
                return [
                    {"sku_id": sku, "store_id": store, "snapshot_date": "2026-12-15",
                     "stock_quantity": 577, "avg_daily_units_28d": 25.07, "coverage_days": 23},
                    {"sku_id": sku, "store_id": store, "snapshot_date": "2026-12-17",
                     "stock_quantity": 160, "avg_daily_units_28d": 8, "coverage_days": 20},
                ]
            return super().get_simulator_rows(schema, table, sku, store, limit)

    result = CampaignInvestigationService(
        MultipleSnapshotsRepository(), TruncatedLLM()
    ).investigate("C1")

    assert result["evidence"]["inventory"]["stock_quantity"] == 160
    assert result["evidence"]["inventory"]["avg_daily_units_28d"] == 8
    assert result["evidence"]["scope_validation"]["inventory_snapshot_date"] == "2026-12-17"



def test_conflicting_latest_inventory_snapshot_blocks_claude_synthesis():
    class ConflictingSnapshotRepository(FakeRepository):
        def get_simulator_rows(self, schema, table, sku, store, limit):
            if table == "sim_inventory":
                return [
                    {"sku_id": sku, "store_id": store, "snapshot_date": "2026-12-17",
                     "stock_quantity": 160, "avg_daily_units_28d": 8},
                    {"sku_id": sku, "store_id": store, "snapshot_date": "2026-12-17",
                     "stock_quantity": 577, "avg_daily_units_28d": 25.07},
                ]
            return super().get_simulator_rows(schema, table, sku, store, limit)

    llm = TruncatedLLM()
    try:
        CampaignInvestigationService(ConflictingSnapshotRepository(), llm).investigate("C1")
        assert False, "Conflicting latest snapshots must block synthesis."
    except ValueError as exc:
        assert "Conflicting inventory values" in str(exc)
    assert llm.request is None
