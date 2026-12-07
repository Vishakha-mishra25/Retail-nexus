
from __future__ import annotations

import json
from typing import Any
from datetime import date

from backend.app.agents.contracts import AgentContext, AgentFinding


def _num(row: dict[str, Any], *keys: str) -> float | None:
    for key in keys:
        value = row.get(key)
        if value is None or value == "":
            continue
        try:
            return float(value)
        except (TypeError, ValueError):
            continue
    return None


def _val(row: dict[str, Any], *keys: str, default: str = "Not available") -> str:
    for key in keys:
        value = row.get(key)
        if value is not None and str(value).strip():
            return str(value)
    return default


def _priority(value: Any = None) -> str:
    text = str(value or "").upper()
    return text if text in {"CRITICAL", "HIGH", "MEDIUM", "LOW"} else "MEDIUM"


class BaseRetailAgent:
    agent_id = "BASE"
    display_name = "Base Retail Agent"
    supported_tables: tuple[str, ...] = ()

    def _finding(
        self, *, record_id: str, priority: str, title: str, cause: str,
        risk: str, action: str, table: str, row: dict[str, Any],
        approval: bool = True,
    ) -> AgentFinding:
        return AgentFinding(
            agent_id=self.agent_id,
            decision_id=record_id,
            priority=priority,
            title=title,
            root_cause=cause,
            business_risk=risk,
            recommended_action=action,
            evidence={
                "source_table": table,
                "source_record": row,
                "evidence_basis": "Observed source-row values; no source-system changes executed.",
            },
            requires_human_approval=approval,
        )

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        return []


class InventoryIntelligenceAgent(BaseRetailAgent):
    agent_id = "INVENTORY_INTELLIGENCE"
    display_name = "Inventory Intelligence Agent"
    supported_tables = ("inventory_risk",)

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        findings = []
        for i, row in enumerate(context.metadata.get("datasets", {}).get("inventory_risk", [])):
            risk_level = _val(row, "inventory_risk_level", "risk_level", default="").upper()
            shortage = _num(row, "shortage_quantity")
            stock = _num(row, "stock_quantity", "available_quantity")
            incoming = _num(row, "incoming_quantity")
            coverage = _num(row, "stock_coverage_percent", "days_of_cover")
            if not (risk_level in {"HIGH", "CRITICAL"} or (shortage is not None and shortage > 0)):
                continue
            priority = "CRITICAL" if risk_level == "CRITICAL" or (shortage is not None and shortage > 0) else "HIGH"
            pid = _val(row, "product_id", "sku", default=f"row-{i}")
            sid = _val(row, "store_id", default="unknown-store")
            # Prefer an evidenced inter-store transfer when another store has
            # explicit surplus (stock less that store's own demand). Never call
            # a store "nearby" unless a distance field is actually present.
            related = context.metadata.get("datasets", {}).get("inventory_risk", [])
            donors = []
            for candidate in related:
                candidate_pid = _val(candidate, "product_id", "sku", default="")
                candidate_store = _val(candidate, "store_id", default="")
                donor_stock = _num(candidate, "available_stock", "stock_quantity", "on_hand_quantity")
                donor_demand = _num(candidate, "store_demand_units", "demand_units", "expected_demand", "forecast_units", "required_quantity")
                if candidate_pid == pid and candidate_store and candidate_store != sid and donor_stock is not None and donor_demand is not None:
                    surplus = max(0.0, donor_stock - donor_demand)
                    if surplus > 0:
                        distance = _num(candidate, "distance_km", "distance_from_target_km")
                        donors.append((distance if distance is not None else float("inf"), candidate_store, surplus, candidate))
            donors.sort(key=lambda item: (item[0], item[1]))
            if donors:
                distance, donor_store, surplus, donor_row = donors[0]
                distance_note = f"; recorded distance {distance:g} km" if distance != float("inf") else ""
                action = f"Transfer up to {surplus:g} verified surplus units from store {donor_store} to {sid}{distance_note}; confirm serviceability and approval before execution."
                row = {**row, "transfer_candidate_store": donor_store, "transferable_surplus_units": surplus,
                       "transfer_candidate_distance_km": None if distance == float("inf") else distance,
                       "transfer_candidate_evidence": donor_row}
            elif incoming is not None and incoming > 0:
                action = "Confirm and expedite the existing inbound purchase order; validate its delivery date against the store's stockout window."
            else:
                action = "Check inter-store stock availability and supplier replenishment; defer or reschedule promotion commitments if replenishment cannot arrive before the stockout window."
            findings.append(self._finding(
                record_id=f"INV-{pid}-{sid}", priority=priority,
                title=f"Inventory risk detected for {_val(row, 'product_name', 'sku', 'product_id')}",
                cause=f"Inventory risk={risk_level or 'not classified'}; shortage={shortage if shortage is not None else 'not provided'}.",
                risk="Potential lost sales or service-level impact if stock cannot meet demand.",
                action=action,
                table="demo_gold.inventory_risk", row=row,
            ))
        return findings


