from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta, timezone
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
    def _first_number(*values: Any) -> float | None:
        for value in values:
            if value is None or value == "":
                continue
            try:
                return float(value)
            except (TypeError, ValueError):
                continue
        return None

    @staticmethod
    def _row_value(row: dict[str, Any] | None, *keys: str) -> Any:
        if not row:
            return None
        lookup = {str(key).casefold(): value for key, value in row.items()}
        for key in keys:
            value = lookup.get(key.casefold())
            if value is not None and value != "":
                return value
        return None

    @classmethod
    def _row_sku_values(cls, row: dict[str, Any]) -> list[str]:
        """Return all explicit SKU aliases; product_id is only a legacy fallback."""
        dedicated = []
        for key in ("sku_id", "sku", "product_sku", "item_sku"):
            value = cls._row_value(row, key)
            if value is not None:
                dedicated.append(str(value).strip())
        if dedicated:
            return dedicated
        legacy = cls._row_value(row, "product_id")
        return [str(legacy).strip()] if legacy is not None else []

    @classmethod
    def _row_sku(cls, row: dict[str, Any]) -> str:
        values = cls._row_sku_values(row)
        return next((value for value in values if value), "")

    @classmethod
    def _validate_scope(cls, rows: list[dict[str, Any]], sku: str, store: str, source: str) -> list[dict[str, Any]]:
        """Fail closed unless at least one dedicated SKU alias and the store match."""
        mismatches = []
        for row in rows:
            row_skus = cls._row_sku_values(row)
            row_store = cls._row_value(row, "store_id", "store_code", "location_id")
            sku_matches = any(value.casefold() == sku.casefold() for value in row_skus if value)
            store_matches = row_store is not None and str(row_store).strip().casefold() == store.casefold()
            if not sku_matches or not store_matches:
                mismatches.append({
                    "sku_values": row_skus or ["UNVERIFIED"],
                    "store": str(row_store) if row_store is not None else "UNVERIFIED",
                })
        if mismatches:
            raise ValueError(
                f"Campaign evidence scope validation failed for {source}: expected SKU {sku} at store {store}; "
                f"mismatched or unverified rows: {mismatches[:5]}"
            )
        return rows

    @classmethod
    def _latest_inventory(cls, rows: list[dict[str, Any]]) -> tuple[dict[str, Any], str | None]:
        if not rows:
            return {}, None
        date_keys = ("snapshot_date", "inventory_snapshot_date", "inventory_date", "as_of_date", "snapshot_at", "updated_at", "created_at")
        dated = []
        for row in rows:
            raw_date = cls._row_value(row, *date_keys)
            if raw_date is not None:
                dated.append((str(raw_date)[:19], row))
        if not dated:
            if len(rows) > 1:
                raise ValueError("Multiple inventory rows were returned without snapshot dates; a reliable latest stock value cannot be selected.")
            return rows[0], None
        latest_date = max(item[0] for item in dated)
        latest_rows = [row for row_date, row in dated if row_date == latest_date]
        if len(latest_rows) > 1:
            stock_values = {str(cls._row_value(row, "stock_quantity", "on_hand_quantity", "available_stock")) for row in latest_rows}
            demand_values = {str(cls._row_value(row, "avg_daily_units_28d", "average_daily_demand", "avg_daily_demand")) for row in latest_rows}
            if len(stock_values) > 1 or len(demand_values) > 1:
                raise ValueError(f"Conflicting inventory snapshots exist for the selected SKU/store on {latest_date}.")
        return latest_rows[0], latest_date

    @classmethod
    def _store_transfer_options(
        cls,
        rows: list[dict[str, Any]],
        sku: str,
        target_store: str,
        campaign: dict[str, Any],
        campaign_duration: float | None,
        target_shortfall: float | None,
        inventory_snapshot_date: str | None,
        supplier_eta: str | None,
    ) -> dict[str, Any]:
        """Evaluate same-SKU donor stores using explicit stock, demand and transfer timing evidence."""
        try:
            campaign_start = date.fromisoformat(str(cls._row_value(campaign, "planned_start_date", "start_date"))[:10])
        except (TypeError, ValueError):
            campaign_start = None

        supplier_date = None
        try:
            supplier_date = date.fromisoformat(str(supplier_eta)[:10]) if supplier_eta else None
        except ValueError:
            supplier_date = None

        grouped: dict[str, list[dict[str, Any]]] = {}
        for row in rows:
            row_skus = cls._row_sku_values(row)
            if not any(value.casefold() == sku.casefold() for value in row_skus if value):
                continue
            store_value = cls._row_value(row, "store_id", "store_code", "location_id")
            if store_value is None:
                continue
            donor_store = str(store_value).strip()
            if donor_store.casefold() == target_store.casefold():
                continue
            grouped.setdefault(donor_store, []).append(row)

        candidates = []
        for donor_store, donor_rows in grouped.items():
            try:
                donor, donor_snapshot = cls._latest_inventory(donor_rows)
            except ValueError:
                candidates.append({
                    "store_id": donor_store, "status": "CONFLICTING_INVENTORY",
                    "reason": "Conflicting latest inventory snapshots; donor stock cannot be verified.",
                })
                continue

            stock = cls._first_number(cls._row_value(donor, "available_stock", "available_quantity", "stock_quantity", "on_hand_quantity"))
            daily = cls._first_number(cls._row_value(donor, "avg_daily_units_28d", "average_daily_demand", "avg_daily_demand", "store_demand_units", "demand_units"))
            safety_value = cls._first_number(cls._row_value(donor, "safety_stock", "minimum_stock", "reorder_level"))
            safety = max(0.0, safety_value or 0.0)
            lead_days = cls._first_number(cls._row_value(donor, "transfer_lead_time_days", "inter_store_lead_time_days", "transfer_days"))
            transfer_eta_raw = cls._row_value(donor, "transfer_eta", "transfer_eta_date", "expected_transfer_date")
            transfer_eta = None
            try:
                if transfer_eta_raw:
                    transfer_eta = date.fromisoformat(str(transfer_eta_raw)[:10])
            except ValueError:
                transfer_eta = None
            if transfer_eta is None and lead_days is not None and donor_snapshot:
                try:
                    transfer_eta = date.fromisoformat(str(donor_snapshot)[:10]) + timedelta(days=int(lead_days))
                except (TypeError, ValueError):
                    transfer_eta = None

            donor_baseline = daily * campaign_duration if daily is not None and campaign_duration is not None else None
            surplus = max(0.0, stock - donor_baseline - safety) if stock is not None and donor_baseline is not None else None
            transfer_capacity = cls._first_number(cls._row_value(donor, "transfer_capacity_units", "max_transfer_units"))
            if surplus is not None and transfer_capacity is not None:
                surplus = min(surplus, max(0.0, transfer_capacity))
            distance = cls._first_number(cls._row_value(donor, "distance_km", "distance_from_target_km"))
            store_name = cls._row_value(donor, "store_name", "location_name")

            status = "UNVERIFIED"
            reason = "Donor stock, own demand, or transfer timing is missing."
            transferable = min(surplus, target_shortfall) if surplus is not None and target_shortfall is not None else None
            donor_snapshot_day = None
            target_snapshot_day = None
            try:
                donor_snapshot_day = date.fromisoformat(str(donor_snapshot)[:10]) if donor_snapshot else None
                target_snapshot_day = date.fromisoformat(str(inventory_snapshot_date)[:10]) if inventory_snapshot_date else None
            except ValueError:
                pass
            if donor_snapshot_day is None:
                status, reason = "SNAPSHOT_DATE_NOT_SUPPLIED", "Donor inventory has no dated snapshot; stock freshness cannot be verified."
            elif target_snapshot_day and donor_snapshot_day < target_snapshot_day:
                status, reason = "STALE_DONOR_SNAPSHOT", "Donor inventory snapshot is older than the selected store's validated snapshot."
            elif stock is not None and daily is not None and surplus is not None and surplus <= 0:
                status, reason = "NO_SURPLUS", "Donor stock is required for that store's own campaign-period demand or safety stock."
            elif surplus is not None and surplus > 0 and transfer_eta is None:
                status, reason = "ETA_NOT_SUPPLIED", "Potential surplus exists, but no transfer lead time or ETA is recorded."
            elif transfer_eta is not None and campaign_start is not None and transfer_eta > campaign_start:
                status, reason = "TOO_LATE", "Recorded transfer ETA is after the campaign start date."
            elif surplus is not None and surplus > 0 and transfer_eta is not None and campaign_start is not None:
                status, reason = "FEASIBLE_CANDIDATE", "Dated donor surplus and recorded transfer ETA indicate stock could arrive by campaign start; confirm physically and approve transfer."
            candidates.append({
                "store_id": donor_store, "store_name": store_name,
                "snapshot_date": donor_snapshot, "on_hand_units": stock,
                "average_daily_demand_units": daily, "campaign_period_demand_units": donor_baseline,
                "safety_stock_units": safety, "verified_surplus_units": surplus,
                "recommended_transfer_units": transferable, "transfer_lead_time_days": lead_days,
                "transfer_eta": transfer_eta.isoformat() if transfer_eta else None,
                "distance_km": distance, "status": status, "reason": reason,
            })

        candidates.sort(key=lambda item: (
            0 if item["status"] == "FEASIBLE_CANDIDATE" else 1,
            -(item.get("recommended_transfer_units") or 0),
            item["store_id"],
        ))
        feasible = [item for item in candidates if item["status"] == "FEASIBLE_CANDIDATE" and (item.get("recommended_transfer_units") or 0) > 0]
        best = feasible[0] if feasible else None
        return {
            "same_sku": sku, "target_store_id": target_store,
            "stores_reviewed": len(grouped), "candidate_stores": candidates,
            "best_feasible_candidate": best,
            "status": "FEASIBLE_CANDIDATE_FOUND" if best else "NO_VERIFIED_FEASIBLE_TRANSFER",
            "supplier_eta": supplier_eta,
            "supplier_eta_comparison": (
                "TRANSFER_BEFORE_SUPPLIER" if best and supplier_date and date.fromisoformat(best["transfer_eta"]) < supplier_date
                else "SUPPLIER_ETA_STALE_OR_NOT_COMPARABLE" if supplier_date and inventory_snapshot_date and supplier_date < date.fromisoformat(str(inventory_snapshot_date)[:10])
                else "NOT_COMPARABLE"
            ),
            "note": "A candidate is not a confirmed transfer. Physical stock, donor-store demand, logistics ETA, transfer cost and approval must be verified before execution.",
        }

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
        overdue_count = int(po.get("delayed_po_count") or po.get("overdue_po_count") or 0)
        reconciliation = evidence.get("calculation_reconciliation") or {}
        if reconciliation.get("status") == "MISMATCH":
            priority = "HIGH"
            action = "Place the campaign decision on hold and reconcile the conflicting Gold projection against the validated SKU/store inventory calculation before approving or simulating an action."
            cause = (
                f"The stored projection ({reconciliation.get('reported_projected_stock_units')} units) "
                f"does not match the recalculated projection ({reconciliation.get('recalculated_projected_stock_units')} units)."
            )
        elif projected is None or stock is None:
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
            "business_impact": "The campaign decision should remain on hold until evidence is reconciled. Any revenue or margin impact is a scenario estimate, not realized loss or guaranteed savings.",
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
        try:
            campaign_risk_rows = self._rows("demo_gold", "campaign_risk_analysis", "campaign_id", campaign_id, 5)
        except Exception:
            campaign_risk_rows = []
        campaign_risk = campaign_risk_rows[0] if campaign_risk_rows else {}
        # product_id is the product-master key; sku_id is the sellable operational SKU.
        product_id = str(campaign.get("product_id") or "").strip()
        sku = str(campaign.get("sku_id") or campaign.get("sku") or product_id).strip()
        store = str(campaign.get("store_id") or "").strip()
        if not sku or not store:
            raise ValueError("Campaign is missing sku_id (or legacy product_id) or store_id; investigation cannot safely continue.")

        products = self._rows("bronze", "sim_products", "product_id", product_id or sku, 10)
        inventory_rows = self.repository.get_simulator_rows("bronze", "sim_inventory", sku, store, 1000)
        # A transfer assessment must inspect the same sellable SKU across every store.
        # This second read is SKU-scoped but intentionally not target-store-scoped.
        network_inventory_error = None
        try:
            network_inventory_rows = self.repository.get_simulator_rows("bronze", "sim_inventory", sku, None, 1000)
        except Exception as exc:
            # Network transfer analysis is an enhancement, not a reason to break
            # the existing selected-store campaign investigation.
            network_inventory_rows = []
            network_inventory_error = str(exc)[:240]
        sales = self.repository.get_simulator_rows("bronze", "sim_sales_daily", sku, store, 1000)
        purchase_orders = self.repository.get_simulator_rows("bronze", "sim_purchase_orders", sku, store, 1000)

        # Validate every operational record before any agent or LLM can consume it.
        self._validate_scope(inventory_rows, sku, store, "bronze.sim_inventory")
        self._validate_scope(sales, sku, store, "bronze.sim_sales_daily")
        self._validate_scope(purchase_orders, sku, store, "bronze.sim_purchase_orders")
        inv, inventory_snapshot_date = self._latest_inventory(inventory_rows)
        product = products[0] if products else {}

        sales_units = sum(self._num(r, "units_sold") or 0 for r in sales)
        sales_revenue = sum(self._num(r, "total_revenue") or 0 for r in sales)
        sales_gross_profit = sum(self._num(r, "gross_profit") or 0 for r in sales)

        outstanding_pos = [
            row for row in purchase_orders
            if (self._first_number(self._row_value(row, "outstanding_quantity", "open_quantity", "remaining_quantity")) or 0) > 0
        ]
        delayed_pos = [
            row for row in outstanding_pos
            if str(self._row_value(row, "order_status", "status", "delivery_status") or "").strip().upper()
            in {"DELAYED", "OVERDUE", "LATE"}
        ]
        outstanding_qty = sum(
            self._first_number(self._row_value(row, "outstanding_quantity", "open_quantity", "remaining_quantity")) or 0
            for row in outstanding_pos
        )
        delayed_qty = sum(
            self._first_number(self._row_value(row, "outstanding_quantity", "open_quantity", "remaining_quantity")) or 0
            for row in delayed_pos
        )

        planned_qty = self._first_number(self._row_value(campaign, "planned_quantity", "planned_units", "campaign_quantity"))
        daily_demand = self._first_number(self._row_value(inv, "avg_daily_units_28d", "average_daily_demand", "avg_daily_demand"))
        stock = self._first_number(self._row_value(inv, "stock_quantity", "on_hand_quantity", "available_stock"))
        duration = None
        try:
            start_date = date.fromisoformat(str(self._row_value(campaign, "planned_start_date", "start_date"))[:10])
            end_date = date.fromisoformat(str(self._row_value(campaign, "planned_end_date", "end_date"))[:10])
            duration = (end_date - start_date).days + 1
            if duration <= 0:
                duration = None
        except (TypeError, ValueError):
            pass

        baseline_demand = daily_demand * duration if daily_demand is not None and duration is not None else None
        required_stock = baseline_demand + planned_qty if baseline_demand is not None and planned_qty is not None else None
        projected_stock = stock - required_stock if stock is not None and required_stock is not None else None
        stock_shortfall = max(0.0, -projected_stock) if projected_stock is not None else None

        price = self._first_number(self._row_value(product, "selling_price"), self._row_value(inv, "selling_price"))
        cost = self._first_number(self._row_value(product, "unit_cost"), self._row_value(inv, "unit_cost"))
        discount = self._first_number(self._row_value(campaign, "planned_discount_pct", "discount_pct"))
        if discount is not None and not 0 <= discount <= 100:
            raise ValueError(f"Campaign discount must be between 0 and 100; received {discount}.")
        discounted_price = price * (1 - discount / 100) if price is not None and discount is not None else None
        campaign_revenue = discounted_price * planned_qty if discounted_price is not None and planned_qty is not None else None
        campaign_gp = (discounted_price - cost) * planned_qty if discounted_price is not None and cost is not None and planned_qty is not None else None

        # The Gold campaign record may contain a precomputed projected-stock value.
        # Compare it with the independently recalculated Bronze evidence; never silently prefer it.
        reported_projected = self._first_number(
            self._row_value(campaign_risk, "projected_stock_with_campaign", "projected_stock_after_baseline_and_campaign", "projected_stock_after_campaign", "projected_stock", "projected_inventory"),
            self._row_value(campaign, "projected_stock_with_campaign", "projected_stock_after_baseline_and_campaign", "projected_stock_after_campaign", "projected_stock", "projected_inventory"),
        )
        reported_stock = self._first_number(self._row_value(campaign_risk, "stock_quantity", "on_hand_quantity", "available_stock"))
        reported_delayed_units = self._first_number(self._row_value(campaign_risk, "overdue_quantity", "delayed_outstanding_units", "overdue_units"))
        reported_delayed_count = self._first_number(self._row_value(campaign_risk, "overdue_po_count", "delayed_po_count", "overdue_pos"))
        projected_delta = reported_projected - projected_stock if reported_projected is not None and projected_stock is not None else None
        stock_delta = reported_stock - stock if reported_stock is not None and stock is not None else None
        delayed_units_delta = reported_delayed_units - delayed_qty if reported_delayed_units is not None else None
        delayed_count_delta = reported_delayed_count - len(delayed_pos) if reported_delayed_count is not None else None
        mismatch_fields = []
        if projected_delta is not None and abs(projected_delta) > 0.01:
            mismatch_fields.append("projected_stock")
        if stock_delta is not None and abs(stock_delta) > 0.01:
            mismatch_fields.append("on_hand_stock")
        if delayed_units_delta is not None and abs(delayed_units_delta) > 0.01:
            mismatch_fields.append("delayed_po_units")
        if delayed_count_delta is not None and abs(delayed_count_delta) > 0.01:
            mismatch_fields.append("delayed_po_count")
        projection_status = "MISMATCH" if mismatch_fields else (
            "MATCH" if projected_delta is not None or stock_delta is not None or delayed_units_delta is not None
            else "NOT_COMPARABLE"
        )

        po_examples = [
            {
                "po_id": self._row_value(row, "po_id", "purchase_order_id"),
                "supplier": self._row_value(row, "supplier_name", "supplier"),
                "expected_delivery_date": self._row_value(row, "expected_delivery_date", "expected_date", "delivery_date"),
                "status": self._row_value(row, "order_status", "status", "delivery_status"),
                "outstanding_units": self._first_number(self._row_value(row, "outstanding_quantity", "open_quantity", "remaining_quantity")),
                "delay_days": self._row_value(row, "delay_days"),
            }
            for row in outstanding_pos[:10]
        ]
        po_eta_values = [
            str(self._row_value(row, "expected_delivery_date", "expected_date", "delivery_date"))
            for row in outstanding_pos
            if self._row_value(row, "expected_delivery_date", "expected_date", "delivery_date") is not None
        ]
        po_suppliers = sorted({
            str(self._row_value(row, "supplier_name", "supplier"))
            for row in outstanding_pos
            if self._row_value(row, "supplier_name", "supplier") is not None
        })
        supplier_eta = min(po_eta_values) if po_eta_values else None
        # Validate SKU identity across the network, then evaluate each donor store independently.
        network_inventory_rows = [
            row for row in network_inventory_rows
            if any(value.casefold() == sku.casefold() for value in self._row_sku_values(row) if value)
        ]
        store_transfer_analysis = self._store_transfer_options(
            network_inventory_rows, sku, store, campaign, duration, stock_shortfall,
            inventory_snapshot_date, supplier_eta,
        )
        store_transfer_analysis["network_scan_status"] = "UNAVAILABLE" if network_inventory_error else "COMPLETED"
        store_transfer_analysis["network_scan_error"] = network_inventory_error

        evidence = {
            "selected_scope": {"campaign_id": campaign_id, "product_id": product_id or None, "sku_id": sku, "store_id": store},
            "scope_validation": {
                "status": "PASSED",
                "inventory_rows_validated": len(inventory_rows),
                "sales_rows_validated": len(sales),
                "purchase_order_rows_validated": len(purchase_orders),
                "inventory_snapshot_date": inventory_snapshot_date,
            },
            "campaign": campaign,
            "campaign_risk_summary": campaign_risk,
            "product": product,
            "inventory": inv,
            "sales_summary": {
                "rows_returned": len(sales), "observed_units": sales_units,
                "observed_revenue": sales_revenue, "observed_gross_profit": sales_gross_profit,
            },
            "purchase_order_summary": {
                "rows_returned": len(purchase_orders),
                "outstanding_po_count": len(outstanding_pos),
                "delayed_po_count": len(delayed_pos),
                "outstanding_units": outstanding_qty,
                "delayed_outstanding_units": delayed_qty,
                "supplier_names": po_suppliers,
                "earliest_expected_delivery_date": supplier_eta,
                "outstanding_po_examples": po_examples,
            },
            "store_transfer_analysis": store_transfer_analysis,
            "calculated_scenario": {
                "campaign_days": duration,
                "starting_stock_units": stock,
                "average_daily_demand_units": daily_demand,
                "baseline_demand_units": baseline_demand,
                "planned_campaign_units": planned_qty,
                "required_stock_units": required_stock,
                "projected_stock_after_baseline_and_campaign": projected_stock,
                "stock_shortfall_units": stock_shortfall,
                "regular_price": price,
                "unit_cost": cost,
                "planned_discount_pct": discount,
                "discounted_price": discounted_price,
                "campaign_revenue_if_all_planned_units_sell": campaign_revenue,
                "campaign_gross_profit_if_all_planned_units_sell": campaign_gp,
                "campaign_units_at_risk_estimate": min(stock_shortfall, planned_qty) if stock_shortfall is not None and planned_qty is not None else None,
                "campaign_revenue_at_risk_estimate": (
                    min(stock_shortfall, planned_qty) * discounted_price
                    if stock_shortfall is not None and planned_qty is not None and discounted_price is not None else None
                ),
            },
            "calculation_reconciliation": {
                "reported_projected_stock_units": reported_projected,
                "recalculated_projected_stock_units": projected_stock,
                "projected_stock_difference_units": projected_delta,
                "reported_on_hand_stock_units": reported_stock,
                "validated_on_hand_stock_units": stock,
                "on_hand_stock_difference_units": stock_delta,
                "reported_delayed_po_units": reported_delayed_units,
                "validated_delayed_po_units": delayed_qty,
                "delayed_po_units_difference": delayed_units_delta,
                "reported_delayed_po_count": reported_delayed_count,
                "validated_delayed_po_count": len(delayed_pos),
                "delayed_po_count_difference": delayed_count_delta,
                "mismatch_fields": mismatch_fields,
                "status": projection_status,
                "note": "Gold campaign-risk values are compared with independently calculated Bronze SKU/store evidence. Missing values are not treated as matches.",
            },
            "data_limitations": [
                "Inventory and sales rows reflect recorded snapshots/history, not guaranteed future availability.",
                "Baseline demand is average daily demand multiplied by campaign duration; this is a planning scenario, not a demand forecast.",
                "Campaign quantity is treated as additional to baseline demand; no demand uplift or price elasticity is assumed.",
                "Campaign revenue and gross profit are conditional on all planned units selling at the planned discounted price.",
                "Campaign revenue at risk is an estimate capped at planned campaign units and assumes the stock shortfall first affects campaign units; actual lost sales are not established.",
                "Purchase-order counts and units are calculated only from selected SKU/store rows with positive outstanding quantity. Delivery commitments are not treated as available stock until receipt.",
                "Missing data is not imputed.",
            ],
        }

        findings = self._specialist_findings(campaign, inv, product, sales, purchase_orders, evidence)
        evidence["evidence_classification"] = {
            "observed_facts": [
                "Campaign SKU, store and planned quantity from the selected campaign record.",
                "Validated inventory snapshot and its recorded on-hand quantity, when available.",
                "Returned SKU/store sales records and purchase-order records.",
                "Same-SKU inventory records across other stores, when available.",
            ],
            "calculated_estimates": [
                "Baseline demand = average daily demand multiplied by campaign duration.",
                "Required stock = baseline demand plus planned campaign units.",
                "Projected stock = validated starting stock minus required stock.",
                "Campaign revenue/gross profit scenarios assume all planned units sell at the planned discounted price.",
                "Campaign revenue-at-risk estimate is capped at planned campaign units and is not realized lost revenue.",
            ],
            "assumptions": [
                "Campaign units are incremental to baseline demand for this scenario.",
                "Historical average daily demand is used as a planning baseline, not as a guaranteed forecast.",
            ],
            "unavailable_or_unverified": [
                "Price elasticity and incremental demand uplift.",
                "Unreceived purchase-order quantities as available stock.",
                "Transfer cost and execution capacity unless separately evidenced; stock is not moved automatically.",
                "Realized lost sales or guaranteed savings.",
            ],
        }

        llm_evidence = {
            "selected_scope": evidence["selected_scope"],
            "scope_validation": evidence["scope_validation"],
            "campaign": evidence["campaign"], "campaign_risk_summary": evidence["campaign_risk_summary"], "product": evidence["product"],
            "inventory": evidence["inventory"], "sales_summary": evidence["sales_summary"],
            "purchase_order_summary": evidence["purchase_order_summary"],
            "store_transfer_analysis": evidence["store_transfer_analysis"],
            "calculated_scenario": evidence["calculated_scenario"],
            "calculation_reconciliation": evidence["calculation_reconciliation"],
            "evidence_classification": evidence["evidence_classification"],
            "data_limitations": evidence["data_limitations"],
        }
        request = LLMRequest(
            task="campaign_root_cause_investigation",
            system_prompt=(
                "You are Retail Nexus AI powered by Claude. Investigate only the supplied evidence. "
                "Distinguish observed facts from hypotheses. Never invent demand uplift, current stock, "
                "delivery promises, savings, or store-transfer availability. Evaluate store_transfer_analysis: "
                "recommend a same-SKU inter-store transfer ahead of supplier replenishment only when the donor has "
                "verified surplus after its own campaign-period demand and safety stock, and a recorded transfer ETA "
                "arrives by the target campaign start. If timing or stock is missing, present it only as a validation "
                "option, never as confirmed available stock. If evidence is stale or incomplete, make verification "
                "the first action. If calculation_reconciliation.status is MISMATCH, "
                "the recommendation MUST hold campaign approval and reconcile the source values; do not use "
                "the conflicting reported projection as fact. Distinguish PO counts from PO units. "
                "Do not call outstanding PO units available stock. Return compact JSON only."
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

        # A model response must never override deterministic evidence gates.
        if evidence["calculation_reconciliation"]["status"] == "MISMATCH":
            analysis["priority"] = "HIGH"
            analysis["root_cause"] = (
                f"The stored projected-stock value ({reported_projected} units) conflicts with the "
                f"recalculation from validated SKU/store evidence ({projected_stock} units)."
            )
            analysis["recommended_action"] = (
                "HOLD campaign approval. Reconcile the stored Gold projection with the validated "
                "SKU/store inventory, baseline-demand and campaign-quantity calculation before approving "
                "or applying any recommendation."
            )
            analysis["business_impact"] = (
                "The current campaign risk cannot be quantified reliably until the conflicting projection is resolved. "
                "The calculated shortfall is a planning estimate, not confirmed lost sales."
            )
            analysis["what_happens_if_no_action"] = (
                "The campaign could be approved using inconsistent stock evidence, creating avoidable stockout "
                "and revenue risk."
            )
            analysis["prevention_plan"] = [
                "Correct or refresh the campaign-level projected-stock source value.",
                "Confirm the latest physical/on-hand stock for the selected SKU and store.",
                "Re-run the investigation and simulator only after the projection reconciles.",
            ]
            analysis["alternatives"] = [
                "Keep the campaign on hold until source evidence reconciles.",
                "Reassess campaign quantity or dates only after validated stock is available.",
            ]
            analysis["validation_gate"] = "HOLD_RECONCILIATION_REQUIRED"
        elif stock is None:
            analysis["priority"] = "HIGH"
            analysis["recommended_action"] = (
                "HOLD campaign approval until a current inventory record for the exact selected SKU and store is available."
            )
            analysis["validation_gate"] = "HOLD_INVENTORY_UNAVAILABLE"

        # Deterministic transfer gate: only surface as an actionable option when donor
        # surplus and arrival-before-campaign timing are both evidenced.
        transfer_candidate = evidence["store_transfer_analysis"].get("best_feasible_candidate")
        if transfer_candidate and evidence["calculation_reconciliation"]["status"] != "MISMATCH" and stock is not None:
            transfer_action = (
                f"Check and reserve up to {transfer_candidate.get('recommended_transfer_units')} units of the same SKU "
                f"from {transfer_candidate.get('store_id')} for transfer to {store}; the recorded transfer ETA is "
                f"{transfer_candidate.get('transfer_eta')}, before the campaign start. Confirm physical stock, donor-store "
                f"demand, transport cost and manager approval before dispatch. Keep the campaign on hold until receipt "
                f"is confirmed and the target-store stock position is recalculated."
            )
            current_action = str(analysis.get("recommended_action") or "")
            if transfer_candidate.get("store_id", "").casefold() not in current_action.casefold():
                analysis["recommended_action"] = f"{current_action} {transfer_action}".strip()
            analysis["store_transfer_recommendation"] = transfer_candidate
            plan = analysis.get("prevention_plan") or []
            if not isinstance(plan, list):
                plan = [str(plan)]
            transfer_step = (
                f"Validate and reserve the {transfer_candidate.get('recommended_transfer_units')} unit same-SKU transfer "
                f"from {transfer_candidate.get('store_id')} (ETA {transfer_candidate.get('transfer_eta')}); count it only after receipt."
            )
            if not any("transfer" in str(item).casefold() for item in plan):
                analysis["prevention_plan"] = [transfer_step, *plan][:3]
        else:
            analysis["store_transfer_recommendation"] = None

        is_fallback = bool(synthesis_error)
        return {
            "status": "completed_with_fallback" if is_fallback else "completed",
            "campaign_id": campaign_id, "product_id": product_id or sku, "sku_id": sku, "store_id": store,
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
            "evidence_status": (
                "RECONCILIATION_REQUIRED" if evidence["calculation_reconciliation"]["status"] == "MISMATCH"
                else "VALIDATED" if evidence["scope_validation"]["status"] == "PASSED" and stock is not None
                else "INCOMPLETE"
            ),
            "requires_human_approval": True,
        }

    @staticmethod
    def _specialist_findings(campaign, inventory, product, sales, pos, evidence):
        calc = evidence["calculated_scenario"]
        po = evidence["purchase_order_summary"]
        stock = calc.get("starting_stock_units")
        daily = calc.get("average_daily_demand_units")
        baseline = calc.get("baseline_demand_units")
        planned = calc.get("planned_campaign_units")
        projected = calc.get("projected_stock_after_baseline_and_campaign")
        shortfall = calc.get("stock_shortfall_units")
        price = calc.get("regular_price")
        cost = calc.get("unit_cost")
        margin = ((price - cost) / price * 100) if price not in (None, 0) and cost is not None else None
        reconciliation = evidence.get("calculation_reconciliation", {})
        inventory_notes = [
            f"Selected scope: SKU {evidence['selected_scope']['sku_id']} at store {evidence['selected_scope']['store_id']}.",
            f"Validated inventory rows: {evidence['scope_validation']['inventory_rows_validated']}.",
            f"Latest inventory snapshot: {evidence['scope_validation']['inventory_snapshot_date'] or 'date not supplied'}.",
            f"Verified on-hand stock: {stock if stock is not None else 'unavailable'}.",
            f"Average daily demand: {daily if daily is not None else 'unavailable'} units.",
            f"Baseline demand over campaign duration: {baseline if baseline is not None else 'unavailable'} units.",
            f"Planned campaign units: {planned if planned is not None else 'unavailable'}.",
            f"Calculated projected stock: {projected if projected is not None else 'not calculable'} units.",
        ]
        if reconciliation.get("status") == "MISMATCH":
            inventory_notes.append(
                f"WARNING: stored projection {reconciliation.get('reported_projected_stock_units')} differs from recalculated {reconciliation.get('recalculated_projected_stock_units')} units."
            )
        elif stock is None:
            inventory_notes.append("No validated inventory record is available; do not assume stock availability.")
        transfer = evidence.get("store_transfer_analysis", {})
        best_transfer = transfer.get("best_feasible_candidate")
        if best_transfer:
            inventory_notes.append(
                f"Same-SKU network check found a potential donor at {best_transfer['store_id']}: "
                f"{best_transfer.get('recommended_transfer_units')} transferable units after donor demand and safety stock; "
                f"recorded ETA {best_transfer.get('transfer_eta')}. Physical stock and transfer approval still required."
            )
        else:
            inventory_notes.append(
                f"Same-SKU network check reviewed {transfer.get('stores_reviewed', 0)} other stores; "
                "no transfer is treated as feasible without verified surplus and an ETA by campaign start."
            )
        supply_notes = [
            f"PO records reviewed for selected SKU/store: {po['rows_returned']}.",
            f"Open PO records with positive outstanding quantity: {po['outstanding_po_count']}.",
            f"Delayed open PO records: {po['delayed_po_count']}.",
            f"Outstanding units: {po['outstanding_units']}; delayed outstanding units: {po['delayed_outstanding_units']}.",
            f"Earliest expected delivery date: {po['earliest_expected_delivery_date'] or 'not supplied'}.",
            "Outstanding PO quantities are not counted as on-hand stock until received.",
        ]
        revenue_notes = [
            f"Historical sales records reviewed: {evidence['sales_summary']['rows_returned']}.",
            f"Observed historical revenue: {evidence['sales_summary']['observed_revenue']}.",
            f"Regular-price gross margin: {margin:.2f}%" if margin is not None else "Unit gross margin: not calculable from supplied price/cost.",
            f"Campaign revenue if all planned units sell: {calc['campaign_revenue_if_all_planned_units_sell']}.",
            f"Campaign gross profit if all planned units sell: {calc['campaign_gross_profit_if_all_planned_units_sell']}.",
            "Campaign revenue and gross profit are conditional scenarios, not guaranteed outcomes.",
        ]
        pricing_notes = [
            f"Planned discount: {calc['planned_discount_pct']}%" if calc.get("planned_discount_pct") is not None else "Planned discount: not supplied.",
            f"Regular price: {price}; discounted price: {calc['discounted_price']}.",
            f"Unit cost: {cost}.",
            "No price-elasticity or incremental demand-uplift evidence was supplied; do not claim that a discount will increase demand.",
        ]
        root_notes = [
            f"Stock required for baseline demand plus campaign quantity: {calc['required_stock_units']} units.",
            f"Recalculated stock shortfall: {shortfall} units." if shortfall is not None else "Stock shortfall: unavailable because required inputs are missing.",
            f"Stored-versus-recalculated projection check: {reconciliation.get('status', 'NOT_AVAILABLE')}.",
            "A stock or PO mismatch is a data-quality/operational risk signal; it is not proof of lost sales.",
        ]
        decision_notes = []
        if reconciliation.get("status") == "MISMATCH" or stock is None:
            decision_notes.append("Decision gate: HOLD campaign approval until inventory/projection evidence is reconciled.")
        elif shortfall is not None and shortfall > 0:
            decision_notes.append("Decision gate: do not approve the current campaign quantity until replenishment or a lower quantity is validated.")
        else:
            decision_notes.append("Decision gate: verify supplier and inventory freshness before approval.")
        decision_notes.extend([
            "Store transfer, replenishment and campaign postponement are alternatives only after capacity, lead time and cost are verified.",
            "No operational action is executed automatically.",
        ])
        verification_notes = [
            "Before approval, capture the validated SKU/store inventory snapshot and source timestamp.",
            "After the approved action, compare actual stock, units sold, revenue and gross margin against the baseline.",
            "Track the outcome as realized only after actual results are observed; retain the investigation run ID and approval record.",
        ]
        return [
            {"agent_id":"INVENTORY_INTELLIGENCE","agent_name":"Inventory Intelligence Agent","observations":inventory_notes,"evidence_source":"bronze.sim_inventory (selected store + same-SKU network scan)"},
            {"agent_id":"SUPPLY_CHAIN_EXCEPTION","agent_name":"Supply Chain Exception Agent","observations":supply_notes,"evidence_source":"bronze.sim_purchase_orders"},
            {"agent_id":"REVENUE_MARGIN_RECOVERY","agent_name":"Revenue & Margin Recovery Agent","observations":revenue_notes,"evidence_source":"bronze.sim_sales_daily + bronze.sim_products"},
            {"agent_id":"PRICING_MARKDOWN","agent_name":"Pricing & Markdown Agent","observations":pricing_notes,"evidence_source":"demo_gold.marketing_campaign_plan_sim + bronze.sim_products"},
            {"agent_id":"ROOT_CAUSE_ANALYSIS","agent_name":"Root-Cause Analysis Agent","observations":root_notes,"evidence_source":"Validated campaign, inventory and PO evidence"},
            {"agent_id":"DECISION_ORCHESTRATION","agent_name":"Decision & Orchestration Agent","observations":decision_notes,"evidence_source":"Evidence-gated decision rules"},
            {"agent_id":"VERIFICATION_LEARNING","agent_name":"Verification & Learning Agent","observations":verification_notes,"evidence_source":"Outcome verification requirements"},
        ]
