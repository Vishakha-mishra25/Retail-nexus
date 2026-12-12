# Executive Command Centre KPI Drill-Down

The Executive Command Centre retains its eight existing business KPIs. Each KPI card now shows a double-click hint and opens a dedicated explanatory modal on double-click.

Each modal explains:
- What the KPI measures.
- How it is calculated or interpreted.
- Why it matters to a retail manager.
- What action or decision the manager should take.
- Supporting rows from the relevant connected dashboard data, when the API provides them.

The Campaigns in Portfolio modal includes a promotion approval checklist covering product/store/date setup, available stock, demand, confirmed replenishment, supplier delivery, discount and margin, store readiness, and risk simulation.

Important data semantics:
- Campaign count is distinct campaign IDs across original and simulation-aligned plan tables.
- A purchase order may contain multiple PO lines; high-risk PO count should not be compared with total PO count without confirming whether the backend counts orders or lines.
- Completed campaign status does not by itself prove campaign success or realised ROI.
- Estimated risk exposure is not actual lost revenue or guaranteed savings.
- The modal shows a clear empty state when supporting detail rows are not included in the dashboard API response.

Frontend build was not run because the TypeScript dependency was unavailable in this execution environment. Run `npm ci` then `npm run build` in `frontend` before deployment.
