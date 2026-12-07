# Campaign Calendar Databricks integration

This update keeps the original `marketing_campaign_plan` and historical promotion outcomes separate.
The dashboard API now optionally reads these additional `demo_gold` tables:
- `marketing_campaign_plan_sim`
- `campaign_risk_analysis`
- `campaign_recommendations`

The Campaign Calendar prefers `marketing_campaign_plan_sim` when it contains rows, and joins
risk/recommendation rows by `campaign_id`. It displays the SQL-generated risk classification,
reason, recommended action, recommendation reason, and approval status. If the simulation plan
is absent/empty, it falls back to the original `marketing_campaign_plan`.

No campaign plan, risk table, recommendation table, approval state, or Databricks data is modified
by the frontend integration. Dashboard refresh can be triggered with the existing
`retail-nexus-dashboard-refresh` browser event.

Security note: `.env` and local virtual environments are deliberately excluded from this
handoff archive. Use your local `.env` and rotate any credentials that were previously shared.
