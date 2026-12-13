# Campaign-scoped AI investigation update

## What changed

- Added `POST /api/v1/agents/campaign/{campaign_id}/investigate`.
- The endpoint retrieves the selected campaign from `demo_gold.marketing_campaign_plan_sim` and gathers exact SKU/store evidence from `bronze.sim_products`, `bronze.sim_inventory`, `bronze.sim_sales_daily`, and `bronze.sim_purchase_orders`.
- Seven specialist evidence summaries are built from the retrieved records. Claude on Amazon Bedrock receives the evidence and specialist findings to produce cross-functional root-cause reasoning, a no-action assessment, recommended and alternative actions, prevention steps, financial impact, confidence, and missing information.
- The investigation is fresh per request and does not use the previous generic agent workspace cache.
- No campaign risk or recommendation rows are manually written by this endpoint. No operational action is executed. Human approval remains required.
- Campaign Calendar now has a **Run AI Investigation** action on a selected campaign, which opens the campaign-scoped investigation page.

## Required runtime configuration

Set these backend environment variables and provide AWS credentials through the standard boto3 credential chain or IAM role:

```env
LLM_ENABLED=true
LLM_PROVIDER=bedrock
AWS_REGION=us-east-1
BEDROCK_MODEL_ID=us.anthropic.claude-sonnet-4-6
```

Also configure the Databricks SQL Warehouse connection and application authentication settings as before. Do not put real credentials in this project ZIP or commit them to source control.

If Bedrock is not configured or unavailable, the endpoint returns an error instead of presenting deterministic output as Claude-generated AI reasoning.

## Data and calculation safeguards

- Historical sales are summarized from the retrieved matching SKU/store rows; the returned row count is visible in evidence.
- Inventory and PO records retain their source dates/statuses. Historical delays are not described as current delays.
- Projected stock is calculated as recorded stock minus baseline demand over the campaign duration minus planned campaign quantity. This is a scenario assumption, not a demand forecast.
- Campaign revenue and gross profit are conditional on all planned units selling at the planned discounted price.
- The model is instructed not to invent demand uplift, stock availability, delivery dates, savings, or causal certainty.

## Validation

- Python compilation passed.
- `python -m pytest backend/tests -q`: 25 passed.
- Frontend production build could not be run in this environment because frontend dependencies were not available locally and package installation timed out. Run `npm ci && npm run build` in the frontend directory before deployment.
