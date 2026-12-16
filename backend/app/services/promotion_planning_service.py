from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from uuid import uuid4

from backend.app.data_access.catalog_repository import CatalogRepository
from backend.app.services.store_locations import store_location


def _s(value: Any) -> str:
    return str(value or "").strip()


def _n(row: dict[str, Any], key: str, default: float = 0) -> float:
    try:
        value = row.get(key)
        return default if value is None or value == "" else float(value)
    except (TypeError, ValueError):
        return default


class PromotionPlanningService:
    """Evidence-led evaluation and safe-only campaign creation."""

    SCHEMA = "demo_gold"
    # A short reporting lag is a data-quality warning, not proof of a stockout.
    # Older snapshots require verification instead of being labelled business risk.
    INVENTORY_WARNING_AGE_DAYS = 1
    INVENTORY_MAX_AGE_DAYS = 7

    def __init__(self, repository: CatalogRepository | None = None):
        self.repository = repository or CatalogRepository()

    def get_options(self) -> dict[str, Any]:
        products = self.repository.get_table_preview(self.SCHEMA, "product_performance", 500)
        inventory = self.repository.get_table_preview(self.SCHEMA, "inventory_risk", 5000)
        product_options = []
        seen = set()
        for p in products:
            sku = _s(p.get("sku"))
            if not sku or sku in seen:
                continue
            seen.add(sku)
            product_options.append({
                "sku": sku,
                "product_id": _s(p.get("product_id")),
                "product_name": _s(p.get("product_name")) or sku,
                "category": _s(p.get("category")),
                "selling_price": _n(p, "selling_price"),
                "unit_cost": _n(p, "unit_cost"),
            })
        stores_by_id = {}
        for row in inventory:
            store_id = _s(row.get("store_id"))
            if not store_id:
                continue
            stores_by_id[store_id] = {
                "store_id": store_id,
                **store_location(store_id, row),
            }
        stores = [stores_by_id[key] for key in sorted(stores_by_id)]
        return {
            "products": product_options,
            "stores": stores,
        }

    def _evidence(self, payload: dict[str, Any]) -> dict[str, Any]:
        sku = _s(payload.get("sku"))
        store_id = _s(payload.get("store_id"))
        start = date.fromisoformat(_s(payload.get("start_date")))
        end = date.fromisoformat(_s(payload.get("end_date")))
        quantity = int(payload.get("planned_quantity") or 0)
        discount = float(payload.get("discount_pct") or 0)
        if not sku or not store_id:
            raise ValueError("Select one SKU and one store before evaluation.")
        if end < start:
            raise ValueError("Campaign end date must be on or after its start date.")
        if quantity <= 0:
            raise ValueError("Planned quantity must be greater than zero.")
        if not 0 <= discount <= 80:
            raise ValueError("Discount must be between 0 and 80 percent.")

        products = self.repository.get_table_preview(self.SCHEMA, "product_performance", 500)
        product = next((r for r in products if _s(r.get("sku")).casefold() == sku.casefold()), None)
        if not product:
            raise ValueError(f"SKU {sku} was not found in product_performance.")

        inventory_rows = self.repository.get_table_preview(self.SCHEMA, "inventory_risk", 5000)
        inv_matches = [
            r for r in inventory_rows
            if _s(r.get("sku")).casefold() == sku.casefold()
            and _s(r.get("store_id")).casefold() == store_id.casefold()
        ]
        inv_matches.sort(key=lambda r: _s(r.get("as_of_date")), reverse=True)
        inventory = inv_matches[0] if inv_matches else None

        po_rows = self.repository.get_table_preview(self.SCHEMA, "purchase_order_analytics", 5000)
        matching_pos = [
            r for r in po_rows
            if _s(r.get("sku")).casefold() == sku.casefold()
            and _s(r.get("store_id")).casefold() == store_id.casefold()
        ]
        open_statuses = {"DELIVERED", "CLOSED", "CANCELLED", "RECEIVED"}
        open_pos = [r for r in matching_pos if _s(r.get("po_status")).upper() not in open_statuses]

        price = _n(product, "selling_price")
        cost = _n(product, "unit_cost")
        campaign_price = round(price * (1 - discount / 100), 2)
        margin_pct = ((campaign_price - cost) / campaign_price * 100) if campaign_price > 0 else -100
        stock = _n(inventory or {}, "stock_quantity", -1)
        snapshot_date = _s((inventory or {}).get("as_of_date"))[:10]
        inventory_level = _s((inventory or {}).get("inventory_risk_level") or (inventory or {}).get("promotion_risk")).upper()
        incoming = _n(inventory or {}, "incoming_quantity")
        available_after_incoming = _n(inventory or {}, "available_after_incoming", stock + incoming)

        risks: list[dict[str, Any]] = []
        warnings: list[dict[str, Any]] = []
        verification_required = False
        if not inventory:
            verification_required = True
            warnings.append({
                "severity": "WARNING",
                "type": "MISSING_INVENTORY",
                "message": "No exact SKU/store inventory record was found. Stock safety cannot be verified; load the inventory record and evaluate again.",
            })
        else:
            if stock < quantity:
                risks.append({"severity": "CRITICAL", "type": "STOCK_SHORTFALL", "message": f"On-hand stock is {int(stock):,} units against {quantity:,} planned units; shortfall {int(quantity-stock):,} units."})
            if inventory_level in {"HIGH", "CRITICAL"}:
                risks.append({"severity": inventory_level, "type": "INVENTORY_RISK", "message": f"Inventory snapshot flags this SKU/store as {inventory_level} risk."})
            if snapshot_date:
                snapshot_day = date.fromisoformat(snapshot_date)
                age_days = (date.today() - snapshot_day).days
                if age_days < 0:
                    verification_required = True
                    warnings.append({
                        "severity": "WARNING",
                        "type": "FUTURE_INVENTORY_SNAPSHOT",
                        "message": f"Inventory snapshot date {snapshot_date} is later than the evaluation date; verify the source timestamp.",
                    })
                elif age_days > self.INVENTORY_MAX_AGE_DAYS:
                    verification_required = True
                    warnings.append({
                        "severity": "WARNING",
                        "type": "STALE_INVENTORY_SNAPSHOT",
                        "message": f"Inventory evidence is {age_days} days old (as of {snapshot_date}); current stock needs verification before this campaign can be marked SAFE.",
                    })
                elif age_days > self.INVENTORY_WARNING_AGE_DAYS:
                    warnings.append({
                        "severity": "INFO",
                        "type": "AGING_INVENTORY_SNAPSHOT",
                        "message": f"Inventory snapshot is {age_days} days old (as of {snapshot_date}). This is a freshness notice, not evidence of a stockout.",
                    })
            if _n(inventory, "shortage_quantity") > 0:
                risks.append({"severity": "HIGH", "type": "EXISTING_SHORTAGE", "message": f"Inventory snapshot reports {int(_n(inventory, 'shortage_quantity')):,} units of shortage."})

        for po in open_pos:
            expected = _s(po.get("expected_delivery_date"))[:10]
            delivery_risk = _s(po.get("delivery_risk") or po.get("po_risk_level")).upper()
            delivery_status = _s(po.get("delivery_status")).upper()
            delay = int(_n(po, "delivery_delay_days"))
            is_late = delay > 0 or "OVERDUE" in delivery_status or "DELAY" in delivery_status or delivery_risk in {"HIGH", "CRITICAL"}
            relevant_to_start = not expected or expected > start.isoformat()
            if is_late:
                risks.append({
                    "severity": "HIGH" if delivery_risk != "CRITICAL" else "CRITICAL",
                    "type": "DELAYED_PURCHASE_ORDER",
                    "po_id": _s(po.get("po_id")),
                    "supplier": _s(po.get("supplier_name")),
                    "expected_delivery_date": expected or None,
                    "message": f"PO {_s(po.get('po_id'))} is flagged for delivery risk ({delivery_status or delivery_risk or 'DELAYED'}); expected delivery {expected or 'not available'}.",
                })
            elif relevant_to_start:
                risks.append({
                    "severity": "MEDIUM", "type": "INBOUND_NOT_RECEIVED",
                    "po_id": _s(po.get("po_id")), "supplier": _s(po.get("supplier_name")),
                    "expected_delivery_date": expected or None,
                    "message": f"PO {_s(po.get('po_id'))} is still open and cannot be counted as received stock; expected delivery {expected or 'not available'}.",
                })

        if margin_pct <= 0:
            risks.append({"severity": "CRITICAL", "type": "NEGATIVE_MARGIN", "message": f"Discounted selling price {campaign_price:.2f} is not above unit cost {cost:.2f}."})

        # Business risks and data-quality warnings are deliberately separate.
        # A 2-7 day snapshot is disclosed but does not automatically make every
        # otherwise viable promotion AT_RISK. Very old/missing evidence cannot
        # be certified SAFE and therefore requires verification.
        if risks:
            decision = "AT_RISK"
        elif not inventory or verification_required:
            decision = "NEEDS_VERIFICATION"
        else:
            decision = "SAFE"
        recommendation = None
        future_deliveries = sorted({
            _s(po.get("expected_delivery_date"))[:10]
            for po in open_pos
            if _s(po.get("expected_delivery_date")) and _s(po.get("expected_delivery_date"))[:10] > start.isoformat()
            and _s(po.get("delivery_risk") or po.get("po_risk_level")).upper() not in {"HIGH", "CRITICAL"}
            and int(_n(po, "delivery_delay_days")) <= 0
        })
        if decision in {"AT_RISK", "NEEDS_VERIFICATION"}:
            if future_deliveries:
                recommended_start = date.fromisoformat(future_deliveries[0]) + timedelta(days=1)
                recommendation = {
                    "recommended_start_date": recommended_start.isoformat(),
                    "basis": f"An open, non-high-risk PO is expected on {future_deliveries[0]}. Re-evaluation is required after receipt is confirmed.",
                    "note": "This is a candidate date, not a guarantee of safety.",
                }
            else:
                recommendation = {
                    "recommended_start_date": None,
                    "basis": "No reliable incoming delivery date was found to support a safe alternative date.",
                    "note": "Ask the supplier to confirm delivery, then refresh inventory and re-evaluate.",
                }

        return {
            "decision": decision,
            "sku": sku,
            "product_id": _s(product.get("product_id")),
            "product_name": _s(product.get("product_name")) or sku,
            "store_id": store_id,
            "store_name": store_location(store_id, inventory or {}).get("store_name"),
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
            "planned_quantity": quantity,
            "discount_pct": discount,
            "budget": float(payload.get("budget") or 0),
            "selling_price": price,
            "unit_cost": cost,
            "discounted_price": campaign_price,
            "projected_margin_pct": round(margin_pct, 2),
            "on_hand_stock": None if not inventory else int(stock),
            "incoming_quantity": int(incoming),
            "available_after_incoming_reference": int(available_after_incoming) if inventory else None,
            "inventory_risk_level": inventory_level or "NOT_AVAILABLE",
            "inventory_as_of": snapshot_date or None,
            "open_purchase_orders": [
                {
                    "po_id": _s(po.get("po_id")),
                    "supplier": _s(po.get("supplier_name")),
                    "status": _s(po.get("po_status")),
                    "expected_delivery_date": _s(po.get("expected_delivery_date"))[:10] or None,
                    "actual_delivery_date": _s(po.get("actual_delivery_date"))[:10] or None,
                    "delivery_status": _s(po.get("delivery_status")),
                    "delivery_risk": _s(po.get("delivery_risk") or po.get("po_risk_level")),
                    "delay_days": int(_n(po, "delivery_delay_days")),
                    "order_quantity": int(_n(po, "order_quantity")),
                } for po in open_pos
            ],
            "risks": risks,
            "warnings": warnings,
            "recommendation": recommendation,
            "can_create": decision == "SAFE",
            "evaluated_at": __import__("datetime").datetime.now().astimezone().isoformat(),
            "evidence_note": (
                f"Inventory is a dated snapshot, not live stock. Snapshots up to "
                f"{self.INVENTORY_MAX_AGE_DAYS} days old may be evaluated with a "
                "freshness notice; older or future-dated snapshots require verification."
            ),
        }

    def evaluate(self, payload: dict[str, Any]) -> dict[str, Any]:
        return self._evidence(payload)

    def create_if_safe(self, payload: dict[str, Any]) -> dict[str, Any]:
        # Re-evaluate immediately before insert; never trust a stale frontend evaluation.
        evaluation = self._evidence(payload)
        if evaluation["decision"] != "SAFE":
            raise ValueError("Campaign was not saved because the latest evaluation is not SAFE. Review the risks and evaluate again.")
        campaign_id = f"MKT-{uuid4().hex[:12].upper()}"
        name = _s(payload.get("campaign_name")) or f"{_s(payload.get('campaign_type')) or 'Promotion'} - {evaluation['product_name']}"
        row = {
            "campaign_id": campaign_id,
            "campaign_name": name,
            "product_id": evaluation["product_id"],
            "sku_id": evaluation["sku"],
            "store_id": evaluation["store_id"],
            "planned_start_date": evaluation["start_date"],
            "planned_end_date": evaluation["end_date"],
            "planned_discount_pct": evaluation["discount_pct"],
            "planned_selling_price": evaluation["discounted_price"],
            "campaign_type": _s(payload.get("campaign_type")) or "Promotion",
            "marketing_channel": _s(payload.get("marketing_channel")) or "Multi-Channel",
            "campaign_budget": evaluation["budget"],
            "planned_quantity": evaluation["planned_quantity"],
            "campaign_status": "PLANNED",
            "source_file": "retail_nexus_promotion_planner",
        }
        self.repository.insert_marketing_campaign(row)
        return {"created": True, "campaign_id": campaign_id, "campaign": row, "evaluation": evaluation}
