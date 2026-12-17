RETAIL NEXUS AI — EXECUTIVE INVESTIGATION VALIDATION PATCH

Apply these files to your existing repository (keep all other files unchanged):

1. backend/app/data_access/databricks_adapter.py
2. backend/app/services/campaign_investigation_service.py
3. frontend/src/AIInvestigation.tsx

Regression tests included:
4. backend/tests/test_campaign_investigation_fallback.py
5. backend/tests/test_databricks_sku_column.py

WHAT THIS PATCH DOES
- Uses campaign sku_id for inventory, sales and PO evidence; product_id remains the product-master key.
- Filters simulator tables using one canonical SKU column and retains exact store filtering.
- Validates returned inventory, sales and PO rows before specialist/LLM analysis.
- Selects the latest dated inventory snapshot; rejects ambiguous conflicting snapshots.
- Recalculates baseline demand, required stock, projected stock and shortfall using:
    baseline demand = average daily demand × campaign duration
    required stock = baseline demand + planned campaign units
    projected stock = validated starting stock − required stock
    shortfall = max(0, −projected stock)
- Compares the independently calculated values with campaign_risk_analysis Gold values.
- Reconciles delayed PO count and delayed PO units separately.
- Adds evidence classifications (observed facts, calculated estimates, assumptions, unavailable data).
- Makes the specialist findings more specific to the selected campaign and evidence.
- Enforces a deterministic HOLD gate if Gold and validated operational evidence conflict.
- Shows the calculation/PO reconciliation in AI Investigation and blocks Simulator handoff while the projection is mismatched or validated inventory is unavailable.
- Keeps the existing page structure and existing Simulator workflow; it does not apply any operational action.

DEPLOY
- Commit and push the backend files; redeploy the Render service.
- Commit and push the frontend file; redeploy the Vercel frontend.
- Do not replace .env or change secrets for this patch.
- After both deploys, open the same campaign and click Re-investigate.

VERIFY
From the project root:
    python -m pytest backend/tests -q

The patch was tested locally against synthetic fixtures. Live Databricks table contents and deployed Render/Vercel behavior still need verification after deployment.