class SupplyChainExceptionAgent(BaseRetailAgent):
    agent_id = "SUPPLY_CHAIN_EXCEPTION"
    display_name = "Supply Chain Exception Agent"
    supported_tables = ("purchase_order_analytics",)

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        findings = []
        for i, row in enumerate(context.metadata.get("datasets", {}).get("purchase_order_analytics", [])):
            level = _val(row, "po_risk_level", "delivery_risk", "risk_level", default="").upper()
            delay = _num(row, "delivery_delay_days", "delay_days")
            status = _val(row, "po_status", "status", default="").upper()

            # Closed orders are historical outcomes, not active supply-chain exceptions.
            closed_statuses = {"DELIVERED", "RECEIVED", "CLOSED", "COMPLETED", "FULFILLED", "CANCELLED"}
            if status in closed_statuses:
                continue

            # A positive delay alone is not enough to classify an order as HIGH.
            # It must be an open order with an explicit risk/status signal.
            explicit_risk = level in {"HIGH", "CRITICAL"}
            explicit_exception = status in {"DELAYED", "LATE", "AT_RISK", "OVERDUE", "IN_TRANSIT_DELAYED"}
            positive_delay = delay is not None and delay > 0
            if not (explicit_risk or explicit_exception or positive_delay):
                continue

            if level == "CRITICAL":
                priority = "CRITICAL"
            elif level == "HIGH" or status in {"DELAYED", "LATE", "OVERDUE", "IN_TRANSIT_DELAYED"}:
                priority = "HIGH"
            elif explicit_exception or positive_delay:
                priority = "MEDIUM"
            else:
                priority = "LOW"

            # Explicit LOW risk must never be escalated solely because the
            # upstream decision feed or a delay field says HIGH.
            if level == "LOW" and status not in {"DELAYED", "LATE", "OVERDUE", "IN_TRANSIT_DELAYED"}:
                priority = "LOW"

            pid = _val(row, "po_id", "purchase_order_id", default=f"row-{i}")
            findings.append(self._finding(
                record_id=f"PO-{pid}", priority=priority,
                title=f"Purchase order exception: {pid}",
                cause=f"PO risk={level or 'not classified'}; delay_days={delay if delay is not None else 'not provided'}; status={status or 'not provided'}.",
                risk="Delayed or at-risk supply may create downstream inventory shortages.",
                action="Confirm supplier commitment and revised delivery date; assess alternate supply before changing the order.",
                table="demo_gold.purchase_order_analytics", row=row,
            ))
        return findings


class RevenueMarginRecoveryAgent(BaseRetailAgent):
    agent_id = "REVENUE_MARGIN_RECOVERY"
    display_name = "Revenue & Margin Recovery Agent"
    supported_tables = ("business_kpi_summary", "product_performance", "store_performance", "sales_performance")

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        findings = []
        datasets = context.metadata.get("datasets", {})
        for table in self.supported_tables:
            for i, row in enumerate(datasets.get(table, [])):
                margin = _num(row, "gross_margin_percent", "avg_gross_margin_percent", "margin_percent")
                profit = _num(row, "gross_profit", "total_profit")
                revenue = _num(row, "total_revenue", "revenue")
                # Only flag when a margin field exists and is below the explicit screening threshold.
                if margin is None or margin >= 15:
                    continue
                entity = _val(row, "product_name", "product_id", "store_name", "store_id", "date", default=f"row-{i}")
                findings.append(self._finding(
                    record_id=f"MARGIN-{table}-{entity}", priority="HIGH" if margin < 5 else "MEDIUM",
                    title=f"Low gross margin screening alert: {entity}",
                    cause=f"Observed gross margin is {margin:.2f}%; revenue={revenue if revenue is not None else 'not available'}; gross_profit={profit if profit is not None else 'not available'}.",
                    risk="Persistently low margin may reduce profitability despite revenue generation.",
                    action="Review cost, discounting, product mix and source data before approving corrective action.",
                    table=f"demo_gold.{table}", row=row,
                ))
        return findings


