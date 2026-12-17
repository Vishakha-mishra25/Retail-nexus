RETAIL NEXUS AI - CAMPAIGN INVESTIGATION SKU FIX

Replace these files in your existing repository:
1) backend/app/data_access/databricks_adapter.py
2) backend/app/services/campaign_investigation_service.py

The two files under backend/tests are regression tests; they are optional for deployment
but included so the fix can be verified.

What this fixes:
- Uses campaign sku_id for inventory, sales and purchase-order evidence.
- Keeps product_id for the sim_products product-master lookup.
- Filters simulator tables on ONE canonical SKU column (sku_id first), instead of OR-ing
  sku/product_sku/product_id columns and accidentally matching unrelated SKUs.
- Keeps store filtering and selects the newest available inventory snapshot date.

Deploy the backend change to Render. Vercel does not need redeployment for this fix.
Run from the backend/project root:
  python -m pytest backend/tests -q

Do not replace your .env file or change any Render environment variables for this patch.
