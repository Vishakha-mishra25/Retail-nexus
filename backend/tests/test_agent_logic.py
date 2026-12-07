"""Tests for the current dataset-driven specialized-agent implementation."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.app.agents.contracts import AgentContext
from backend.app.agents.specialized_agents import (
    InventoryIntelligenceAgent,
    SupplyChainExceptionAgent,
    RevenueMarginRecoveryAgent,
    PricingMarkdownAgent,
    RootCauseAnalysisAgent,
    DecisionOrchestrationAgent,
    VerificationLearningAgent,
)


AGENT_CLASSES = (
    InventoryIntelligenceAgent,
    SupplyChainExceptionAgent,
    RevenueMarginRecoveryAgent,
    PricingMarkdownAgent,
    RootCauseAnalysisAgent,
    DecisionOrchestrationAgent,
    VerificationLearningAgent,
)


def test_all_seven_agents_are_available_and_have_unique_ids():
    agents = [agent_class() for agent_class in AGENT_CLASSES]
    assert len(agents) == 7
    assert len({agent.agent_id for agent in agents}) == 7


def test_delivered_low_risk_po_is_not_a_supply_chain_alert():
    context = AgentContext(decisions=[], metadata={"datasets": {
        "purchase_order_analytics": [{
            "po_id": "PO-DELIVERED",
            "po_risk_level": "LOW",
            "po_status": "DELIVERED",
            "delivery_delay_days": 3,
        }]
    }})
    assert SupplyChainExceptionAgent().analyze(context) == []


def test_open_low_risk_po_is_not_escalated_to_high():
    context = AgentContext(decisions=[], metadata={"datasets": {
        "purchase_order_analytics": [{
            "po_id": "PO-OPEN",
            "po_risk_level": "LOW",
            "po_status": "OPEN",
            "delivery_delay_days": 3,
        }]
    }})
    findings = SupplyChainExceptionAgent().analyze(context)
    assert len(findings) == 1
    assert findings[0].priority == "LOW"


def test_inventory_agent_uses_inventory_risk_dataset():
    context = AgentContext(decisions=[], metadata={"datasets": {
        "inventory_risk": [{
            "product_id": "SKU-1",
            "store_id": "STORE-1",
            "inventory_risk_level": "HIGH",
            "shortage_quantity": 5,
        }]
    }})
    findings = InventoryIntelligenceAgent().analyze(context)
    assert len(findings) == 1
    assert findings[0].agent_id == "INVENTORY_INTELLIGENCE"


def test_root_cause_agent_investigates_upstream_specialist_findings():
    context = AgentContext(decisions=[], metadata={"prior_findings": [{
        "agent_id": "SUPPLY_CHAIN_EXCEPTION",
        "decision_id": "PO-1",
        "priority": "MEDIUM",
        "title": "Purchase order exception",
        "root_cause": "Supplier delivery delay",
        "business_risk": "Potential stockout",
        "evidence": {"source_table": "demo_gold.purchase_order_analytics"},
    }]})
    findings = RootCauseAnalysisAgent().analyze(context)
    assert len(findings) == 1
    assert findings[0].decision_id == "RCA-PO-1"
    assert findings[0].evidence["investigation_status"] == "INITIAL_HYPOTHESIS_NOT_CONFIRMED"


def test_decision_orchestration_ranks_high_priority_first():
    context = AgentContext(decisions=[], metadata={"prior_findings": [
        {"agent_id": "INVENTORY_INTELLIGENCE", "decision_id": "D-LOW", "priority": "LOW"},
        {"agent_id": "SUPPLY_CHAIN_EXCEPTION", "decision_id": "D-HIGH", "priority": "HIGH"},
    ]})
    findings = DecisionOrchestrationAgent().analyze(context)
    assert len(findings) == 1
    assert findings[0].priority == "HIGH"
    assert findings[0].evidence["priority_counts"]["HIGH"] == 1


def test_verification_does_not_claim_workflow_status_is_business_impact():
    context = AgentContext(decisions=[{
        "decision_id": "V-1",
        "decision_status": "APPROVED",
        "evidence": {"workflow_status": "APPROVED"},
    }])
    findings = VerificationLearningAgent().analyze(context)
    assert len(findings) == 1
    assert findings[0].evidence["business_outcome_verified"] is False
    assert "before-and-after" in findings[0].business_risk
