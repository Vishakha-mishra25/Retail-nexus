from backend.app.agents.contracts import AgentContext
from backend.app.agents.specialized_agents import SupplyChainExceptionAgent, DecisionFeedAgent


def _context(rows):
    return AgentContext(decisions=[], metadata={"datasets": {"purchase_order_analytics": rows}})


def test_delivered_low_risk_order_is_not_actionable():
    context = _context([{
        "po_id": "PO-DELIVERED",
        "po_risk_level": "LOW",
        "delivery_delay_days": 3,
        "po_status": "DELIVERED",
    }])
    assert SupplyChainExceptionAgent().analyze(context) == []


def test_open_low_risk_order_is_not_escalated_to_high():
    context = _context([{
        "po_id": "PO-OPEN",
        "po_risk_level": "LOW",
        "delivery_delay_days": 3,
        "po_status": "OPEN",
    }])
    findings = SupplyChainExceptionAgent().analyze(context)
    assert len(findings) == 1
    assert findings[0].priority == "LOW"


def test_high_risk_open_order_remains_flagged():
    context = _context([{
        "po_id": "PO-HIGH",
        "po_risk_level": "HIGH",
        "delivery_delay_days": 3,
        "po_status": "OPEN",
    }])
    findings = SupplyChainExceptionAgent().analyze(context)
    assert len(findings) == 1
    assert findings[0].priority == "HIGH"


def test_existing_approval_lifecycle_helper_is_preserved():
    result = DecisionFeedAgent.classify_lifecycle(
        {"start_date": "2099-01-01", "end_date": "2099-01-31"}
    )
    assert result["lifecycle"] == "UPCOMING"
    assert result["is_actionable"] is True
