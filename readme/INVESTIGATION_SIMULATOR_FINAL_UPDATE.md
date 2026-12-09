# Investigation-to-Simulator workflow update

## What changed

- AI Investigation now consolidates distinct actionable findings from all returned specialist agents into a prioritized remediation plan instead of handing only the single highest-priority finding to the simulator.
- The plan carries each action, source agent, priority, rationale, evidence, and human-approval requirement into the simulator navigation payload.
- The simulator displays the complete plan and lets the user choose which carried-forward intervention to simulate. Changing the intervention resets the applied-preview state.
- Existing SKU/store-scoped financial scenario calculations remain based on connected inventory, sales, product economics, and purchase-order evidence, with explicit recovery and exposure assumptions.

## Important calculation boundaries

- Revenue exposure is estimated only when the connected data provides a numeric risk-unit driver (inventory shortage, promotional demand gap, or dated sales velocity over the supplier-delay window) and a selling price.
- Revenue protected = estimated at-risk units × selected recovery assumption × selling price.
- Gross profit protected = estimated recoverable units × (selling price − unit cost).
- The recovery percentage and exposure window are scenario assumptions, not a forecast or guarantee.
- If source data has no usable numeric risk-unit driver, the simulator will say so. It will not convert PO order value or aggregate lifetime sales into lost revenue.
- Applying the scenario only activates a local what-if comparison; it does not write to Databricks or execute operational actions.

## Validation performed in this packaging environment

- Frontend TypeScript project check: passed (`npx tsc -b --pretty false`).
- Backend pytest collection: blocked because this environment does not have the `openai` package installed (`ModuleNotFoundError: openai`).
- Live Databricks financial figures and end-to-end browser navigation have not been verified here; validate against the workspace after installing the project's declared dependencies and configuring the local environment.
