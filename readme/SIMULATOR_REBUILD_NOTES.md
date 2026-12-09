# Recommendation Simulator rebuild

## Intended workflow
1. Select a risk in Promotion Risk Centre.
2. Open AI Investigations and review the findings.
3. Select **Simulate AI Recommendation**. The selected investigation recommendation is now passed to the simulator and persisted for the current browser session.
4. Review the original risk, recommended action, source evidence, and any financial impact values supplied by the investigation.
5. Select **Apply to Simulation** to activate the what-if view. This does not write to Databricks or execute operational actions.

## Changes
- Replaced independent SKU/discount scenario controls with an investigation-led simulation page.
- Fixed the App navigation callback so the recommendation payload from AI Investigations is retained and passed into the simulator.
- Carried risk ID, SKU, store ID, source record, priority, agent name, root cause and evidence into the simulator.
- Added source-evidence panels for product economics, inventory, supplier/PO and row coverage.
- Financial benefit metrics are displayed only when the investigation payload contains explicit financial-impact fields (revenue protected, recovered units, gross-profit improvement). The UI does not invent an uplift or treat purchase-order value as revenue.
- Apply to Simulation is a what-if state only; it does not update Databricks or operational systems.

## Verification
- TypeScript project build (`tsc -b`) passed.
- Full Vite production build could not run in this Linux packaging environment because the uploaded `node_modules` does not contain Rollup's Linux optional native package. Reinstall frontend dependencies on the development machine (`cd frontend && npm install`) before running `npm run build`.
- Backend files were not changed.

## Financial impact contract still needed from investigation agents
To show quantified business benefit, the selected finding should return a `financial_impact` object with evidence-backed fields such as:
- `revenue_at_risk`
- `revenue_protected`
- `gross_profit_at_risk`
- `gross_profit_improvement`
- `recovered_units`
- `recommended_date`

Each value should include a source/assumption explanation and confidence. If the agents do not produce a defensible value, the simulator explicitly displays it as unavailable rather than fabricating a benefit.
