# Recommendation Simulator revenue fix

## What changed
- The simulator now falls back to the exact selected SKU/store risk record when the inputs API has no matching inventory row.
- Selling price, unit cost, on-hand stock, daily demand and overdue PO quantity can therefore be read from the selected risk evidence.
- Delayed PO exposure is estimated from overdue quantity and observed daily demand within the user-selected exposure window.
- The model also estimates the demand gap over that window against on-hand stock; overdue purchase orders are not counted as available inventory.
- Revenue at risk, revenue protected, gross profit protected and recovered units are calculated when the required numeric evidence exists.
- The model remains a planning estimate and does not write to Databricks or operational systems.

## Validation
- TypeScript project build check (`tsc -b`): passed.
- Backend simulator tests: 8 passed.
- Live Databricks execution was not available in this environment; verify with the connected workspace after replacing the source files.
