# Retail Nexus AI — Confirmed Databricks Gold Mapping

Catalog/schema: `retail_nexus.demo_gold`

All seven schemas below were supplied by the user from Databricks `DESCRIBE TABLE` output. The backend must use these exact names and columns.

## Confirmed tables

### `business_kpi_summary`
`total_revenue`, `total_cost`, `total_units_sold`, `sales_records`, `gross_profit`, `gross_margin_percent`, `total_inventory_records`, `high_risk_inventory_records`, `total_purchase_orders`, `high_risk_purchase_orders`, `total_promotions`, `high_risk_promotions`, `total_products`, `business_date`.

### `sales_performance`
`sale_date`, `sale_year`, `sale_month`, `sale_week`, `sales_records`, `total_units`, `total_revenue`, `total_cost`, `gross_profit`, `avg_gross_margin_percent`, `products_sold`, `active_stores`, `gross_margin_percent`.

### `inventory_risk`
`product_id`, `sku`, `product_name`, `category`, `store_id`, `store_name`, `city`, `region`, `stock_quantity`, `reorder_level`, `safety_stock`, `inventory_value`, `incoming_quantity`, `available_after_incoming`, `promotional_demand`, `stock_after_promotion`, `shortage_quantity`, `reorder_status`, `promotion_risk`, `stock_coverage_percent`, `open_po_count`, `next_delivery_date`, `as_of_date`, `inventory_risk_level`.

### `promotion_performance`
`promotion_id`, `promotion_name`, `campaign_type`, `promotion_status`, `start_date`, `end_date`, `discount_percent`, `products_count`, `stores_count`, `expected_demand`, `actual_units_sold`, `actual_revenue`, `actual_cost`, `demand_gap`, `avg_stock_coverage_percent`, `high_risk_product_count`, `demand_achievement_percent`.

### `purchase_order_analytics`
`supplier_id`, `po_id`, `product_id`, `sku`, `store_id`, `order_quantity`, `order_date`, `expected_delivery_date`, `actual_delivery_date`, `po_status`, `order_value`, `supplier_name`, `standard_lead_time_days`, `on_time_delivery_rate`, `supplier_tier`, `delivery_delay_days`, `delivery_risk`, `delivery_status`, `po_risk_level`.

### `product_performance`
`product_id`, `sku`, `product_name`, `category`, `unit_cost`, `selling_price`, `margin_rate`, `is_active`, `sales_records`, `total_units_sold`, `total_revenue`, `total_cost`, `gross_profit`, `last_sale_date`, `total_stock`, `total_inventory_value`, `total_shortage_quantity`.

### `store_performance`
`store_id`, `store_name`, `city`, `region`, `country`, `store_type`, `store_area_sqft`, `is_active`, `sales_records`, `total_units_sold`, `total_revenue`, `total_cost`, `gross_profit`, `avg_gross_margin_percent`, `total_stock`, `total_inventory_value`, `total_shortage_quantity`.

## Frontend mapping

| Frontend page | Gold sources |
|---|---|
| Executive Command Centre | `business_kpi_summary`, `sales_performance`, `inventory_risk`, `promotion_performance`, `store_performance` |
| Promotion Planner | `product_performance`, `store_performance`, `inventory_risk`, `promotion_performance` |
| Promotion Risk Centre | `inventory_risk`, `purchase_order_analytics`, `promotion_performance` |
| AI Investigations | `inventory_risk`, `purchase_order_analytics`, `promotion_performance` |
| Recommendation Simulator | `product_performance`, `inventory_risk`, `promotion_performance` |
| Campaign Calendar | `promotion_performance` |
| Agent Control Room | risk and evidence from `inventory_risk`, `purchase_order_analytics`, `promotion_performance`; agent orchestration remains application logic |
| AI Copilot | retrieve relevant evidence from the same Gold tables through its service |

## Changes in this bundle

- Replaced obsolete dashboard references (`inventory_health`, `supply_chain_risk`, `promotion_impact`) with confirmed Gold table names.
- Dashboard overview now returns all seven confirmed Gold data sources and backwards-compatible aliases for existing frontend consumers.
- Reworked deterministic recommendations to use only columns confirmed in `inventory_risk`, `purchase_order_analytics`, and `promotion_performance`.
- Added CORS support for `PATCH` so notification mark-as-read calls are not blocked by browser preflight.

## Important implementation notes

- `business_kpi_summary` is a one-row KPI snapshot and contains `business_date`; it is not a time series.
- `sales_performance` is the time-series source for revenue/profit charts and date-range filtering.
- `promotion_performance` is promotion-level aggregate data. It does not contain product/store-level promotion rows; do not invent product/store IDs from it.
- `inventory_risk` is product-store level and includes `as_of_date`.
- `purchase_order_analytics` is PO-level and includes `order_date`, expected/actual delivery dates and risk classifications.
- The current dashboard repository preview API fetches limited previews. Production-ready pagination, server-side filters, and date-window SQL should be added before treating previews as complete datasets.
- No runtime connection to the user's Databricks workspace can be verified from this offline bundle. Run the smoke tests in the README against the configured workspace.

## Security

The uploaded archive contained environment and local database files. This output bundle excludes `.env`, SQLite databases, Python caches and compiled bytecode. Rotate any credentials that were included in the original archive.
