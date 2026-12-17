
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from datetime import date
from uuid import uuid4

from backend.app.agents.contracts import AgentContext, AgentFinding
from backend.app.agents.specialized_agents import (
    InventoryIntelligenceAgent,
    SupplyChainExceptionAgent,
    RevenueMarginRecoveryAgent,
    PricingMarkdownAgent,
    RootCauseAnalysisAgent,
    DecisionOrchestrationAgent,
    VerificationLearningAgent,
)
from backend.app.decisions.decision_service import DecisionService
from backend.app.data_access.catalog_repository import CatalogRepository


class AgentService:
    """Runs seven evidence-based retail agents over Databricks Gold data."""

    DATASETS = (
        "business_kpi_summary",
        "sales_performance",
        "inventory_risk",
        "promotion_performance",
        "purchase_order_analytics",
        "store_performance",
        "product_performance",
    )

    def __init__(
        self,
        decision_service: DecisionService | None = None,
        repository: CatalogRepository | None = None,
        agents: list[Any] | None = None,
    ):
        self.repository = repository or CatalogRepository()
        self.decision_service = decision_service or DecisionService(self.repository)
        self.agents = agents or [
            InventoryIntelligenceAgent(),
            SupplyChainExceptionAgent(),
            RevenueMarginRecoveryAgent(),
            PricingMarkdownAgent(),
            RootCauseAnalysisAgent(),
            DecisionOrchestrationAgent(),
            VerificationLearningAgent(),
        ]

    @staticmethod
    def _serialize(finding: AgentFinding) -> dict[str, Any]:
        evidence = finding.evidence if isinstance(finding.evidence, dict) else {}
        source_row = evidence.get("source_record") if isinstance(evidence.get("source_record"), dict) else {}
        sku = next((source_row.get(k) for k in ("sku", "sku_id", "product_sku", "product_id", "item_sku") if source_row.get(k) not in (None, "")), None)
        store_id = next((source_row.get(k) for k in ("store_id", "store_code", "location_id") if source_row.get(k) not in (None, "")), None)
        return {
            "agent_id": finding.agent_id,
            "decision_id": finding.decision_id,
            "priority": finding.priority,
            "title": finding.title,
            "root_cause": finding.root_cause,
            "business_risk": finding.business_risk,
            "recommended_action": finding.recommended_action,
            "sku": sku,
            "product_id": sku,
            "store_id": store_id,
            "lifecycle": "NOT_APPLICABLE",
            "is_actionable": True,
            "evidence": evidence,
            "requires_human_approval": finding.requires_human_approval,
        }

    def analyze(
        self,
        filters: dict[str, str] | None = None,
        limit: int = 100,
        offset: int = 0,
        sku: str | None = None,
    ) -> dict[str, Any]:
        started = datetime.now(timezone.utc)
        decision_result = self.decision_service.list_decisions(
            filters=filters or {}, limit=limit, offset=offset
        )
        decisions = decision_result["items"]

        datasets: dict[str, list[dict[str, Any]]] = {}
        dataset_status: dict[str, dict[str, Any]] = {}
        for table in self.DATASETS:
            try:
                if sku:
                    targeted_query = getattr(self.repository, "get_table_rows_by_sku", None)
                    if callable(targeted_query):
                        rows = targeted_query("demo_gold", table, sku, 100)
                        scope = "SKU_FILTERED_QUERY_LIMIT_100"
                    else:
                        rows = self.repository.get_table_preview("demo_gold", table, 100)
                        target = sku.strip().casefold()
                        sku_keys = ("sku", "product_sku", "product_id", "item_sku")
                        rows = [
                            row for row in rows
                            if any(
                                row.get(key) is not None
                                and str(row.get(key)).strip().casefold() == target
                                for key in sku_keys
                            )
                        ]
                        scope = "SKU_FILTERED_PREVIEW_FALLBACK_MAX_100_ROWS"
                else:
                    rows = self.repository.get_table_preview("demo_gold", table, 100)
                    scope = "PREVIEW_MAX_100_ROWS"
                datasets[table] = rows
                dataset_status[table] = {
                    "status": "AVAILABLE",
                    "rows_returned": len(rows),
                    "source": f"retail_nexus.demo_gold.{table}",
                    "scope": scope,
                    **({"sku": sku} if sku else {}),
                }
            except Exception as exc:
                datasets[table] = []
                dataset_status[table] = {
                    "status": "UNAVAILABLE",
                    "rows_returned": 0,
                    "source": f"retail_nexus.demo_gold.{table}",
                    "error": str(exc)[:300],
                }

        context = AgentContext(
            decisions=decisions,
            metadata={
                "source": "retail_nexus.demo_gold",
                "datasets": datasets,
                "dataset_status": dataset_status,
                "limit": limit,
                "offset": offset,
            },
        )

        agent_results: list[dict[str, Any]] = []
        accumulated: list[dict[str, Any]] = []
        for agent in self.agents:
            if agent.agent_id in {"ROOT_CAUSE_ANALYSIS", "DECISION_ORCHESTRATION"}:
                context.metadata["prior_findings"] = accumulated
            findings = agent.analyze(context)
            serialized = [self._serialize(item) for item in findings]
            agent_results.append({
                "agent_id": agent.agent_id,
                "agent_name": agent.display_name,
                "status": "COMPLETED",
                "findings_count": len(serialized),
                "findings": serialized,
            })
            if agent.agent_id not in {"DECISION_ORCHESTRATION", "VERIFICATION_LEARNING"}:
                accumulated.extend(serialized)

        total = sum(x["findings_count"] for x in agent_results)
        completed = datetime.now(timezone.utc)
        return {
            "status": "success",
            "run_id": f"RNX-AGENT-{uuid4().hex[:12].upper()}",
            "started_at": started.isoformat(),
            "completed_at": completed.isoformat(),
            "execution_mode": "DETERMINISTIC_EVIDENCE_BASED_AGENT_ANALYSIS",
            "source": "retail_nexus.demo_gold",
            "records_analyzed": len(decisions),
            "limit": decision_result["limit"],
            "offset": decision_result["offset"],
            "dataset_status": dataset_status,
            "dataset_scope": (
                f"Each Gold table is queried for SKU {sku} with a maximum of 100 matching rows."
                if sku else
                "Each Gold table is currently sampled using the repository's maximum 100-row preview."
            ),
            "selected_sku": sku,
            "total_findings": total,
            "agents": agent_results,
            "limitations": [
                (
                    "SKU-scoped analysis queries each Gold table for the selected SKU, up to 100 matching rows per table."
                    if sku else
                    "Workspace-wide analysis is based on the available Gold-table preview (up to 100 rows per table), not a full-table scan."
                ),
                "Pricing alerts use a conservative screening rule requiring both discount >= 20% and gross margin < 15%; these are configurable screening thresholds, not optimized prices.",
                "Root-cause outputs are investigation hypotheses, not proven causal conclusions.",
                "Verification reports workflow status only; realized business impact is not claimed without post-action measurements.",
                "No purchase orders, prices, promotions, inventory, or other source systems are modified. Human approval remains required for operational actions.",
                "Unavailable datasets are reported in dataset_status; agents do not fabricate findings for them.",
            ],
        }
