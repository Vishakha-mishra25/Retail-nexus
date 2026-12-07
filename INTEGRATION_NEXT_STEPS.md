# Integration run order

1. Keep the existing `.env` local; do not replace it with this bundle. Ensure `DATABRICKS_CATALOG=retail_nexus` and the warehouse connection settings point to the intended SQL Warehouse.
2. From the repository root, activate the project virtual environment.
3. Start the API: `uvicorn backend.app.main:app --reload`.
4. Sign in using the configured bootstrap admin; do not paste credentials or bearer tokens into chat.
5. Call `GET /api/v1/dashboard/overview` and `GET /api/v1/recommendations` with the bearer token. Confirm they return records from the seven Gold tables.
6. Validate the date-range endpoint design against `sales_performance.sale_date`, `inventory_risk.as_of_date`, and `purchase_order_analytics.order_date` before implementing a shared filter. `business_kpi_summary` is a current snapshot, not a daily history table.
7. Connect each frontend page to the API response fields in `MAPPING_AUDIT.md`; remove static demo arrays only after the live response is confirmed.

This bundle fixes the obsolete Gold table references in the dashboard and recommendation services. It is not a claim that every frontend page has already been converted to live API data.
