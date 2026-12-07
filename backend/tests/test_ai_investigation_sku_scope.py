from backend.app.agents.agent_service import AgentService


class FakeRepository:
    def get_table_rows_by_sku(self, schema, table, sku, limit=100):
        rows = self.get_table_preview(schema, table, 100)
        return [
            row for row in rows
            if any(str(row.get(key, "")).strip().casefold() == sku.strip().casefold()
                   for key in ("sku", "product_sku", "product_id", "item_sku"))
        ][:limit]

    def get_table_preview(self, schema, table, limit):
        if table == "inventory_risk":
            return [
                {"sku": "SKU-4069", "inventory_risk_level": "HIGH", "shortage_quantity": 4},
                {"sku": "SKU-9999", "inventory_risk_level": "CRITICAL", "shortage_quantity": 8},
            ]
        if table == "purchase_order_analytics":
            return [
                {"sku": "SKU-4069", "po_id": "PO-8001", "po_risk_level": "HIGH", "po_status": "IN_TRANSIT", "delivery_delay_days": 35},
                {"sku": "SKU-9999", "po_id": "PO-9000", "po_risk_level": "CRITICAL", "po_status": "DELAYED", "delivery_delay_days": 50},
            ]
        return []


class FakeDecisionService:
    def __init__(self, repository):
        pass

    def list_decisions(self, filters, limit, offset):
        return {"items": [], "limit": limit, "offset": offset}


def test_agent_analysis_scopes_findings_to_selected_sku():
    service = AgentService(
        decision_service=FakeDecisionService(None),
        repository=FakeRepository(),
    )

    result = service.analyze(sku="SKU-4069", limit=100)

    assert result["selected_sku"] == "SKU-4069"
    assert result["agents"][0]["findings_count"] == 1
    assert result["agents"][1]["findings_count"] == 1
    assert result["dataset_status"]["purchase_order_analytics"]["rows_returned"] == 1
    assert result["dataset_status"]["purchase_order_analytics"]["sku"] == "SKU-4069"
    assert result["dataset_status"]["purchase_order_analytics"]["scope"] == "SKU_FILTERED_QUERY_LIMIT_100"
    for agent in result["agents"][:4]:
        for finding in agent["findings"]:
            source_row = finding["evidence"].get("source_record", {})
            assert source_row.get("sku") == "SKU-4069"
