# Retail Nexus consistency update

## Changes
- Added `frontend/src/campaignLifecycle.ts` as the shared campaign portfolio and lifecycle calculation.
- Executive Command Centre and Campaign Calendar now use the same deduplicated campaign IDs from `marketing_campaign_plan` + `marketing_campaign_plan_sim`.
- Demo lifecycle date is fixed at **2026-12-18**:
  - End date before Dec 18: Completed
  - Campaign spans Dec 18: In Progress
  - Start date after Dec 18: Planned
- Campaign Calendar no longer displays At Risk statuses or a risk register section. Historical risk evidence remains in the Promotion Risk Centre and is still available in selected campaign detail as historical evidence.
- Campaign Calendar summary uses the same portfolio status counts as the Executive KPI.
- Inventory evidence date is derived from the latest real snapshot available in the connected inventory tables. It is not fabricated or changed to Dec 18.
- Dashboard API cache now honors `refresh=true` and has a 60-second TTL rather than silently returning a two-hour-old payload.
- Revenue chart hover tooltips show the exact USD revenue and gross-profit values for the selected date/month.

## Important demo configuration
The campaign lifecycle helper uses `CAMPAIGN_DEMO_AS_OF_DATE = "2026-12-18"`. After the presentation, change this to a server-provided business as-of date or the actual current date.

## Data integrity
No Databricks source records were modified. The 43 standard campaign rows and simulation-aligned campaign rows remain separate source datasets and are combined by unique `campaign_id` for the portfolio. Inventory snapshot dates remain those recorded in Databricks.

## Verification
- Backend `dashboard_service.py` passed Python syntax compilation.
- Frontend production build was not completed in this environment because frontend dependencies/types are unavailable here. Run `npm ci` and `npm run build` locally before deployment.
- `.env`, `.git`, virtual environments, node_modules, and generated caches are excluded from this ZIP.
