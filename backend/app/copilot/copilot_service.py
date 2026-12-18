from __future__ import annotations

import json
import re
from collections import Counter
from datetime import date, datetime
from typing import Any

from backend.app.core.config import get_settings
from backend.app.decisions.decision_service import DecisionService
from backend.app.llm.contracts import LLMRequest
from backend.app.llm.gateway import LLMGateway


BUSINESS_TABLES = {
    "campaigns": ("demo_gold", "marketing_campaign_plan"),
    "inventory": ("demo_gold", "inventory_risk"),
    "purchase_orders": ("demo_gold", "purchase_order_analytics"),
    "products": ("demo_gold", "product_performance"),
    "stores": ("demo_gold", "store_performance"),
    "promotions": ("demo_gold", "promotion_performance"),
    "sales": ("demo_gold", "sales_performance"),
}
DOMAINS = {
    "INVENTORY_PRICING": "Inventory Intelligence",
    "SUPPLY_CHAIN": "Supply Chain",
    "REVENUE_MARGIN": "Revenue & Margin",
}


class CopilotService:
    """Natural-language retail analyst grounded in Databricks evidence."""

    def __init__(self, decision_service: DecisionService | None = None, llm_gateway: LLMGateway | None = None):
        self.decision_service = decision_service or DecisionService()
        self.llm_gateway = llm_gateway

    @staticmethod
    def _priority(record: dict[str, Any]) -> int:
        return {"CRITICAL": 4, "HIGH": 3, "MEDIUM": 2, "LOW": 1}.get(str(record.get("priority", "")).upper(), 0)

    @staticmethod
    def _safe_date(value: Any) -> date | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            return value.date()
        if isinstance(value, date):
            return value
        try:
            return date.fromisoformat(str(value)[:10])
        except (TypeError, ValueError):
            return None

    @staticmethod
    def _num(value: Any) -> float | None:
        try:
            return float(value) if value is not None else None
        except (TypeError, ValueError):
            return None

    @staticmethod
    def _is_greeting(question: str) -> bool:
        normalized = re.sub(r"[^a-z ]", "", question.lower()).strip()
        return normalized in {
            "hi", "hello", "hey", "hii", "good morning", "good afternoon",
            "good evening", "how are you", "hey there", "hello there",
        }

    @staticmethod
    def _intent(question: str) -> str:
        q = question.lower()
        if any(x in q for x in ("generate report", "risk report", "executive report", "management report",
                                "full report", "detailed report", "business report")):
            return "report"
        if any(x in q for x in ("analyse", "analyze", "deep dive", "investigate", "compare",
                                "assessment", "review all", "campaigns at risk", "why is", "why are",
                                "root cause", "what is driving", "impact of")):
            return "analysis"
        return "chat"

    @staticmethod
    def _question_domain(question: str, conversation: list[dict[str, str]]) -> str:
        text = " ".join([question] + [str(m.get("text", "")) for m in conversation[-4:]]).lower()
        if any(w in text for w in ("supplier", "supply", "delivery", "purchase order", " po ")):
            return "SUPPLY_CHAIN"
        if any(w in text for w in ("promotion", "campaign", "discount", "margin", "profit", "price", "revenue")):
            return "REVENUE_MARGIN"
        if any(w in text for w in ("inventory", "stock", "replenish", "shortage", "stockout")):
            return "INVENTORY_PRICING"
        return "ALL"

    @staticmethod
    def _extract_sku_and_store(question: str, context: dict[str, Any] | None = None) -> tuple[str | None, str | None]:
        """Extract explicit question identifiers first; use finding context only as fallback."""
        context = context or {}
        question_text = str(question or "")
        context_text = json.dumps(context, ensure_ascii=False, default=str)
        sku_pattern = r"\\bSKU[-_ ]?\\d{3,}\\b"
        store_pattern = r"\\bSTORE[-_ ]?\\d{2,}\\b"

        question_sku = re.search(sku_pattern, question_text, flags=re.IGNORECASE)
        if question_sku:
            # Do not accidentally constrain an explicitly requested SKU to the
            # store belonging to a different pre-selected finding.
            question_store = re.search(store_pattern, question_text, flags=re.IGNORECASE)
            sku_value = question_sku.group(0)
            store_value = question_store.group(0) if question_store else None
        else:
            context_sku = re.search(sku_pattern, context_text, flags=re.IGNORECASE)
            context_store = re.search(store_pattern, context_text, flags=re.IGNORECASE)
            sku_value = context_sku.group(0) if context_sku else None
            store_value = context_store.group(0) if context_store else None

        def normalize_identifier(value: str | None) -> str | None:
            return re.sub(r"[-_ ]", "", value).upper() if value else None

        return normalize_identifier(sku_value), normalize_identifier(store_value)

    def _retrieve_sku_evidence(
        self, question: str, context: dict[str, Any] | None = None
    ) -> tuple[dict[str, Any] | None, dict[str, str]]:
        """Retrieve exact SKU-scoped simulator rows in addition to aggregate Gold datasets."""
        sku, store = self._extract_sku_and_store(question, context)
        if not sku:
            return None, {}
        repository = getattr(self.decision_service, "repository", None)
        if repository is None:
            return {"sku": sku, "store": store, "source": "bronze simulator tables", "records": {}}, {
                "sku_simulator": "Decision repository does not expose a data adapter."
            }

        records: dict[str, list[dict[str, Any]]] = {}
        errors: dict[str, str] = {}
        table_specs = {
            "inventory": ("bronze", "sim_inventory", None),
            "purchase_orders": ("bronze", "sim_purchase_orders", store),
            "products": ("bronze", "sim_products", None),
            "sales": ("bronze", "sim_sales_daily", store),
            "campaigns": ("demo_gold", "marketing_campaign_plan_sim", store),
        }
        for key, (schema, table, store_filter) in table_specs.items():
            try:
                query = getattr(repository, "get_simulator_rows", None)
                if callable(query):
                    records[key] = query(schema, table, sku, store_filter, 1000)
                else:
                    records[key] = repository.get_table_rows_by_sku(schema, table, sku, 100)
            except Exception as exc:
                records[key] = []
                errors[key] = f"{schema}.{table}: {type(exc).__name__}"

        # Filter again at the application boundary so broad adapter fallbacks
        # cannot accidentally leak rows for another SKU or store.
        for key, rows in records.items():
            scoped = []
            for row in rows:
                sku_values = [
                    re.sub(r"[-_ ]", "", str(row.get(k)).strip()).casefold()
                    for k in ("sku_id", "sku", "product_sku", "item_sku", "product_id")
                    if row.get(k) not in (None, "")
                ]
                if sku.casefold() not in sku_values:
                    continue
                row_store = str(row.get("store_id") or "").strip()
                if store and key in {"purchase_orders", "sales", "campaigns"} and row_store and row_store.casefold() != store.casefold():
                    continue
                scoped.append(row)
            records[key] = scoped

        return {
            "sku": sku,
            "requested_store": store,
            "source": "retail_nexus.bronze simulator tables + demo_gold campaign simulator",
            "record_counts": {key: len(rows) for key, rows in records.items()},
            "records": records,
        }, errors

    def _retrieve_business_data(self) -> tuple[dict[str, list[dict[str, Any]]], dict[str, str]]:
        repository = getattr(self.decision_service, "repository", None)
        datasets: dict[str, list[dict[str, Any]]] = {}
        errors: dict[str, str] = {}
        if repository is None:
            return datasets, {"warehouse": "Decision repository does not expose a data adapter."}
        for key, (schema, table) in BUSINESS_TABLES.items():
            try:
                datasets[key] = repository.get_table_preview(schema, table, 5000)
            except Exception as exc:
                datasets[key] = []
                errors[key] = f"{table}: {type(exc).__name__}"
        return datasets, errors

    def _campaign_analysis(self, data: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
        campaigns = data.get("campaigns", [])
        inventory = data.get("inventory", [])
        pos = data.get("purchase_orders", [])
        today = date.today()
        rows: list[dict[str, Any]] = []
        for campaign in campaigns:
            sku = str(campaign.get("sku_id") or campaign.get("sku") or "").strip()
            product_id = str(campaign.get("product_id") or "").strip()
            store_id = str(campaign.get("store_id") or "").strip()
            start = self._safe_date(campaign.get("planned_start_date"))
            end = self._safe_date(campaign.get("planned_end_date"))
            inv_matches = [
                r for r in inventory
                if (sku and str(r.get("sku") or "").strip() == sku or
                    product_id and str(r.get("product_id") or "").strip() == product_id)
                and (not store_id or str(r.get("store_id") or "").strip() == store_id)
            ]
            po_matches = [
                r for r in pos
                if (sku and str(r.get("sku") or "").strip() == sku or
                    product_id and str(r.get("product_id") or "").strip() == product_id)
                and (not store_id or str(r.get("store_id") or "").strip() == store_id)
            ]
            inv = inv_matches[0] if inv_matches else {}
            stock = self._num(inv.get("stock_quantity"))
            planned = self._num(campaign.get("planned_quantity"))
            incoming = self._num(inv.get("incoming_quantity"))
            shortage = self._num(inv.get("shortage_quantity"))
            risk_level = str(inv.get("inventory_risk_level") or inv.get("promotion_risk") or "").upper()
            stock_risk = bool(
                (stock is not None and planned is not None and stock < planned)
                or (shortage is not None and shortage > 0)
                or risk_level in {"CRITICAL", "HIGH", "HIGH RISK", "CRITICAL RISK"}
            )
            po_open = [
                po for po in po_matches
                if str(po.get("po_status") or "").upper() not in {"RECEIVED", "DELIVERED", "CLOSED", "COMPLETED"}
            ]
            late_or_after_start = []
            for po in po_open:
                expected = self._safe_date(po.get("expected_delivery_date"))
                if expected and start and expected > start:
                    late_or_after_start.append(po)
                elif str(po.get("delivery_risk") or po.get("po_risk_level") or "").upper() in {"HIGH", "CRITICAL", "DELAYED", "HIGH RISK", "CRITICAL RISK"}:
                    late_or_after_start.append(po)
            flags = []
            if not inv_matches:
                flags.append("No matching SKU/store inventory record")
            if stock_risk:
                flags.append("Inventory risk or insufficient stock evidence")
            if late_or_after_start:
                flags.append("Open purchase order may arrive after campaign start or is flagged for delivery risk")
            elif po_open and not late_or_after_start:
                flags.append("Open purchase order exists; receipt is not confirmed")
            lifecycle = "PLANNED"
            if start and end:
                if end < today:
                    lifecycle = "COMPLETED"
                elif start <= today <= end:
                    lifecycle = "IN_PROGRESS"
            if lifecycle == "COMPLETED" and flags:
                lifecycle = "COMPLETED_WITH_RISK_EVIDENCE"
            elif flags:
                lifecycle = "AT_RISK"
            elif lifecycle == "PLANNED":
                lifecycle = "PLANNED"
            rows.append({
                "campaign_id": campaign.get("campaign_id"),
                "campaign_name": campaign.get("campaign_name"),
                "sku": sku or None,
                "product_id": product_id or None,
                "store_id": store_id or None,
                "start_date": campaign.get("planned_start_date"),
                "end_date": campaign.get("planned_end_date"),
                "planned_quantity": campaign.get("planned_quantity"),
                "planned_discount_pct": campaign.get("planned_discount_pct"),
                "planned_selling_price": campaign.get("planned_selling_price"),
                "campaign_status": campaign.get("campaign_status"),
                "derived_status": lifecycle,
                "inventory_match_count": len(inv_matches),
                "stock_quantity": inv.get("stock_quantity"),
                "incoming_quantity": inv.get("incoming_quantity"),
                "shortage_quantity": inv.get("shortage_quantity"),
                "inventory_risk_level": inv.get("inventory_risk_level"),
                "inventory_as_of_date": inv.get("as_of_date"),
                "open_po_count": len(po_open),
                "purchase_orders_at_risk": [{
                    "po_id": po.get("po_id"),
                    "po_status": po.get("po_status"),
                    "expected_delivery_date": po.get("expected_delivery_date"),
                    "delivery_risk": po.get("delivery_risk"),
                    "delivery_delay_days": po.get("delivery_delay_days"),
                } for po in late_or_after_start[:5]],
                "risk_flags": flags,
            })
        status_counts = Counter(r["derived_status"] for r in rows)
        risk_rows = [r for r in rows if r["risk_flags"]]
        return {
            "campaign_count": len(rows),
            "status_distribution": dict(status_counts),
            "at_risk_campaign_count": len(risk_rows),
            "campaigns": rows[:100],
            "inventory_snapshot_dates": sorted({
                str(r.get("as_of_date")) for r in inventory if r.get("as_of_date") is not None
            }),
        }

    @staticmethod
    def _business_metrics(data: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
        inventory = data.get("inventory", [])
        purchase_orders = data.get("purchase_orders", [])
        products = data.get("products", [])
        promotions = data.get("promotions", [])
        risk_counts = Counter(str(r.get("inventory_risk_level") or r.get("promotion_risk") or "UNCLASSIFIED").upper() for r in inventory)
        po_status = Counter(str(r.get("po_status") or "UNKNOWN").upper() for r in purchase_orders)
        delivery_risk = Counter(str(r.get("delivery_risk") or r.get("po_risk_level") or "UNCLASSIFIED").upper() for r in purchase_orders)
        def total(rows: list[dict[str, Any]], key: str) -> float | None:
            values = [CopilotService._num(r.get(key)) for r in rows]
            known = [v for v in values if v is not None]
            return round(sum(known), 2) if known else None
        return {
            "inventory_rows": len(inventory),
            "inventory_risk_distribution": dict(risk_counts),
            "inventory_shortage_units": total(inventory, "shortage_quantity"),
            "purchase_order_rows": len(purchase_orders),
            "purchase_order_status_distribution": dict(po_status),
            "purchase_order_delivery_risk_distribution": dict(delivery_risk),
            "product_rows": len(products),
            "product_total_stock": total(products, "total_stock"),
            "product_total_revenue": total(products, "total_revenue"),
            "product_gross_profit": total(products, "gross_profit"),
            "historical_promotion_rows": len(promotions),
            "historical_promotion_revenue": total(promotions, "actual_revenue"),
            "historical_promotion_units": total(promotions, "actual_units_sold"),
        }

    @staticmethod
    def _chart_data(campaign_analysis: dict[str, Any], decisions: list[dict[str, Any]],
                    business_metrics: dict[str, Any]) -> dict[str, Any]:
        priorities = Counter(str(r.get("priority") or "UNCLASSIFIED").upper() for r in decisions)
        statuses = campaign_analysis.get("status_distribution", {})
        return {
            "campaign_status": [{"label": k.replace("_", " ").title(), "value": int(v)} for k, v in statuses.items()],
            "decision_priority": [{"label": k.title(), "value": int(v)} for k, v in priorities.items()],
            "inventory_risk": [{"label": k.replace("_", " ").title(), "value": int(v)} for k, v in business_metrics.get("inventory_risk_distribution", {}).items()],
            "purchase_order_status": [{"label": k.replace("_", " ").title(), "value": int(v)} for k, v in business_metrics.get("purchase_order_status_distribution", {}).items()],
        }

    def ask(self, question: str, conversation: list[dict[str, str]] | None = None,
            context: dict[str, Any] | None = None) -> dict[str, Any]:
        question = question.strip()
        if not question:
            raise ValueError("Question cannot be empty.")
        if len(question) > 1000:
            raise ValueError("Question must be 1,000 characters or fewer.")
        conversation = (conversation or [])[-8:]
        selected_context = context or {}

        # Greetings are conversational and must never trigger a business report or warehouse scan.
        if self._is_greeting(question):
            return {
                "answer": "Hi! I'm your Retail Nexus AI analyst. I can investigate campaign readiness, stockout risks, supplier deliveries, sales, margins and promotion performance. What would you like to explore?",
                "provider": "retail_nexus",
                "model": "conversation-router",
                "is_mock": False,
                "intent": "greeting",
                "data_source": "not queried",
                "records_retrieved": 0,
                "dataset_total_records": 0,
                "evidence": [],
                "charts": {},
                "guardrails": ["A greeting does not trigger an analysis or report."],
            }

        intent = self._intent(question)
        domain = self._question_domain(question, conversation)
        summary: dict[str, Any] = {}
        decisions: list[dict[str, Any]] = []
        decision_errors: list[str] = []
        try:
            summary = self.decision_service.get_summary()
            for d in DOMAINS:
                decisions.extend(self.decision_service.list_decisions(
                    filters={"agent_domain": d}, limit=100, offset=0
                ).get("items", []))
        except Exception as exc:
            decision_errors.append(f"decision_feed: {type(exc).__name__}")

        datasets, dataset_errors = self._retrieve_business_data()
        sku_evidence, sku_evidence_errors = self._retrieve_sku_evidence(question, selected_context)
        campaign_analysis = self._campaign_analysis(datasets)
        evidence = [{
            "decision_id": r.get("decision_id"),
            "priority": str(r.get("priority") or "UNCLASSIFIED").upper(),
            "agent_domain": r.get("agent_domain"),
            "title": r.get("title"),
            "root_cause": r.get("root_cause"),
            "recommended_action": r.get("recommended_action"),
            "product_id": r.get("product_id"),
            "store_id": r.get("store_id"),
            "source_record_id": r.get("source_record_id"),
        } for r in sorted(decisions, key=self._priority, reverse=True)[:40]]

        business_metrics = self._business_metrics(datasets)
        compact_data = {
            "table_record_counts": {k: len(v) for k, v in datasets.items()},
            "table_read_errors": dataset_errors,
            "business_metrics_calculated_from_all_retrieved_rows": business_metrics,
            "campaign_analysis": campaign_analysis,
            "inventory_risk_records": datasets.get("inventory", [])[:100],
            "purchase_order_records": datasets.get("purchase_orders", [])[:100],
            "product_performance_records": datasets.get("products", [])[:150],
            "historical_promotion_records": datasets.get("promotions", [])[:100],
            "sales_performance_records": datasets.get("sales", [])[:100],
            "store_performance_records": datasets.get("stores", [])[:50],
            "decision_feed_summary": summary,
            "decision_evidence": evidence,
            "selected_investigation_context": selected_context,
            "exact_sku_investigation": sku_evidence,
            "exact_sku_source_errors": sku_evidence_errors,
        }

        settings = get_settings()
        answer = (
            f"I retrieved {sum(len(v) for v in datasets.values())} rows across the connected retail datasets. "
            f"The campaign plan contains {campaign_analysis['campaign_count']} campaigns; "
            f"{campaign_analysis['at_risk_campaign_count']} currently have risk flags based on the available snapshot. "
            "Ask me for a specific investigation or request a detailed risk report."
        )
        provider_name, model_name = "deterministic", "retail-evidence-summary"
        is_mock = False
        llm_active = bool(settings.llm_configured and settings.llm_enabled)

        if llm_active:
            gateway = self.llm_gateway or LLMGateway(settings=settings)
            if intent == "report":
                format_instructions = (
                    "Produce a comprehensive management report with: Executive Summary; KPI/Risk Snapshot; "
                    "Critical Findings by campaign/SKU/store; Root-Cause Analysis; Urgent Work Plan "
                    "(priority, action, accountable function, due trigger, closure evidence); "
                    "Recommendations and alternatives; Financial Impact with formulas and assumptions; "
                    "Monitoring Plan; Data Limitations and Confidence. Use detailed Markdown headings, "
                    "tables and bullets. Include charts_data interpretation but do not invent charts or values."
                )
            elif intent == "analysis":
                format_instructions = (
                    "Perform a deep investigation. Start with a direct conclusion, then show relevant findings, "
                    "evidence by campaign/SKU/store/PO, calculations, likely root causes, business implications, "
                    "recommended next actions and missing evidence. Use a concise table when useful. Do not force "
                    "the full executive report template unless the user explicitly requests a report."
                )
            else:
                format_instructions = (
                    "Answer the exact question conversationally and directly. Use relevant evidence only. "
                    "Do not generate a report unless explicitly requested. If the question is a follow-up, use "
                    "the conversation history to resolve references such as 'that campaign' or 'the second one'."
                )

            system_prompt = (
                "You are Retail Nexus AI, an expert retail business analyst and natural-language data assistant. "
                "You can explain, investigate and synthesize evidence across campaigns, inventory, procurement, "
                "products, stores, sales and historical promotions.\n\n"
                "NON-NEGOTIABLE EVIDENCE RULES:\n"
                "1. Treat the JSON evidence as the only source of facts. Never invent record IDs, quantities, dates, "
                "revenue, margin, owners, actions already taken or outcomes.\n"
                "2. Clearly distinguish FACT, CALCULATION, INTERPRETATION and RECOMMENDATION.\n"
                "3. Inventory snapshots are not live. Always state the supplied as-of date. Incoming/open POs are "
                "not on-hand stock; count stock as replenished only when receipt is confirmed.\n"
                "4. A campaign risk flag is a screening signal, not proof of a stockout. Explain which exact rule "
                "triggered it and mention missing matches or stale evidence.\n"
                "5. Never claim a risk is resolved without newer stock/receipt evidence. For ended campaigns, "
                "distinguish completed campaign dates from unresolved risk evidence.\n"
                "6. Calculate financial impact only from compatible supplied values and show the formula. If data "
                "does not support it, say 'Not quantifiable from the available data'.\n"
                "7. Do not state that you queried a table if its read failed. Report missing tables explicitly.\n"
                "8. Never claim to execute changes. Recommendations require human approval.\n"
                "9. Use natural professional language. Avoid repetitive boilerplate and generic filler.\\n"
                "10. For an explicit SKU in the question, prioritize exact_sku_investigation records from the Bronze simulator sources. "
                "These targeted exact-SKU rows supplement aggregate Gold previews. If exact_sku_investigation contains records, "
                "NEVER claim that the SKU is absent merely because an aggregate Gold table has no matching row.\\n"
                "11. Report each source separately: zero rows means no matching row was returned by that source; a source error "
                "means it could not be verified. Never claim all domains were checked if a source errored.\\n\\n"
                f"RESPONSE MODE: {intent.upper()}\n{format_instructions}"
            )
            user_prompt = (
                f"USER QUESTION:\n{question}\n\n"
                f"RECENT CONVERSATION:\n{json.dumps(conversation, ensure_ascii=False, default=str)}\n\n"
                f"VERIFIED RETAIL DATA (JSON):\n{json.dumps(compact_data, ensure_ascii=False, default=str)}"
            )
            response = gateway.generate(LLMRequest(
                task=f"retail_copilot_{intent}",
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                context=compact_data,
                max_output_tokens=settings.llm_max_output_tokens,
            ))
            answer = response.content or answer
            provider_name, model_name = response.provider, response.model
            is_mock = bool(response.metadata.get("is_mock", False))

        targeted_counts = (sku_evidence or {}).get("record_counts", {})
        combined_counts = {k: len(v) for k, v in datasets.items()}
        combined_counts.update({f"sku_{k}": int(v) for k, v in targeted_counts.items()})
        total_records = sum(combined_counts.values())
        return {
            "answer": answer,
            "provider": provider_name,
            "model": model_name,
            "is_mock": is_mock,
            "intent": intent,
            "data_source": "retail_nexus.demo_gold + retail_nexus.bronze SKU-scoped simulator evidence + gold.sim_decision_feed",
            "records_retrieved": total_records,
            "dataset_total_records": total_records,
            "table_record_counts": combined_counts,
            "table_read_errors": {
                **dataset_errors,
                **{f"sku_{k}": v for k, v in sku_evidence_errors.items()},
                **({"decision_feed": decision_errors} if decision_errors else {}),
            },
            "evidence": evidence,
            "charts": self._chart_data(campaign_analysis, decisions, business_metrics),
            "campaign_analysis": campaign_analysis,
            "guardrails": [
                "Charts and campaign risk counts are calculated from retrieved Databricks records, not invented by the LLM.",
                "Inventory evidence carries its source snapshot date and is not represented as live data.",
                "Open purchase orders are not treated as received stock.",
                "Recommendations are decision support; human approval is required.",
            ],
        }
