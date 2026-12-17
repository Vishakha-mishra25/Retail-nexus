RETAIL NEXUS AI - FINAL INVENTORY SCOPE GUARD

Replace these files in the backend repository:
1) backend/app/data_access/databricks_adapter.py
2) backend/tests/test_databricks_sku_column.py (test file only; optional for deployment)

Why this patch:
- Confirmed live schema for retail_nexus.bronze.sim_inventory uses product_id as the SKU key and store_id as the store key.
- SKU01549 / STORE003 exists in the table (snapshot 2026-11-24; stock_quantity=160; avg_daily_units_28d=8; coverage_days=20).
- The query already applies SQL filters. This patch adds a second, in-Python scope guard before rows leave the adapter. For sim_inventory it explicitly treats product_id as the canonical SKU and checks exact store_id. Out-of-scope rows are discarded before the investigation validator/agents receive them.
- It does NOT modify Databricks data, campaign calculations, frontend, simulator, or other agent logic.

Deploy:
- Replace backend/app/data_access/databricks_adapter.py in the Render backend source.
- Commit and push; let Render redeploy.
- Restart/redeploy backend before rerunning SIM-CAMP-0032 / SKU01549 / STORE003.

Validation:
- 38 backend tests passed in the local patch workspace.
- Live Render/Databricks execution has not been run from this environment.
