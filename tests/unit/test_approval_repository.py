
import pytest

from backend.app.approvals.approval_repository import ApprovalRepository


@pytest.fixture
def repository(tmp_path):
    database = tmp_path / "test_approvals.db"
    return ApprovalRepository(database_path=str(database))


def test_create_pending_approval(repository):
    result = repository.create_pending("DECISION-001")

    assert result["decision_id"] == "DECISION-001"
    assert result["status"] == "PENDING"
    assert result["reviewer_id"] is None

    history = repository.get_audit_history("DECISION-001")

    assert len(history) == 1
    assert history[0]["event_type"] == "REQUEST_CREATED"
    assert history[0]["new_status"] == "PENDING"


def test_duplicate_creation_does_not_duplicate_audit(repository):
    repository.create_pending("DECISION-002")
    repository.create_pending("DECISION-002")

    history = repository.get_audit_history("DECISION-002")

    assert len(history) == 1


def test_approve_pending_request(repository):
    repository.create_pending("DECISION-003")

    result = repository.record_review(
        decision_id="DECISION-003",
        reviewer_id="manager-01",
        status="APPROVED",
        comment="Approved after review.",
    )

    assert result["status"] == "APPROVED"
    assert result["reviewer_id"] == "manager-01"
    assert result["reviewer_comment"] == "Approved after review."
    assert result["reviewed_at"] is not None

    history = repository.get_audit_history("DECISION-003")

    assert len(history) == 2
    assert history[1]["previous_status"] == "PENDING"
    assert history[1]["new_status"] == "APPROVED"


def test_reject_pending_request(repository):
    repository.create_pending("DECISION-004")

    result = repository.record_review(
        decision_id="DECISION-004",
        reviewer_id="manager-02",
        status="REJECTED",
        comment="Insufficient evidence.",
    )

    assert result["status"] == "REJECTED"

    history = repository.get_audit_history("DECISION-004")

    assert len(history) == 2
    assert history[1]["new_status"] == "REJECTED"


def test_prevent_second_review(repository):
    repository.create_pending("DECISION-005")

    repository.record_review(
        decision_id="DECISION-005",
        reviewer_id="manager-01",
        status="APPROVED",
    )

    with pytest.raises(ValueError, match="Cannot review"):
        repository.record_review(
            decision_id="DECISION-005",
            reviewer_id="manager-02",
            status="REJECTED",
        )


def test_invalid_review_status(repository):
    repository.create_pending("DECISION-006")

    with pytest.raises(ValueError, match="APPROVED or REJECTED"):
        repository.record_review(
            decision_id="DECISION-006",
            reviewer_id="manager-01",
            status="PENDING",
        )


def test_reviewer_id_is_required(repository):
    repository.create_pending("DECISION-007")

    with pytest.raises(ValueError, match="Reviewer ID is required"):
        repository.record_review(
            decision_id="DECISION-007",
            reviewer_id=" ",
            status="APPROVED",
        )


def test_missing_approval_cannot_be_reviewed(repository):
    with pytest.raises(ValueError, match="Approval request not found"):
        repository.record_review(
            decision_id="UNKNOWN-001",
            reviewer_id="manager-01",
            status="APPROVED",
        )


def test_list_approvals_by_status(repository):
    repository.create_pending("DECISION-008")
    repository.create_pending("DECISION-009")

    repository.record_review(
        decision_id="DECISION-009",
        reviewer_id="manager-01",
        status="APPROVED",
    )

    pending = repository.list_approvals(status="PENDING")
    approved = repository.list_approvals(status="APPROVED")

    assert len(pending) == 1
    assert pending[0]["decision_id"] == "DECISION-008"

    assert len(approved) == 1
    assert approved[0]["decision_id"] == "DECISION-009"
