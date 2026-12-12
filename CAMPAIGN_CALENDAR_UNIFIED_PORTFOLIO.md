# Campaign Calendar – Unified Portfolio Update

- Campaign identities and lifecycle statuses come only from `demo_gold.marketing_campaign_plan` and `demo_gold.marketing_campaign_plan_sim`.
- `demo_gold.campaign_risk_analysis` is joined by `campaign_id` as risk evidence; it is no longer treated as an additional campaign list.
- Campaign IDs are deduplicated before counting and rendering.
- Completed lifecycle status remains green even if an inventory/PO snapshot contains risk evidence; that evidence remains visible in the campaign detail for post-campaign review.
- The calendar uses neutral business-facing labels and does not expose the internal demo-gold environment/table naming.
- The inventory and PO lookups are indexed by SKU/store to avoid repeatedly scanning all rows for every campaign.
- Inventory evidence date supports both `as_of_date` and `snapshot_date`.
- A dedicated Completed Campaigns register lists campaign name, SKU/store, dates, planned units and discount.
- The completed register does not invent actual sales outcomes. It explicitly indicates when sales outcomes are not linked to a campaign record.
- The green outline around the current date remains in place and uses the browser's local date.

Databricks status counts supplied for the December 14 presentation cut-off:
- Original campaign plan: 4 COMPLETED, 4 IN_PROGRESS, 35 PLANNED.
- Simulation campaign plan: 1 COMPLETED, 3 IN_PROGRESS, 36 PLANNED.
- Unified by campaign ID: 83 records, 5 COMPLETED, 7 IN_PROGRESS, 71 PLANNED.
