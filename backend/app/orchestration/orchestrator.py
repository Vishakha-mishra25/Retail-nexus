from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from backend.app.agents.agent_service import AgentService


class RetailOrchestrator:
    """
    Coordinates existing specialist agents over the Gold decision feed.

    The findings page is intentionally CRITICAL-first for operational triage.
    Dataset-wide priority counts are fetched separately so page-level counts
    are never presented as the distribution of the complete decision feed.
    """

    def __init__(self, agent_service: AgentService | None = None):
        self.agent_service = agent_service or AgentService()

    @staticmethod
    def _severity(priority: str) -> int:
        return {
            "CRITICAL": 4,
            "HIGH": 3,
            "MEDIUM": 2,
            "LOW": 1,
        }.get(str(priority).upper(), 0)

    @staticmethod
    def _aggregate_priority_summary(summary: dict[str, Any]) -> dict[str, int]:
        counts: dict[str, int] = {}
        for group in summary.get("groups", []):
            priority = str(group.get("priority") or "UNCLASSIFIED").upper()
            counts[priority] = counts.get(priority, 0) + int(group.get("total") or 0)
        return counts

    def run(
        self,
        filters: dict[str, str] | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> dict[str, Any]:
        started_at = datetime.now(timezone.utc)
        analysis = self.agent_service.analyze(
            filters=filters or {},
            limit=limit,
            offset=offset,
        )

        agent_runs = []
        findings: list[dict[str, Any]] = []
        for agent in analysis.get("agents", []):
            agent_findings = agent.get("findings", [])
            agent_runs.append({
                "agent_id": agent.get("agent_id"),
                "agent_name": agent.get("agent_name"),
                "status": "COMPLETED",
                "records_found": len(agent_findings),
            })
            findings.extend(agent_findings)

        findings.sort(
            key=lambda item: (
                self._severity(item.get("priority", "")),
                bool(item.get("is_actionable")),
            ),
            reverse=True,
        )

        actionable = [
            item for item in findings if item.get("is_actionable") is True
        ]
        approval_required = [
            item for item in actionable
            if item.get("requires_human_approval", True)
        ]

        page_priority_counts: dict[str, int] = {}
        for item in findings:
            priority = str(item.get("priority") or "UNCLASSIFIED").upper()
            page_priority_counts[priority] = page_priority_counts.get(priority, 0) + 1

        # DecisionService aggregates the complete Gold table, not just this page.
        dataset_summary = self.agent_service.decision_service.get_summary()
        dataset_priority_counts = self._aggregate_priority_summary(dataset_summary)

        stages = [
            {
                "stage": "CONTEXT_RETRIEVAL",
                "status": "COMPLETED",
                "detail": f"Retrieved {analysis.get('records_analyzed', 0)} decision records.",
            },
            {
                "stage": "SPECIALIST_ANALYSIS",
                "status": "COMPLETED",
                "detail": f"Executed {len(agent_runs)} registered specialist agents.",
            },
            {
                "stage": "FINDING_PRIORITIZATION",
                "status": "COMPLETED",
                "detail": f"Ranked {len(findings)} findings by priority and actionability.",
            },
            {
                "stage": "HUMAN_GOVERNANCE",
                "status": "REVIEW_REQUIRED" if approval_required else "NO_PENDING_APPROVAL",
                "detail": f"{len(approval_required)} actionable findings require human approval.",
            },
            {
                "stage": "RETAIL_ACTION_EXECUTION",
                "status": "NOT_EXECUTED",
                "detail": "No source-system actions were executed by this analysis run.",
            },
        ]

        completed_at = datetime.now(timezone.utc)
        return {
            "run_id": f"RNX-{started_at.strftime('%Y%m%dT%H%M%S%fZ')}",
            "status": "COMPLETED",
            "execution_mode": "DETERMINISTIC_GOLD_DECISION_ORCHESTRATION",
            "started_at": started_at.isoformat(),
            "completed_at": completed_at.isoformat(),
            "source": analysis.get("source", "decision_service"),
            "records_analyzed": analysis.get("records_analyzed", 0),
            "dataset_total_records": dataset_summary.get("total"),
            "total_findings": len(findings),
            "actionable_findings": len(actionable),
            "human_approval_required": len(approval_required),
            "priority_summary": dataset_priority_counts,
            "priority_summary_scope": "FULL_DATASET",
            "returned_page_priority_summary": page_priority_counts,
            "returned_page_priority_summary_scope": "CURRENT_RESULT_PAGE",
            "agent_runs": agent_runs,
            "stages": stages,
            "findings": findings,
            "limitations": [
                "Specialist agents interpret existing Gold decision records; they do not independently detect risks from raw data.",
                "This run does not execute replenishment, supplier, pricing, or promotion changes.",
                "Financial impact is not calculated unless validated financial inputs are available.",
            ],
        }
