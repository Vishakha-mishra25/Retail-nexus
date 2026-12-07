# Campaign Calendar and Recommendation Simulator fixes

## What changed
- Recommendation Simulator now prefers the matching simulation Bronze sources: `bronze.sim_products`, `bronze.sim_inventory`, `bronze.sim_sales_daily`, and `bronze.sim_purchase_orders`.
- Simulation records are matched by exact `product_id`/SKU and, when supplied, exact `store_id`. Purchase orders can additionally be filtered by PO ID.
- The simulator derives a transparent planning exposure from the matching inventory shortage, SKU/store daily sales velocity over the selected exposure window, and delayed outstanding PO units. Revenue and gross-profit estimates are calculated only when selling price and unit cost are available.
- Legacy `demo_gold` evidence remains a fallback only when the selected SKU is not present in the simulation product master. Aggregate sales are not used as SKU demand.
- Campaign Calendar no longer trusts the old demo-ranked 7 HIGH / 25 MEDIUM / 8 LOW labels. It recalculates risk severity from projected stock after campaign demand and the reorder level. Medium severity is shown as Monitor, not High Risk.
- Campaign Calendar uses the simulation risk table's snapshot date when displaying simulation campaigns, instead of mixing it with the unrelated legacy Gold inventory date.
- Where detailed PO rows are not loaded into the calendar, it now shows PO detail as unavailable and displays overdue PO units from the matched risk record rather than falsely showing zero open POs.

## Important interpretation
- Source data is synthetic simulation data and inventory is a dated snapshot, not live stock.
- The recovery percentage and exposure window remain explicit what-if assumptions.
- Applying a scenario changes only the simulator's UI state; it does not update inventory, purchase orders, campaigns, or operational systems.

## Validation performed
- Python compilation passed for the updated simulator service and API.
- Recommendation Simulator backend tests: 8 passed.
- Frontend TypeScript project build (`tsc -b`) passed.
- Vite production bundling could not be validated in this Linux workspace because the uploaded node_modules is missing the platform-specific `@rollup/rollup-linux-x64-gnu` optional package. Run `npm install` then `npm run build` on the Windows development machine.
- Live Databricks calls were not available in this editing session; verify table permissions and `/api/v1/simulator/inputs` in the user's workspace.
