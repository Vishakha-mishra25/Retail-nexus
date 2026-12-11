# Retail Nexus AI – 2-hour data loading policy

## Expected behavior
- On successful login, the app loads the dashboard overview and preloads Agent Control Room data, recommendations, approvals, and Promotion Planner SKU/store options.
- Navigating to those pages should use the preloaded session cache rather than start another Databricks request.
- A full browser refresh requests fresh dashboard data with `refresh=true` and refreshes the supporting preloaded datasets.
- In an open session, the dashboard checks for new data every 2 hours. The normal scheduled request uses `refresh=false`, allowing the backend's 2-hour cache to serve the existing snapshot until it expires.
- The `retail-nexus-dashboard-refresh` browser event forces a fresh read.

## Backend cache
The dashboard overview is cached in-process for 2 hours. Cache is per Render process/instance. A forced refresh bypasses it.

## Important limitation
The Simulator still requests SKU-specific evidence when a particular recommendation/SKU is selected because that API is parameterized by SKU, store and optional PO. This avoids loading every SKU's full transactional history during login. The main inventory, PO, campaign, risk and recommendation datasets are already loaded in the dashboard overview.

## Verification
- `python -m compileall backend`
- `cd frontend && npm ci && npm run build`
- After deployment, inspect Network tab: there should be one overview request at login, supporting preloads at login, no repeat requests just from navigating to the cached pages, and no automatic overview request before 2 hours.
