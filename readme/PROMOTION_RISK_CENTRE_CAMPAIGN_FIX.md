# Promotion Risk Centre – campaign risk integration

## What changed
- The dashboard API now optionally reads `demo_gold.campaign_risk_analysis` and `demo_gold.campaign_recommendations`.
- Promotion Risk Centre now shows campaign-level risk assessments as separate rows from SKU/store inventory risks and delayed purchase-order risks.
- Campaign severity is taken directly from `campaign_risk_level`; it is not recalculated from inventory thresholds.
- Campaign rows are searchable by campaign ID, SKU, product, and store, and participate in the existing severity filter.
- The detail drawer displays campaign risk evidence and the associated recommendation.

## Databricks requirements
The configured catalog must contain:
- `demo_gold.campaign_risk_analysis`
- `demo_gold.campaign_recommendations`
- `bronze.sim_inventory` (for product name and selling-price enrichment)

The API reads the two campaign tables optionally. If the tables are missing or the service principal cannot read them, the API returns empty arrays and the Campaign Risk rows will not appear.

## Validation
Python syntax is checked locally. Run the frontend build on the Windows development machine after extracting:
```powershell
cd frontend
npm install
npm run build
```
Then restart the FastAPI backend and Vite frontend. In the browser, choose `HIGH` in Promotion Risk Centre; campaign-level HIGH rows should appear. Clear the global search field if it contains a SKU/store filter.
