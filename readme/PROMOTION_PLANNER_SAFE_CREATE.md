# Promotion Planner: evaluate-before-create workflow

## Behaviour
- Promotion Planner loads product and SKU options plus real store IDs from `demo_gold.product_performance` and `demo_gold.inventory_risk`.
- `Evaluate Promotion` calls the backend and reads exact SKU/store inventory and purchase-order evidence.
- The evaluation is read-only. It never inserts a campaign.
- Any blocking risk or missing/stale inventory evidence returns `AT_RISK`; Create Campaign remains disabled.
- A `SAFE` evaluation enables Create Campaign.
- The create endpoint repeats the evaluation immediately before writing. If the latest result is no longer `SAFE`, it returns HTTP 409 and does not insert.
- Successful creation writes one `PLANNED` row to `demo_gold.marketing_campaign_plan`.
- The frontend triggers a dashboard refresh so Campaign Calendar reloads the saved row.

## API
All routes require the existing bearer-token authentication:
- `GET /api/v1/promotion-planner/options`
- `POST /api/v1/promotion-planner/evaluate`
- `POST /api/v1/promotion-planner/create`

## Evidence and safety rules
- Inventory is matched on exact `sku` + `store_id`.
- Purchase orders are matched on exact `sku` + `store_id`.
- Unreceived purchase orders are not counted as on-hand stock.
- Stock below the planned campaign quantity, high/critical inventory risk, reported shortage, risky/open inbound orders, negative margin, missing inventory, or stale inventory snapshot block creation.
- A candidate alternative start date is only suggested when an open, non-high-risk PO has an expected delivery date. It is explicitly not a guarantee; inventory must be refreshed and re-evaluated.
- Inventory evidence is labelled with its `as_of_date`; it is not represented as live stock.

## Databricks target
The insert uses the existing `marketing_campaign_plan` columns:
`campaign_id, campaign_name, product_id, sku_id, store_id, planned_start_date, planned_end_date, planned_discount_pct, planned_selling_price, campaign_type, marketing_channel, campaign_budget, planned_quantity, campaign_status, source_file, created_at`.

The implementation assumes the table exists in `retail_nexus.demo_gold` and that the current schema matches the above fields.
