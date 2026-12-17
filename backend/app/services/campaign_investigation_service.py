from __future__ import annotations

import json
import re
from datetime import date, datetime, timezone
from typing import Any

from backend.app.data_access.catalog_repository import CatalogRepository
from backend.app.llm.contracts import LLMRequest
from backend.app.llm.gateway import LLMGateway


class CampaignInvestigationService:
    """Campaign-scoped evidence collection, specialist analysis and Claude synthesis."""

    def __init__(self, repository: CatalogRepository | None = None, llm_gateway: LLMGateway | None = None):
        self.repository = repository or CatalogRepository()
        self.llm_gateway = llm_gateway or LLMGateway()

    def _rows(self, schema: str, table: str, column: str, value: str, limit: int = 1000):
        return self.repository.get_table_rows_by_column(schema, table, column, value, limit)

    @staticmethod
    def _num(row: dict[str, Any] | None, key: str):
        if not row or row.get(key) is None:
            return None
        try:
            return float(row[key])
        except (TypeError, ValueError):
            return None


    @staticmethod
    def _scope_identifier(row: dict[str, Any]) -> str | None:
        """Return the primary SKU identifier, preferring an explicit SKU over product IDs."""
        for key in ("sku_id", "sku", "product_sku", "item_sku", "product_id"):
            value = row.get(key)
            if value is not None and str(value).strip():
                return str(value).strip()
        return None

    @classmethod
    def _validate_rows_scope(
        cls, rows: list[dict[str, Any]], sku: str, store: str, source: str
    ) -> list[dict[str, Any]]:
        """Fail closed if a warehouse adapter returns evidence outside the campaign scope."""
        mismatches = []
        for row in rows:
            row_sku = cls._scope_identifier(row)
            row_store = next(
                (str(row[k]).strip() for k in ("store_id", "store_code", "location_id")
                 if row.get(k) is not None and str(row[k]).strip()),
                None,
            )
            if not row_sku or row_sku.casefold() != sku.casefold():
                mismatches.append({"source": source, "sku": row_sku, "store": row_store})
                continue
            if not row_store or row_store.casefold() != store.casefold():
                mismatches.append({"source": source, "sku": row_sku, "store": row_store})
        if mismatches:
            sample = mismatches[:3]
            raise ValueError(
                f"Campaign evidence scope validation failed for {source}: "
                f"expected SKU {sku} at store {store}; mismatched or unverified rows: {sample}"
            )
        return rows

    @staticmethod
    def _latest_inventory_row(rows: list[dict[str, Any]]) -> dict[str, Any]:
        """Select the latest dated inventory snapshot; never take an arbitrary first row."""
        if len(rows) <= 1:
            return rows[0] if rows else {}
        date_keys = (
            "snapshot_date", "inventory_snapshot_date", "inventory_date",
            "snapshot_at", "updated_at", "created_at",
        )
        dated = []
        for row in rows:
            raw = next((row.get(key) for key in date_keys if row.get(key) is not None), None)
            if raw is None:
                continue
            try:
                parsed = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
            except ValueError:
                try:
                    parsed = datetime.combine(date.fromisoformat(str(raw)[:10]), datetime.min.time())
                except ValueError:
                    continue
            dated.append((parsed, row))
        if not dated:
            raise ValueError(
                "Multiple inventory rows were returned for the selected SKU/store without "
                "a usable snapshot date; refusing to choose an arbitrary stock value."
            )
        latest_date = max(item[0] for item in dated)
        latest_rows = [row for stamp, row in dated if stamp == latest_date]
        if len(latest_rows) > 1:
            stock_values = {str(row.get("stock_quantity")) for row in latest_rows}
            demand_values = {str(row.get("avg_daily_units_28d")) for row in latest_rows}
            if len(stock_values) > 1 or len(demand_values) > 1:
                raise ValueError(
                    "Conflicting inventory values exist for the latest SKU/store snapshot; "
                    "human data verification is required before AI synthesis."
                )
        return latest_rows[0]

    @staticmethod
    def _parse_model_json(content: Any) -> dict[str, Any] | None:
        """Parse a JSON object from Claude output, including fenced or prefixed text."""
        if isinstance(content, dict):
            return content
        if not isinstance(content, str) or not content.strip():
            return None

        text = content.strip()
        # Remove common Markdown JSON fences without assuming they are present.
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text).strip()

        decoder = json.JSONDecoder()
        # Claude may occasionally add a short preamble. Decode from the first
        # valid JSON object rather than requiring the entire response to be JSON.
        for index, char in enumerate(text):
            if char != "{":
                continue
            try:
                value, _end = decoder.raw_decode(text[index:])
            except json.JSONDecodeError:
                continue
            if isinstance(value, dict):
                return value
        return None

    @staticmethod
    def _fallback_analysis(evidence: dict[str, Any], reason: str) -> dict[str, Any]:
        """Preserve specialist evidence and provide a transparent fallback if Claude is truncated."""
        inv = evidence.get("inventory") or {}
        calc = evidence.get("calculated_scenario") or {}
        po = evidence.get("purchase_order_summary") or {}
        projected = calc.get("projected_stock_after_baseline_and_campaign")
        stock = inv.get("stock_quantity")
        overdue_count = int(po.get("overdue_po_count") or 0)
        if projected is None or stock is None:
            priority = "MEDIUM"
            action = "Verify the latest store inventory and supplier delivery commitments before approving this campaign."
            cause = "The available inventory evidence is insufficient to calculate reliable post-campaign stock."
        elif float(projected) < 0:
            priority = "HIGH"
            action = "Reduce the planned campaign quantity or postpone the launch until confirmed replenishment covers the projected stock shortfall."
            cause = f"Recorded stock is {stock} units; the scenario projects {abs(float(projected)):g} units below zero after baseline and planned campaign demand."
        elif overdue_count:
            priority = "MEDIUM"
            action = "Confirm the delivery date and receipt of outstanding delayed purchase orders before final campaign approval."
            cause = f"The scenario projects {float(projected):g} units remaining, but {overdue_count} delayed outstanding purchase-order record(s) remain unreceived."
        else:
            priority = "LOW"
            action = "Refresh the inventory snapshot and confirm the planned campaign quantity with the store before approval."
            cause = f"The available scenario projects {float(projected):g} units after baseline and campaign demand; revalidate the snapshot before launch."
        return {
            "priority": priority,
            "root_cause": cause,
            "business_impact": "This is an estimate based on recorded inventory, historical average demand and planned campaign quantity; it is not realized revenue or a guaranteed loss.",
            "what_happens_if_no_action": "The campaign may proceed without resolving the identified stock or supplier uncertainty. Actual sales impact cannot be confirmed from the available snapshot alone.",
            "recommended_action": action,
            "prevention_plan": [
                "Refresh the store's current on-hand inventory before approval.",
                "Confirm outstanding purchase-order quantities and supplier delivery dates.",
                "Recalculate campaign demand and projected stock before committing the promotion.",
            ],
            "alternatives": [
                "Reduce planned campaign quantity and recalculate the stock scenario.",
                "Reschedule the campaign if replenishment cannot be confirmed in time.",
            ],
            "synthesis_note": reason,
            "recommendation_source": "RULE_BASED_EVIDENCE_FALLBACK",
        }

    def investigate(self, campaign_id: str) -> dict[str, Any]:
        if not campaign_id or len(campaign_id) > 128:
            raise ValueError("A valid campaign_id is required.")
        plans = self._rows("demo_gold", "marketing_campaign_plan_sim", "campaign_id", campaign_id, 5)
        if not plans:
            raise LookupError(f"Campaign {campaign_id} was not found in marketing_campaign_plan_sim.")
        campaign = plans[0]
        # Campaign planning stores the SKU and product-master key separately.
        # Inventory/sales/PO facts must use sku_id; product_id is only for product attributes.
        sku = str(campaign.get("sku_id") or campaign.get("sku") or campaign.get("product_id") or "").strip()
        product_id = str(campaign.get("product_id") or "").strip()
        store = str(campaign.get("store_id") or "").strip()
        if not sku or not store:
            raise ValueError("Campaign is missing product_id or store_id; investigation cannot safely continue.")

        products = self._rows("bronze", "sim_products", "product_id", product_id or sku, 10)
        inventory = self.repository.get_simulator_rows("bronze", "sim_inventory", sku, store, 1000)
        sales = self.repository.get_simulator_rows("bronze", "sim_sales_daily", sku, store, 1000)
        purchase_orders = self.repository.get_simulator_rows("bronze", "sim_purchase_orders", sku, store, 1000)

        # Independently verify every returned record before any specialist or LLM sees it.
        # This catches adapters/views that accidentally match a different product/store.
        inventory = self._validate_rows_scope(inventory, sku, store, "bronze.sim_inventory")
        sales = self._validate_rows_scope(sales, sku, store, "bronze.sim_sales_daily")
        purchase_orders = self._validate_rows_scope(
            purchase_orders, sku, store, "bronze.sim_purchase_orders"
        )
        product = products[0] if products else {}
        inv = self._latest_inventory_row(inventory)

        # Summarize only observed rows; never infer a forecast or availability from missing records.
        sales_units = sum(self._num(r, "units_sold") or 0 for r in sales)
        sales_revenue = sum(self._num(r, "total_revenue") or 0 for r in sales)
        sales_gross_profit = sum(self._num(r, "gross_profit") or 0 for r in sales)
        outstanding_pos = [r for r in purchase_orders if (self._num(r, "outstanding_quantity") or 0) > 0]
        overdue_pos = [r for r in outstanding_pos if str(r.get("order_status", "")).upper() in {"DELAYED", "OVERDUE"}]
        outstanding_qty = sum(self._num(r, "outstanding_quantity") or 0 for r in outstanding_pos)
        planned_qty = self._num(campaign, "planned_quantity")
        daily_demand = self._num(inv, "avg_daily_units_28d")
        stock = self._num(inv, "stock_quantity")
        duration = None
        try:
            start = date.fromisoformat(str(campaign.get("planned_start_date"))[:10])
            end = date.fromisoformat(str(campaign.get("planned_end_date"))[:10])
            duration = (end - start).days + 1
        except (TypeError, ValueError):
            pass
        baseline_demand = daily_demand * duration if daily_demand is not None and duration else None
        projected_stock = stock - baseline_demand - planned_qty if stock is not None and baseline_demand is not None and planned_qty is not None else None
        price = self._num(product, "selling_price") or self._num(inv, "selling_price")
        cost = self._num(product, "unit_cost") or self._num(inv, "unit_cost")
        discount = self._num(campaign, "planned_discount_pct")
        discounted_price = price * (1 - discount / 100) if price is not None and discount is not None else None
        campaign_revenue = discounted_price * planned_qty if discounted_price is not None and planned_qty is not None else None
        campaign_gp = (discounted_price - cost) * planned_qty if discounted_price is not None and cost is not None and planned_qty is not None else None

        # Keep full evidence available to the UI/API, but send only compact summaries to Claude.
        # Large raw PO arrays and long sales histories increase latency and token cost without
        # improving the decision; representative PO rows retain traceable context.
        po_examples = [{k: r.get(k) for k in ("po_id", "supplier_name", "expected_delivery_date", "order_status", "outstanding_quantity", "delay_days", "snapshot_date")} for r in outstanding_pos[:5]]
        # Explicitly surface contradictions between product-master and inventory economics.
        economic_conflicts = []
        for field in ("selling_price", "unit_cost"):
            master_value = self._num(product, field)
            inventory_value = self._num(inv, field)
            if (master_value is not None and inventory_value is not None
                    and abs(master_value - inventory_value) > 0.01):
                economic_conflicts.append({
                    "field": field,
                    "product_master_value": master_value,
                    "inventory_value": inventory_value,
                    "resolution": "UNRESOLVED_REQUIRES_HUMAN_VERIFICATION",
                })
        if economic_conflicts:
            raise ValueError(
                "Cross-source conflict detected between product master and inventory economics; "
                "Claude synthesis is blocked until the source values are verified."
            )

        evidence = {
            "campaign": campaign, "product": product, "inventory": inv,
            "conflict_resolution": {
                "status": "NO_UNRESOLVED_CONFLICTS",
                "checks_performed": [
                    "Campaign SKU/store scope validated against every inventory, sales and PO row.",
                    "Latest inventory snapshot selected by source snapshot date.",
                    "Product-master price and unit cost compared with inventory economics when both are supplied.",
                ],
                "unresolved_conflicts": [],
                "resolution_policy": "Reject mismatched evidence and require human verification; never use majority voting.",
            },
            "evidence_classification": {
                "observed_facts": [
                    "Selected campaign identifiers and planned terms from the campaign record.",
                    "Recorded on-hand inventory and its source snapshot date.",
                    "Returned SKU/store-matched historical sales and purchase-order records.",
                    "Product-master price and unit cost where supplied.",
                ],
                "calculated_estimates": [
                    "Baseline demand over campaign duration.",
                    "Projected stock after baseline demand and planned campaign quantity.",
                    "Campaign revenue and gross profit if all planned units sell at the planned discounted price.",
                ],
                "assumptions": [
                    "Planned campaign quantity is treated as additional to baseline demand for this scenario.",
                    "Historical average daily demand is used as a baseline, not as a demand forecast.",
                ],
                "unavailable": [
                    "Guaranteed future demand, realized revenue, guaranteed savings, and unconfirmed supplier receipts.",
                ],
            },
            "selected_scope": {"campaign_id": campaign_id, "sku_id": sku,
                               "product_id": product_id or None, "store_id": store},
            "scope_validation": {
                "status": "PASSED",
                "selected_sku": sku,
                "selected_store": store,
                "inventory_rows_checked": len(inventory),
                "sales_rows_checked": len(sales),
                "purchase_order_rows_checked": len(purchase_orders),
                "inventory_snapshot_date": next(
                    (inv.get(key) for key in ("snapshot_date", "inventory_snapshot_date", "inventory_date", "snapshot_at")
                     if inv.get(key) is not None),
                    None,
                ),
            },
            "sales_summary": {"rows_returned": len(sales), "observed_units": sales_units, "observed_revenue": sales_revenue, "observed_gross_profit": sales_gross_profit},
            "purchase_order_summary": {"rows_returned": len(purchase_orders), "outstanding_po_count": len(outstanding_pos), "overdue_po_count": len(overdue_pos), "outstanding_units": outstanding_qty, "overdue_po_rows": po_examples},
            "calculated_scenario": {"campaign_days": duration, "baseline_demand_units": baseline_demand, "projected_stock_after_baseline_and_campaign": projected_stock, "regular_price": price, "unit_cost": cost, "discounted_price": discounted_price, "campaign_revenue_if_all_planned_units_sell": campaign_revenue, "campaign_gross_profit_if_all_planned_units_sell": campaign_gp},
            "data_limitations": ["Inventory and sales rows reflect their recorded snapshot/history, not guaranteed future availability.", "Campaign quantity is treated as additional to baseline demand only for this scenario calculation; actual incremental demand uplift is not established.", "Supplier delivery commitments must be checked against their expected dates and the campaign dates.", "Missing data is not imputed."],
        }

        findings = self._specialist_findings(campaign, inv, product, sales, purchase_orders, evidence)
        llm_evidence = {
            "campaign": evidence["campaign"], "product": evidence["product"],
            "inventory": evidence["inventory"], "sales_summary": evidence["sales_summary"],
            "purchase_order_summary": evidence["purchase_order_summary"],
            "calculated_scenario": evidence["calculated_scenario"],
            "conflict_resolution": evidence["conflict_resolution"],
            "evidence_classification": evidence["evidence_classification"],
            "data_limitations": evidence["data_limitations"],
        }
        request = LLMRequest(
            task="campaign_root_cause_investigation",
            system_prompt=(
                "You are Retail Nexus AI powered by Claude. Investigate only the supplied evidence. "
                "Distinguish observed facts from hypotheses. Never invent demand uplift, current stock, "
                "delivery promises, savings, or store-transfer availability. If evidence is stale or incomplete, "
                "make verification the first action. Return compact JSON only."
            ),
            user_prompt=(
                "Return ONLY one compact JSON object with exact keys: priority, root_cause, business_impact, "
                "what_happens_if_no_action, recommended_action, prevention_plan (max 3 short strings), "
                "alternatives (max 2 short strings). Keep under 350 words. Quantify only supplied calculations.\\n"
                + json.dumps({"evidence": llm_evidence, "specialist_findings": findings}, default=str, separators=(",", ":"))
            ),
            context={"campaign_id": campaign_id, "sku": sku, "store_id": store},
            # The previous 1,400-token cap truncated the multi-factor JSON response.
            max_output_tokens=2600,
        )
        llm_response = None
        synthesis_error = None
        try:
            llm_response = self.llm_gateway.generate(request)
            analysis = self._parse_model_json(llm_response.content)
            action = (analysis or {}).get("recommended_action") or (analysis or {}).get("final_recommendation")
            if not isinstance(analysis, dict) or not str(action or "").strip():
                stop_reason = (llm_response.metadata or {}).get("stop_reason", "unknown")
                synthesis_error = f"Claude did not return a complete recommendation (Bedrock stop reason: {stop_reason})."
                analysis = self._fallback_analysis(evidence, synthesis_error)
            else:
                if not analysis.get("recommended_action"):
                    analysis["recommended_action"] = analysis.get("final_recommendation")
                analysis.setdefault("priority", "MEDIUM")
                analysis.setdefault("root_cause", "See the evidence-based specialist findings.")
                analysis.setdefault("business_impact", "Financial impact is limited to the supplied scenario calculations.")
                analysis.setdefault("what_happens_if_no_action", "The identified operational uncertainty may remain unresolved.")
                analysis.setdefault("prevention_plan", ["Refresh inventory and confirm supplier commitments before approval."])
                analysis.setdefault("alternatives", [])
        except Exception as exc:
            synthesis_error = f"Claude synthesis unavailable: {str(exc)[:180]}"
            analysis = self._fallback_analysis(evidence, synthesis_error)

        is_fallback = bool(synthesis_error)
        return {
            "status": "completed_with_fallback" if is_fallback else "completed",
            "campaign_id": campaign_id, "product_id": product_id or None,
            "sku_id": sku, "store_id": store,
            "run_id": f"CAMPAIGN-INVESTIGATION-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S%f')}",
            "execution": {
                "specialist_analysis": "DETERMINISTIC_EVIDENCE_EXTRACTION",
                "reasoning_provider": llm_response.provider if llm_response else "RULE_BASED_FALLBACK",
                "model": llm_response.model if llm_response else None,
                "is_mock": bool(llm_response.metadata.get("is_mock", False)) if llm_response else False,
                "synthesis_status": "FALLBACK_USED" if is_fallback else "CLAUDE_COMPLETED",
                "synthesis_note": synthesis_error,
                "usage": llm_response.usage if llm_response else {},
                "stop_reason": (llm_response.metadata or {}).get("stop_reason") if llm_response else None,
            },
            "agent_findings": findings, "evidence": evidence, "ai_investigation": analysis,
            "requires_human_approval": True,
        }

    @staticmethod
    def _specialist_findings(campaign, inventory, product, sales, pos, evidence):
        stock = inventory.get("stock_quantity")
        coverage = inventory.get("coverage_days")
        daily = inventory.get("avg_daily_units_28d")
        outstanding = [r for r in pos if float(r.get("outstanding_quantity") or 0) > 0]
        delayed = [r for r in outstanding if str(r.get("order_status", "")).upper() in {"DELAYED", "OVERDUE"}]
        margin = None
        price = float(product.get("selling_price") or inventory.get("selling_price") or 0)
        cost = float(product.get("unit_cost") or inventory.get("unit_cost") or 0)
        if price:
            margin = (price - cost) / price * 100
        calc = evidence["calculated_scenario"]
        return [
            {"agent_id":"INVENTORY_INTELLIGENCE","agent_name":"Inventory Intelligence Agent","observations":[f"Recorded stock: {stock if stock is not None else 'unavailable'}",f"Recorded coverage days: {coverage if coverage is not None else 'unavailable'}",f"Average daily units (28d): {daily if daily is not None else 'unavailable'}",f"Scenario projected stock: {calc['projected_stock_after_baseline_and_campaign'] if calc['projected_stock_after_baseline_and_campaign'] is not None else 'not calculable'}"],"evidence_source":"bronze.sim_inventory"},
            {"agent_id":"SUPPLY_CHAIN_EXCEPTION","agent_name":"Supply Chain Exception Agent","observations":[f"PO rows reviewed: {len(pos)}",f"Outstanding PO rows: {len(outstanding)}",f"Delayed outstanding PO rows: {len(delayed)}",f"Outstanding units: {sum(float(r.get('outstanding_quantity') or 0) for r in outstanding)}"],"evidence_source":"bronze.sim_purchase_orders"},
            {"agent_id":"REVENUE_MARGIN_RECOVERY","agent_name":"Revenue & Margin Recovery Agent","observations":[f"Historical sales rows reviewed: {len(sales)}",f"Historical revenue observed: {evidence['sales_summary']['observed_revenue']}",f"Unit gross margin at regular price: {margin if margin is not None else 'not calculable'}%",f"Campaign gross profit scenario: {calc['campaign_gross_profit_if_all_planned_units_sell']}"],"evidence_source":"bronze.sim_sales_daily + bronze.sim_products"},
            {"agent_id":"PRICING_MARKDOWN","agent_name":"Pricing & Markdown Agent","observations":[f"Planned discount: {campaign.get('planned_discount_pct')}%",f"Regular price: {calc['regular_price']}",f"Discounted price: {calc['discounted_price']}","No price-elasticity evidence was supplied; incremental demand response is unknown."],"evidence_source":"demo_gold.marketing_campaign_plan_sim + bronze.sim_products"},
            {"agent_id":"ROOT_CAUSE_ANALYSIS","agent_name":"Root-Cause Analysis Agent","observations":["Potential stock pressure is evaluated from recorded stock, baseline demand and planned campaign quantity.","Supplier delay is considered only for PO rows with outstanding quantity and delayed status.","These are contributing signals, not proof of a single causal chain."],"evidence_source":"Cross-functional joined evidence"},
            {"agent_id":"DECISION_ORCHESTRATION","agent_name":"Decision & Orchestration Agent","observations":["Compare campaign postponement, quantity reduction, discount adjustment, store transfer and replenishment only after checking feasibility.","No operational action is executed automatically."],"evidence_source":"Specialist evidence synthesis"},
            {"agent_id":"VERIFICATION_LEARNING","agent_name":"Verification & Learning Agent","observations":["Record the approved action, implementation date and post-action stock, sales, revenue and margin.","Expected impact must not be labelled realized until measured."],"evidence_source":"Outcome verification requirements"},
        ]
