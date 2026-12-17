Retail Nexus AI – Same-SKU Inter-Store Transfer Intelligence

Purpose
-------
Adds a campaign-specific, evidence-gated check for the same sellable SKU at other stores.
The campaign investigation no longer evaluates only the target store and supplier POs.

Changed application files (replace these exact files)
-----------------------------------------------------
1. backend/app/services/campaign_investigation_service.py
2. frontend/src/AIInvestigation.tsx
3. frontend/src/RecommendationSimulator.tsx

Regression tests
----------------
4. backend/tests/test_campaign_investigation_fallback.py
5. backend/tests/test_campaign_store_transfer_analysis.py

What the implementation does
-----------------------------
- Reads same-SKU inventory across stores from bronze.sim_inventory, while retaining the
  exact target-store inventory/sales/PO scope for the existing risk calculation.
- Excludes the target store from donor candidates.
- Selects the latest dated inventory snapshot per donor store.
- Calculates donor surplus only after subtracting that store's own campaign-period baseline
  demand and safety stock.
- Requires an explicit transfer ETA or transfer lead-time field, a dated donor snapshot, and
  arrival on/before the campaign start before a donor is called a feasible candidate.
- Compares transfer ETA with supplier ETA only when those dates are comparable.
- Does not count unreceived transfer or PO units as target-store stock.
- Adds the transfer analysis to the evidence sent to Claude and the seven-agent findings.
- Deterministically appends a transfer action when a feasible donor is evidenced, unless a
  higher-priority reconciliation/inventory validation gate requires HOLD.
- Shows the donor-store option in AI Investigation and carries it to Recommendation Simulator.
- Caps transfer-based what-if recovery by the candidate transfer quantity and labels it as
  conditional on approval and confirmed receipt.
- If the network scan fails, the existing selected-store investigation still runs.

Important data requirements
---------------------------
The feature deliberately does NOT invent donor stock, donor demand, transfer ETA, distance,
or transport costs. To appear as a ready-to-check transfer candidate, a donor row needs:
- Same canonical SKU (sim_inventory.product_id in the current adapter schema)
- store_id
- stock_quantity (or supported available-stock alias)
- avg_daily_units_28d (or supported demand alias)
- snapshot_date (or supported inventory snapshot date alias)
- transfer_lead_time_days OR transfer_eta_date / transfer_eta
Optional: safety_stock / minimum_stock / reorder_level, transfer_capacity_units,
distance_km, store_name.

Read-only Databricks diagnostic for SKU01549
--------------------------------------------
Run this in the Databricks SQL Warehouse to see the actual same-SKU inventory rows and
available columns before modifying demo data:

SELECT *
FROM retail_nexus.bronze.sim_inventory
WHERE LOWER(TRIM(CAST(product_id AS STRING))) = 'sku01549'
ORDER BY snapshot_date DESC
LIMIT 100;

If your catalog/schema differs, use the actual catalog and schema configured in the app.
Share the result (or DESCRIBE TABLE plus the returned rows) so a scoped demo-data update can
be prepared for a real donor store. No Databricks source rows are changed by this patch.

Validation performed
--------------------
- Backend test suite: 41 passed.
- Python compile check: passed.
- TypeScript project check (`tsc -b`): passed.
- Vite production bundle was not completed in this Linux extraction because the uploaded
  node_modules lacks @rollup/rollup-linux-x64-gnu. This is an environment dependency issue;
  the TypeScript check itself passed.
- No live Databricks, Render, or Vercel deployment check was possible here.

Deployment
----------
1. Replace the three application files in the existing repository.
2. Commit and push; deploy backend to Render and frontend to Vercel.
3. Open AI Investigations and re-run SIM-CAMP-0032 / SKU01549 / STORE003. The investigation
   cache key was bumped so the old saved run will not be reused.
4. Review the "Same-SKU stock check across the store network" section.
5. Confirm the transfer candidate and ETA before using the Simulator.

Safety / operational behaviour
------------------------------
This is decision support only. It does not reserve, move, or write inventory in Databricks,
ERP, WMS, or transport systems. Human validation and approval remain mandatory.
