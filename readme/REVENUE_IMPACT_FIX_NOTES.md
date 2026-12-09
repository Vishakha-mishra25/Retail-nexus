# Recommendation Simulator – Revenue Impact Fix

## Root cause addressed
The simulator previously selected the Bronze simulation source whenever `bronze.sim_products` existed in the catalog, even if the selected SKU from Promotion Risk Centre / AI Investigations was a legacy `demo_gold` SKU. In that case, all SKU-scoped Bronze queries returned no matching rows and the simulator displayed `Not available` throughout.

## Changes
- Source selection now checks whether the **selected SKU itself** exists in `bronze.sim_products`.
- If it does, the simulator uses only the matching Bronze simulation source family.
- If it does not, it falls back to exact-SKU rows in `demo_gold` (`product_performance`, `inventory_risk`, `sales_performance`, `purchase_order_analytics`, `promotion_performance`). Bronze and Gold identifiers are never mixed in one calculation.
- Added `sku_id` as an accepted SKU key in the repository and Databricks adapter.
- Simulator frontend now carries `product_id` / `sku_id` from risk and recommendation context and no longer mistakes a risk ID for a PO ID.
- Legacy Gold inventory fields are used for quantified exposure: `shortage_quantity`, `promotional_demand`, `available_after_incoming`, and exact product economics (`selling_price`, `unit_cost`).
- PO delay labels are recognized across `order_status`, `po_status`, and `delivery_status`. The model does **not** pretend a full order quantity is outstanding when the source has no outstanding quantity field.
- Revenue at risk = quantified at-risk units × selling price.
- Revenue protected = at-risk units × explicit recovery assumption × selling price.
- Gross profit protected = at-risk units × recovery assumption × (selling price − unit cost).
- Aggregate `sales_performance` is not used as SKU/store demand. Missing numeric inputs remain unavailable rather than being fabricated.

## Validation
- Backend full test suite: 26 passed.
- Targeted simulator tests: 9 passed.
- Python backend compilation: passed.
- Frontend TypeScript project check (`tsc -b`): passed.
- Vitest could not be launched in the Linux container because the uploaded `node_modules/.bin/vitest` executable was not executable. No live Databricks session was available for runtime verification.

## Operational notes
- This change is read-only. It does not update Databricks source tables or operational systems.
- Any financial values shown are planning estimates under the selected recovery assumption, not guaranteed savings. Costs of logistics, transfers, interventions and campaign execution are excluded unless separately provided.