class PricingMarkdownAgent(BaseRetailAgent):
    agent_id = "PRICING_MARKDOWN"
    display_name = "Pricing & Markdown Agent"
    supported_tables = ("product_performance", "promotion_performance")

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        findings = []
        datasets = context.metadata.get("datasets", {})
        for table in self.supported_tables:
            for i, row in enumerate(datasets.get(table, [])):
                margin = _num(row, "gross_margin_percent", "avg_gross_margin_percent", "margin_percent")
                discount = _num(row, "discount_percent", "avg_discount_percent", "markdown_percent")
                price = _num(row, "selling_price", "current_price", "unit_price")
                if margin is None or discount is None or discount < 20 or margin >= 15:
                    continue
                entity = _val(row, "product_name", "product_id", "promotion_name", "promotion_id", default=f"row-{i}")
                findings.append(self._finding(
                    record_id=f"PRICE-{table}-{entity}", priority="HIGH",
                    title=f"Discount and margin pressure: {entity}",
                    cause=f"Observed discount={discount:.2f}% and gross margin={margin:.2f}%; price={price if price is not None else 'not available'}.",
                    risk="Discount depth may be eroding product or campaign profitability.",
                    action="Model alternative price and discount scenarios using validated cost and elasticity data; require commercial approval.",
                    table=f"demo_gold.{table}", row=row,
                ))
        return findings


class RootCauseAnalysisAgent(BaseRetailAgent):
    agent_id = "ROOT_CAUSE_ANALYSIS"
    display_name = "Root-Cause Analysis Agent"

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        prior = context.metadata.get("prior_findings", [])
        findings = []
        for i, item in enumerate(prior):
            if item.get("agent_id") not in {"INVENTORY_INTELLIGENCE", "SUPPLY_CHAIN_EXCEPTION", "REVENUE_MARGIN_RECOVERY", "PRICING_MARKDOWN"}:
                continue
            findings.append(AgentFinding(
                agent_id=self.agent_id,
                decision_id=f"RCA-{item.get('decision_id', i)}",
                priority=item.get("priority", "MEDIUM"),
                title=f"Cross-functional investigation: {item.get('title', 'Retail exception')}",
                root_cause=f"Initial signal: {item.get('root_cause', 'Not provided')}",
                business_risk=item.get("business_risk", "Business impact requires investigation."),
                recommended_action="Validate the source evidence and investigate related inventory, purchase-order, sales and pricing records before selecting a corrective action.",
                evidence={
                    "upstream_agent": item.get("agent_id"),
                    "upstream_finding_id": item.get("decision_id"),
                    "source_table": item.get("evidence", {}).get("source_table"),
                    "investigation_status": "INITIAL_HYPOTHESIS_NOT_CONFIRMED",
                },
                requires_human_approval=True,
            ))
        return findings


class DecisionOrchestrationAgent(BaseRetailAgent):
    agent_id = "DECISION_ORCHESTRATION"
    display_name = "Decision & Orchestration Agent"

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        prior = context.metadata.get("prior_findings", [])
        if not prior:
            return []
        order = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}
        ranked = sorted(prior, key=lambda x: order.get(str(x.get("priority", "")).upper(), 4))
        top = ranked[:10]
        summary = {
            "upstream_findings": len(prior),
            "prioritized_findings": len(top),
            "agent_sources": sorted({str(x.get("agent_id")) for x in top}),
            "priority_counts": {p: sum(str(x.get("priority", "")).upper() == p for x in prior) for p in order},
        }
        return [AgentFinding(
            agent_id=self.agent_id, decision_id="DECISION-PORTFOLIO",
            priority=top[0].get("priority", "MEDIUM"),
            title="Prioritized retail decision portfolio",
            root_cause="Multiple specialist agents identified evidence-backed retail exceptions; this is a prioritization summary, not a confirmed common root cause.",
            business_risk="Uncoordinated remediation may address symptoms in isolation or create conflicting operational changes.",
            recommended_action="Review the highest-priority findings, resolve dependencies across inventory and supply chain, and route proposed changes through human approval.",
            evidence=summary,
            requires_human_approval=True,
        )]


