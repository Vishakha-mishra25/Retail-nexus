from backend.app.agents.specialized_agents import InventoryIntelligenceAgent
from backend.app.agents.contracts import AgentContext

def test_inventory_agent_prefers_verified_store_surplus_transfer():
    target = {"product_id":"P1", "store_id":"STORE005", "inventory_risk_level":"HIGH", "shortage_quantity":8, "stock_quantity":2}
    donor = {"product_id":"P1", "store_id":"STORE009", "stock_quantity":30, "store_demand_units":20, "distance_km":4.2}
    context = AgentContext(decisions=[], metadata={"datasets":{"inventory_risk":[target, donor]}})
    findings = InventoryIntelligenceAgent().analyze(context)
    assert findings
    assert "Transfer up to 10" in findings[0].recommended_action
    assert "STORE009" in findings[0].recommended_action
    assert "4.2 km" in findings[0].recommended_action

def test_inventory_agent_does_not_assume_donor_surplus_without_demand():
    target = {"product_id":"P1", "store_id":"STORE005", "inventory_risk_level":"HIGH", "shortage_quantity":8, "stock_quantity":2}
    donor = {"product_id":"P1", "store_id":"STORE009", "stock_quantity":30}
    context = AgentContext(decisions=[], metadata={"datasets":{"inventory_risk":[target, donor]}})
    findings = InventoryIntelligenceAgent().analyze(context)
    assert findings
    assert "Transfer up to" not in findings[0].recommended_action
