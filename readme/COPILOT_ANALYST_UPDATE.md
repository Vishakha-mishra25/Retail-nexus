# Retail Nexus AI Copilot / Claude update

## What changed

- The Copilot now separates greetings, normal questions, investigations and explicit report requests.
- A greeting such as `hi` is answered conversationally and does not trigger a report or a Databricks scan.
- The backend retrieves the campaign plan, inventory risk, purchase orders, product performance, store performance, historical promotion performance and sales performance from `demo_gold`, plus the decision feed from `gold`.
- Campaigns are matched to inventory and purchase orders by product/SKU and store. The derived risk status is a screening signal and includes missing-match warnings.
- Inventory snapshot dates are carried into the evidence. Open purchase orders are not treated as received stock.
- Claude receives a structured evidence context and mode-specific instructions. It is asked to answer normally for chat, investigate for analysis questions, and produce a full management report only when the user requests one.
- React now renders Markdown headings, bold text, lists, numbered actions, code blocks and tables instead of showing raw Markdown markers.
- Copilot charts are calculated by the backend from retrieved records and displayed separately from the LLM narrative.
- Fixed the existing TypeScript prop/optional-value errors in AI Investigation and Recommendation Simulator.
- Added boto3/botocore to the base project dependencies.

## Bedrock configuration

Use `backend/.env.bedrock.example` as a reference. Merge these values into your local `backend/.env` (do not overwrite other application settings):

```dotenv
LLM_ENABLED=true
LLM_PROVIDER=bedrock
AWS_REGION=us-east-1
BEDROCK_MODEL_ID=us.anthropic.claude-sonnet-4-6
LLM_MAX_OUTPUT_TOKENS=6000
LLM_TIMEOUT_SECONDS=90
LLM_MAX_RETRIES=2

# Add only newly rotated credentials if your company permits static keys.
# Prefer AWS IAM Identity Center, an AWS profile, temporary credentials,
# or an attached IAM role where available.
AWS_ACCESS_KEY_ID=YOUR_NEW_ACCESS_KEY
AWS_SECRET_ACCESS_KEY=YOUR_NEW_SECRET_KEY
# AWS_SESSION_TOKEN=YOUR_TEMPORARY_SESSION_TOKEN
```

Required IAM permission: `bedrock:InvokeModel` for the chosen inference profile/model. Ensure Claude Sonnet 4.6 is enabled/available to the AWS account in `us-east-1`.

Install backend dependencies from the project root:

```powershell
pip install -e ".[dev]"
```

Or, if you only need the Bedrock additions in an existing environment:

```powershell
pip install --upgrade boto3 botocore
```

## Start the application

Backend (from project root):

```powershell
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
cd frontend
npm install
npm run dev
```

## Suggested Copilot acceptance checks

1. `hi` -> short natural greeting, no report.
2. `What is the biggest campaign risk?` -> direct answer with evidence and source dates.
3. `Why is campaign MKT-SYN-0001 at risk?` -> campaign/SKU/store-level explanation, inventory match and PO evidence.
4. `What should we do urgently?` -> prioritized action list with triggers and closure evidence.
5. `Generate a detailed executive risk report` -> full report with summary, risk snapshot, findings, root causes, urgent work, recommendations, financial impact where calculable, monitoring and data limitations.
6. `What about the second campaign?` -> uses recent conversation context.

## Important limitations

- Databricks reads use bounded previews (up to 5,000 rows per source table). The report includes table row counts and calculated summaries for all rows returned by those reads. If a table contains more than 5,000 rows, the current adapter preview is not a complete table scan.
- The Copilot computes campaign-to-inventory/PO matching across all rows returned by those bounded reads. It does not treat the inventory snapshot as live.
- Financial forecasts are not invented. The model must say when the connected fields do not support a reliable calculation.
- This code update does not verify the user's AWS credentials, Bedrock model access or live Databricks connection. Those require running the application in the user's environment.
