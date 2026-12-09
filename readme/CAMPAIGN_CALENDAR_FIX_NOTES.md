# Campaign Calendar correction

## Changes
- Replaced the demo-ranked `campaign_risk_analysis.campaign_risk_level` label as the source of severity. Severity is recalculated from the matching campaign risk row's SKU/store inventory snapshot, 28-day average daily demand, campaign dates, planned quantity and reorder level.
- Forecasts baseline stock depletion between the inventory snapshot date and campaign start. Campaign demand uses the greater of planned campaign quantity and baseline demand across the campaign duration.
- Treats overdue PO quantities as unavailable until receipt is evidenced; does not add outstanding quantities to on-hand stock.
- Splits HIGH RISK from MONITOR and excludes completed campaigns from the active at-risk KPI.
- Shows completed historical promotion events from `promotion_performance` in the calendar while keeping them separate from the planned campaign count and campaign risk register.
- Defaults the calendar to the first campaign month instead of a hard-coded December 2026 date.
- Labels the projected stock at campaign start and inventory snapshot date explicitly.

## Important data interpretation
- A completed count of zero is valid if no planned campaign is complete and `promotion_performance` contains no ended/complete promotions. The UI must not fabricate completed campaigns.
- Inventory snapshot date is historical evidence, not live inventory. Campaign risk is an estimate based on that snapshot and demand assumptions.
- Detailed simulation PO rows are not currently loaded into the Campaign Calendar endpoint. The UI therefore does not treat outstanding PO quantities as available stock and does not invent PO counts.

## Validation
- Frontend TypeScript build (`tsc -b`): passed.
- Backend Python compilation: passed.
- Vite bundling could not be verified in this Linux environment because the available dependency tree lacks `@rollup/rollup-linux-x64-gnu` (platform-specific optional dependency). On Windows, run `npm install` and `npm run build` in `frontend`.
- No live Databricks query was available during this patch; validate the live campaign counts and risk distribution after deployment.
