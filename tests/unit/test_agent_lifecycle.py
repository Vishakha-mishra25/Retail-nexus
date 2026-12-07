
from datetime import date

import pytest

from backend.app.agents.specialized_agents import DecisionFeedAgent


@pytest.mark.parametrize(
    "evidence, expected_lifecycle, expected_actionable",
    [
        (
            {"start_date": "2026-11-28", "end_date": "2026-12-05"},
            "UPCOMING",
            True,
        ),
        (
            {"start_date": "2026-11-20", "end_date": "2026-12-05"},
            "ACTIVE",
            True,
        ),
        (
            {"start_date": "2026-11-01", "end_date": "2026-11-20"},
            "EXPIRED",
            False,
        ),
        (
            {"expected_delivery_date": "2026-11-29"},
            "UPCOMING",
            True,
        ),
        (
            {"expected_delivery_date": "2026-11-17"},
            "OVERDUE",
            True,
        ),
        (
            {"scenario_type": "UNKNOWN"},
            "NEEDS_REVIEW",
            False,
        ),
    ],
)
def test_lifecycle_classification(
    evidence,
    expected_lifecycle,
    expected_actionable,
):
    result = DecisionFeedAgent.classify_lifecycle(
        evidence,
        as_of_date=date(2026, 11, 27),
    )

    assert result["lifecycle"] == expected_lifecycle
    assert result["is_actionable"] is expected_actionable


def test_inconsistent_promotion_dates_require_review():
    result = DecisionFeedAgent.classify_lifecycle(
        {
            "start_date": "2026-12-10",
            "end_date": "2026-12-01",
        },
        as_of_date=date(2026, 11, 27),
    )

    assert result["lifecycle"] == "NEEDS_REVIEW"
    assert result["is_actionable"] is False


def test_lifecycle_does_not_change_source_priority_or_approval():
    from backend.app.agents.contracts import AgentContext
    from backend.app.agents.specialized_agents import RevenueMarginRecoveryAgent

    context = AgentContext(
        decisions=[
            {
                "decision_id": "TEST-001",
                "agent_domain": "REVENUE_MARGIN",
                "priority": "CRITICAL",
                "title": "Test promotion",
                "evidence": {
                    "start_date": "2025-01-01",
                    "end_date": "2025-01-10",
                },
                "requires_human_approval": True,
            }
        ],
        metadata={"as_of_date": "2026-11-27"},
    )

    findings = RevenueMarginRecoveryAgent().analyze(context)

    assert len(findings) == 1
    assert findings[0].priority == "CRITICAL"
    assert findings[0].requires_human_approval is True
    assert findings[0].evidence["lifecycle_assessment"]["lifecycle"] == "EXPIRED"
