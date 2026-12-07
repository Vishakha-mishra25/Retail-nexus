
from datetime import date, timedelta

import pytest

from backend.app.approvals.approval_repository import ApprovalRepository
from backend.app.approvals.approval_service import ApprovalService


class FakeDecisionService:
    def __init__(self, decisions=None):
        self.decisions = decisions or {}

    def get_decision(self, decision_id):
        return self.decisions.get(decision_id)


@pytest.fixture
def setup_service(tmp_path):
    future_date = (date.today() + timedelta(days=10)).isoformat()

    decisions = {
        "DECISION-001": {
            "decision_id": "DECISION-001",
            "title": "Upcoming supplier delivery",
            "requires_human_approval": True,
            "evidence": {
                "expected_delivery_date": future_date,
            },
        },
        "DECISION-002": {
            "decision_id": "DECISION-002",
            "title": "Decision without approval requirement",
            "requires_human_approval": False,
            "evidence": {
                "expected_delivery_date": future_date,
            },
        },
        "DECISION-003": {
            "decision_id": "DECISION-003",
            "title": "Expired promotion",
            "requires_human_approval": True,
            "evidence": {
                "start_date": (
                    date.today() - timedelta(days=10)
                ).isoformat(),
                "end_date": (
                    date.today() - timedelta(days=1)
                ).isoformat(),
            },
        },
    }

    decision_service = FakeDecisionService(decisions)

    repository = ApprovalRepository(
        database_path=str(tmp_path / "service_test.db")
    )

    service = ApprovalService(
        decision_service=decision_service,
        repository=repository,
    )

    return service, repository, decision_service


def test_request_approval_for_actionable_decision(setup_service):
    service, repository, _ = setup_service

    result = service.request_approval("DECISION-001")

    assert result["approval"]["status"] == "PENDING"
    assert result["decision"]["decision_id"] == "DECISION-001"
    assert result["lifecycle"]["is_actionable"] is True

    assert len(repository.get_audit_history("DECISION-001")) == 1


def test_cannot_request_approval_for_missing_decision(setup_service):
    service, _, _ = setup_service

    with pytest.raises(ValueError, match="Decision not found"):
        service.request_approval("UNKNOWN-001")


def test_cannot_request_approval_when_not_required(setup_service):
    service, _, _ = setup_service

    with pytest.raises(ValueError, match="does not require human approval"):
        service.request_approval("DECISION-002")


def test_cannot_request_approval_for_expired_decision(setup_service):
    service, repository, _ = setup_service

    with pytest.raises(ValueError, match="not actionable"):
        service.request_approval("DECISION-003")

    assert repository.get_approval("DECISION-003") is None


def test_manager_can_approve_actionable_decision(setup_service):
    service, repository, _ = setup_service

    service.request_approval("DECISION-001")

    result = service.review(
        decision_id="DECISION-001",
        reviewer_id="manager-01",
        status="APPROVED",
        comment="Reviewed and approved.",
    )

    assert result["approval"]["status"] == "APPROVED"
    assert result["lifecycle"]["is_actionable"] is True
    assert len(repository.get_audit_history("DECISION-001")) == 2


def test_manager_can_reject_request(setup_service):
    service, _, _ = setup_service

    service.request_approval("DECISION-001")

    result = service.review(
        decision_id="DECISION-001",
        reviewer_id="manager-02",
        status="REJECTED",
        comment="Business risk is too high.",
    )

    assert result["approval"]["status"] == "REJECTED"


def test_expired_decision_cannot_be_approved(setup_service):
    service, repository, decision_service = setup_service

    service.request_approval("DECISION-001")

    # Simulate the promotion expiring while waiting for manager review.
    decision_service.decisions["DECISION-001"]["evidence"].update({
        "start_date": (
            date.today() - timedelta(days=10)
        ).isoformat(),
        "end_date": (
            date.today() - timedelta(days=1)
        ).isoformat(),
    })

    with pytest.raises(ValueError, match="not actionable"):
        service.review(
            decision_id="DECISION-001",
            reviewer_id="manager-01",
            status="APPROVED",
        )

    # Failed approval must not change the pending record.
    approval = repository.get_approval("DECISION-001")
    assert approval["status"] == "PENDING"

    # No review event should have been added.
    history = repository.get_audit_history("DECISION-001")
    assert len(history) == 1


def test_expired_decision_can_still_be_rejected(setup_service):
    service, _, decision_service = setup_service

    service.request_approval("DECISION-001")

    # The manager can reject an expired decision.
    decision_service.decisions["DECISION-001"]["evidence"].update({
        "start_date": (
            date.today() - timedelta(days=10)
        ).isoformat(),
        "end_date": (
            date.today() - timedelta(days=1)
        ).isoformat(),
    })

    result = service.review(
        decision_id="DECISION-001",
        reviewer_id="manager-01",
        status="REJECTED",
        comment="Decision expired before review.",
    )

    assert result["approval"]["status"] == "REJECTED"


def test_approval_details_include_audit_history(setup_service):
    service, _, _ = setup_service

    service.request_approval("DECISION-001")

    result = service.get_approval("DECISION-001")

    assert result is not None
    assert result["decision"]["decision_id"] == "DECISION-001"
    assert len(result["audit_history"]) == 1


def test_invalid_approval_status_is_rejected(setup_service):
    service, _, _ = setup_service

    service.request_approval("DECISION-001")

    with pytest.raises(ValueError, match="APPROVED or REJECTED"):
        service.review(
            decision_id="DECISION-001",
            reviewer_id="manager-01",
            status="PENDING",
        )
