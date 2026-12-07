
from typing import Any

from backend.app.approvals.approval_repository import ApprovalRepository
from backend.app.decisions.decision_service import DecisionService
from backend.app.agents.specialized_agents import DecisionFeedAgent
from backend.app.notifications.notification_service import NotificationService


class ApprovalService:
    """Business rules for human review of Retail Nexus decisions."""

    def __init__(
        self,
        decision_service: DecisionService | None = None,
        repository: ApprovalRepository | None = None,
    ):
        self.decision_service = decision_service or DecisionService()
        self.repository = repository or ApprovalRepository()

    def _get_eligible_decision(self, decision_id: str) -> dict[str, Any]:
        decision = self.decision_service.get_decision(decision_id)

        if decision is None:
            raise ValueError("Decision not found.")

        if not decision.get("requires_human_approval", False):
            raise ValueError("This decision does not require human approval.")

        evidence = decision.get("evidence")

        if not isinstance(evidence, dict):
            raise ValueError("Decision evidence is unavailable or invalid.")

        lifecycle = DecisionFeedAgent().classify_lifecycle(evidence)

        if not lifecycle.get("is_actionable", False):
            raise ValueError(
                "This decision is not actionable and cannot be approved."
            )

        return {
            "decision": decision,
            "lifecycle": lifecycle,
        }

    def request_approval(self, decision_id: str) -> dict[str, Any]:
        validated = self._get_eligible_decision(decision_id)

        approval = self.repository.create_pending(decision_id)

        return {
            "approval": approval,
            "decision": validated["decision"],
            "lifecycle": validated["lifecycle"],
        }

    def review(
        self,
        decision_id: str,
        reviewer_id: str,
        status: str,
        comment: str | None = None,
    ) -> dict[str, Any]:
        status = status.strip().upper()

        if status not in {"APPROVED", "REJECTED"}:
            raise ValueError("Review status must be APPROVED or REJECTED.")

        # Confirm that the source decision still exists.
        decision = self.decision_service.get_decision(decision_id)

        if decision is None:
            raise ValueError("Decision not found.")

        approval = self.repository.get_approval(decision_id)

        if approval is None:
            raise ValueError("Approval request not found.")

        if approval["status"] != "PENDING":
            raise ValueError(
                f"Cannot review an approval with status {approval['status']}."
            )

        lifecycle = None

        # An expired/non-actionable decision must never be approved.
        # Rejection remains possible so a manager can close an obsolete request.
        if status == "APPROVED":
            validated = self._get_eligible_decision(decision_id)
            lifecycle = validated["lifecycle"]

        updated = self.repository.record_review(
            decision_id=decision_id,
            reviewer_id=reviewer_id,
            status=status,
            comment=comment,
        )

        return {
            "approval": updated,
            "lifecycle": lifecycle,
        }

    def get_approval(self, decision_id: str) -> dict[str, Any] | None:
        approval = self.repository.get_approval(decision_id)

        if approval is None:
            return None

        decision = self.decision_service.get_decision(decision_id)

        return {
            "approval": approval,
            "decision": decision,
            "audit_history": self.repository.get_audit_history(decision_id),
        }

    def list_approvals(
        self,
        status: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        if status:
            status = status.strip().upper()
            if status not in {"PENDING", "APPROVED", "REJECTED"}:
                raise ValueError("Invalid approval status.")

        if not 1 <= limit <= 100:
            raise ValueError("Limit must be between 1 and 100.")

        if offset < 0:
            raise ValueError("Offset cannot be negative.")

        return self.repository.list_approvals(
            status=status,
            limit=limit,
            offset=offset,
        )
