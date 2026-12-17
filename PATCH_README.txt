RETAIL NEXUS AI — SKU ALIAS SCOPE HOTFIX

Replace these two files in the existing repository:
1. backend/app/data_access/databricks_adapter.py
2. backend/app/services/campaign_investigation_service.py

Regression tests included:
3. backend/tests/test_campaign_investigation_fallback.py
4. backend/tests/test_databricks_sku_column.py

ROOT CAUSE
The demo operational tables may carry multiple SKU alias columns (sku_id, sku,
product_sku, item_sku). One alias can contain a surrogate or alternate code while
another alias contains the selected sellable SKU. The previous strict validator
looked at only the first alias and rejected rows that actually matched the selected
SKU in another dedicated SKU column.

FIX
- SQL now filters on the requested SKU against all dedicated SKU alias columns.
- product_id is excluded from that OR predicate whenever a dedicated SKU column exists.
- The service validates that at least one dedicated SKU alias equals the selected SKU
  AND that the store equals the selected store.
- Rows with no matching SKU alias or wrong/missing store are still rejected.
- This is not a relaxation to accept unrelated SKU records.

DEMO DATA
No Databricks rows have been changed by this patch. This error is a query/identifier
mapping problem, not evidence that the source rows should be rewritten. After deploying,
rerun the investigation. If the query returns zero rows, inspect the table's SKU alias
values and correct the demo data only after confirming which column is the canonical
sellable SKU.

TEST
python -m pytest backend/tests -q

Live Databricks and Render/Vercel verification is still required after deployment.
