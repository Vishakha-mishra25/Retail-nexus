
from backend.app.agents.agent_service import AgentService
from backend.app.agents.specialized_agents import DecisionFeedAgent


class FakeRepository:
    rows = {
        "business_kpi_summary": [],
        "sales_performance": [{"gross_margin_percent": 10, "total_revenue": 1000}],
        "inventory_risk": [{"product_id": "P1", "store_id": "S1",
                            "inventory_risk_level": "CRITICAL", "shortage_quantity": 5}],
        "promotion_performance": [{"promotion_id": "PR1", "discount_percent": 25,
                                   "gross_margin_percent": 10}],
        "purchase_order_analytics": [{"po_id": "PO1", "po_risk_level": "HIGH",
                                      "delivery_delay_days": 3}],
        "store_performance": [],
        "product_performance": [{"product_id": "P2", "gross_margin_percent": 12,
                                 "discount_percent": 25}],
    }

    def get_table_preview(self, schema, table, limit):
        return self.rows[table][:limit]


class FakeDecisionService:
    def list_decisions(self, filters, limit, offset):
        return {
            "items": [{"decision_id": "D1", "decision_status": "APPROVED"}],
            "limit": limit,
            "offset": offset,
        }


def test_all_seven_agents_are_registered_and_execute():
    service = AgentService(
        decision_service=FakeDecisionService(),
        repository=FakeRepository(),
    )
    result = service.analyze(limit=100)

    assert len(result["agents"]) == 7
    assert result["total_findings"] > 0
    assert {agent["agent_id"] for agent in result["agents"]} == {
        "INVENTORY_INTELLIGENCE",
        "SUPPLY_CHAIN_EXCEPTION",
        "REVENUE_MARGIN_RECOVERY",
        "PRICING_MARKDOWN",
        "ROOT_CAUSE_ANALYSIS",
        "DECISION_ORCHESTRATION",
        "VERIFICATION_LEARNING",
    }


def test_dataset_errors_are_reported_without_fabricated_findings():
    class PartialRepository(FakeRepository):
        def get_table_preview(self, schema, table, limit):
            if table == "inventory_risk":
                raise RuntimeError("table unavailable")
            return super().get_table_preview(schema, table, limit)

    service = AgentService(
        decision_service=FakeDecisionService(),
        repository=PartialRepository(),
    )
    result = service.analyze(limit=100)
    assert result["dataset_status"]["inventory_risk"]["status"] == "UNAVAILABLE"
    inventory = next(x for x in result["agents"] if x["agent_id"] == "INVENTORY_INTELLIGENCE")
    assert inventory["findings_count"] == 0


def test_approval_lifecycle_compatibility_is_preserved():
    result = DecisionFeedAgent.classify_lifecycle(
        {"start_date": "2099-01-01", "end_date": "2099-01-31"}
    )
    assert result["lifecycle"] == "UPCOMING"
    assert result["is_actionable"] is True
