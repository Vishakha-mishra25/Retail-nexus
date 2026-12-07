
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.api import approvals as approvals_api
from backend.app.approvals.approval_repository import ApprovalRepository
from backend.app.approvals.approval_service import ApprovalService


class FakeDecisionService:
    def __init__(self):
        future_date = (date.today() + timedelta(days=10)).isoformat()
        past_date = (date.today() - timedelta(days=1)).isoformat()

        self.decisions = {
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
                "title": "Expired promotion",
                "requires_human_approval": True,
                "evidence": {
                    "start_date": (
                        date.today() - timedelta(days=10)
                    ).isoformat(),
                    "end_date": past_date,
                },
            },
        }

    def get_decision(self, decision_id):
        return self.decisions.get(decision_id)


@pytest.fixture
def approval_client(tmp_path, monkeypatch):
    decision_service = FakeDecisionService()

    repository = ApprovalRepository(
        database_path=str(tmp_path / "api_test.db")
    )

    service = ApprovalService(
        decision_service=decision_service,
        repository=repository,
    )

    monkeypatch.setattr(
        approvals_api,
        "get_service",
        lambda: service,
    )

    client = TestClient(app)

    return client, service, repository


def test_request_approval_endpoint(approval_client):
    client, _, repository = approval_client

    response = client.post(
        "/api/v1/approvals/DECISION-001/request"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["approval"]["status"] == "PENDING"
    assert data["decision"]["decision_id"] == "DECISION-001"
    assert data["lifecycle"]["is_actionable"] is True

    history = repository.get_audit_history("DECISION-001")
    assert len(history) == 1


def test_cannot_request_approval_for_expired_decision(approval_client):
    client, _, repository = approval_client

    response = client.post(
        "/api/v1/approvals/DECISION-002/request"
    )

    assert response.status_code == 400
    assert "not actionable" in response.json()["detail"]

    assert repository.get_approval("DECISION-002") is None


def test_manager_can_approve_decision(approval_client):
    client, _, repository = approval_client

    request_response = client.post(
        "/api/v1/approvals/DECISION-001/request"
    )

    assert request_response.status_code == 200

    review_response = client.post(
        "/api/v1/approvals/DECISION-001/review",
        json={
            "reviewer_id": "manager-01",
            "status": "APPROVED",
            "comment": "Reviewed and approved.",
        },
    )

    assert review_response.status_code == 200
    assert review_response.json()["approval"]["status"] == "APPROVED"

    history = repository.get_audit_history("DECISION-001")
    assert len(history) == 2


def test_manager_can_reject_decision(approval_client):
    client, _, _ = approval_client

    client.post(
        "/api/v1/approvals/DECISION-001/request"
    )

    response = client.post(
        "/api/v1/approvals/DECISION-001/review",
        json={
            "reviewer_id": "manager-02",
            "status": "REJECTED",
            "comment": "Risk is too high.",
        },
    )

    assert response.status_code == 200
    assert response.json()["approval"]["status"] == "REJECTED"


def test_list_approvals_endpoint(approval_client):
    client, _, _ = approval_client

    client.post(
        "/api/v1/approvals/DECISION-001/request"
    )

    response = client.get(
        "/api/v1/approvals?status=PENDING"
    )

    assert response.status_code == 200

    data = response.json()

    assert len(data) == 1
    assert data[0]["decision_id"] == "DECISION-001"
    assert data[0]["status"] == "PENDING"


def test_approval_detail_includes_audit_history(approval_client):
    client, _, _ = approval_client

    client.post(
        "/api/v1/approvals/DECISION-001/request"
    )

    response = client.get(
        "/api/v1/approvals/DECISION-001"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["decision"]["decision_id"] == "DECISION-001"
    assert data["approval"]["status"] == "PENDING"
    assert len(data["audit_history"]) == 1


def test_missing_decision_returns_404(approval_client):
    client, _, _ = approval_client

    response = client.post(
        "/api/v1/approvals/UNKNOWN-001/request"
    )

    assert response.status_code == 404


def test_invalid_review_payload_returns_422(approval_client):
    client, _, _ = approval_client

    response = client.post(
        "/api/v1/approvals/DECISION-001/review",
        json={
            "reviewer_id": "manager-01",
            "status": "PENDING",
        },
    )

    assert response.status_code == 422