class VerificationLearningAgent(BaseRetailAgent):
    agent_id = "VERIFICATION_LEARNING"
    display_name = "Verification & Learning Agent"

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        decisions = context.decisions
        if not decisions:
            return []
        status_counts: dict[str, int] = {}
        for row in decisions:
            status = str(row.get("decision_status") or "UNKNOWN").upper()
            status_counts[status] = status_counts.get(status, 0) + 1
        completed = sum(v for k, v in status_counts.items() if k in {"COMPLETED", "VERIFIED", "CLOSED"})
        pending = sum(v for k, v in status_counts.items() if k in {"PENDING", "OPEN", "APPROVED", "IN_PROGRESS"})
        return [AgentFinding(
            agent_id=self.agent_id, decision_id="VERIFICATION-STATUS-SUMMARY",
            priority="MEDIUM" if pending else "LOW",
            title="Decision outcome verification coverage",
            root_cause="The available decision feed provides workflow statuses; it does not by itself prove realized business outcomes.",
            business_risk="Without before-and-after operational metrics, expected savings or performance improvements cannot be confirmed.",
            recommended_action="For approved and completed actions, capture implementation timestamps and comparable post-action KPIs before marking business impact as verified.",
            evidence={
                "source": "gold.sim_decision_feed",
                "records_reviewed": len(decisions),
                "status_counts": status_counts,
                "workflow_completed_records": completed,
                "pending_or_active_records": pending,
                "business_outcome_verified": False,
                "limitation": "No realized outcome measurement is inferred from workflow status alone.",
            },
            requires_human_approval=False,
        )]


# Backwards-compatible names used by existing imports.
class DecisionFeedAgent(BaseRetailAgent):
    """Compatibility helper retained for existing approval lifecycle checks."""

    @staticmethod
    def _parse_date(value: Any) -> date | None:
        if not value:
            return None
        try:
            return date.fromisoformat(str(value)[:10])
        except (ValueError, TypeError):
            return None

    @classmethod
    def classify_lifecycle(cls, evidence: dict[str, Any], as_of_date: date | None = None) -> dict[str, Any]:
        as_of = as_of_date or date.today()
        start = cls._parse_date(evidence.get("start_date"))
        end = cls._parse_date(evidence.get("end_date"))
        if start or end:
            if start and end and end < start:
                return {"lifecycle": "NEEDS_REVIEW", "is_actionable": False, "lifecycle_reason": "Promotion dates are inconsistent."}
            if start and as_of < start:
                return {"lifecycle": "UPCOMING", "is_actionable": True, "lifecycle_reason": "Promotion has not started yet."}
            if end and as_of > end:
                return {"lifecycle": "EXPIRED", "is_actionable": False, "lifecycle_reason": "Promotion end date has passed."}
            if start and end:
                return {"lifecycle": "ACTIVE", "is_actionable": True, "lifecycle_reason": "Promotion is within its scheduled dates."}
            return {"lifecycle": "NEEDS_REVIEW", "is_actionable": False, "lifecycle_reason": "Only one promotion boundary date is available."}
        delivery = cls._parse_date(evidence.get("effective_expected_delivery_date") or evidence.get("expected_delivery_date"))
        if delivery:
            if delivery > as_of:
                return {"lifecycle": "UPCOMING", "is_actionable": True, "lifecycle_reason": "Expected delivery date is in the future."}
            if delivery < as_of:
                return {"lifecycle": "OVERDUE", "is_actionable": True, "lifecycle_reason": "Expected delivery date has passed."}
            return {"lifecycle": "ACTIVE", "is_actionable": True, "lifecycle_reason": "Expected delivery is scheduled for today."}
        return {"lifecycle": "NEEDS_REVIEW", "is_actionable": False, "lifecycle_reason": "No usable lifecycle date was found in the evidence."}

