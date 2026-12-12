# Executive Command Centre update

- Replaced generic summary KPIs with campaign portfolio, completed campaigns, campaigns requiring attention, and delayed purchase-order lines.
- Portfolio count combines the original and simulation campaign plans and de-duplicates by campaign_id.
- Campaign risk distribution and priority-risk panels now use campaign-level risk assessments rather than mixing in every inventory-position risk record.
- Renamed the misleading Campaign ROI Lift panel to Priority Campaign Risks. Exposure is explicitly labelled estimated and is not presented as realised ROI.
- Fixed the revenue/profit chart scaling mismatch and groups rows by available sales period/date before plotting.
- Removed technical Demo Gold labels from the executive-facing heading and data connection card.
- Preserved the Campaign Calendar changes from the preceding update.

Validation: backend Python syntax passed. Frontend production build could not be completed in this environment because dependency installation did not finish; run `npm ci` and `npm run build` locally before deployment.
