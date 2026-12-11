# Retail Nexus AI — Engineering Foundation

Local development: Windows + VS Code. Data warehouse: AWS Databricks.

This starter provides a FastAPI backend, React/TypeScript frontend, local automated tests, configuration templates, and separate modules for data access, agents, approvals, recommendations, and verification. It is a development foundation, not a production deployment.

## Prerequisites
- Windows 10/11
- Python 3.11 recommended
- Node.js LTS (includes npm)
- VS Code
- Approved access to AWS Databricks and a SQL Warehouse
- Amazon Bedrock access to the configured Claude model

## Backend setup (PowerShell, from repository root)
```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -e ".[dev]"
Copy-Item .env.example .env
# Add the Bedrock settings from backend/.env.bedrock.example to .env
pytest
uvicorn backend.app.main:app --reload
```
If PowerShell blocks activation:
```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

Open `http://127.0.0.1:8000/health` and `http://127.0.0.1:8000/docs`.
Expected health response:
`{"status":"ok","service":"retail-nexus-api","environment":"development"}`

## Frontend setup (second PowerShell terminal)
```powershell
cd frontend
npm install
npm run dev
```
Open the URL printed by Vite, usually `http://localhost:5173`.

## Amazon Bedrock / Claude configuration

The application uses Amazon Bedrock as its only hosted LLM provider. Configure:
- `LLM_ENABLED=true`
- `LLM_PROVIDER=bedrock`
- `AWS_REGION=us-east-1`
- `BEDROCK_MODEL_ID=us.anthropic.claude-sonnet-4-6`
- AWS credentials through the standard boto3 credential chain or an approved IAM role.

The AWS principal needs `bedrock:InvokeModel` permission and access to the selected Claude inference profile. See `backend/BEDROCK_SETUP.md`.

## Databricks configuration
Edit `.env` locally only after confirming approved credentials and connection details:
- `DATABRICKS_SERVER_HOSTNAME`: workspace hostname only, without `https://`
- `DATABRICKS_HTTP_PATH`: HTTP path from the SQL Warehouse's Connection Details
- `DATABRICKS_TOKEN`: approved development token, if permitted by company policy
- `DATABRICKS_CATALOG=retail_nexus`
- `DATABRICKS_SCHEMA=gold`

Prefer organization-approved OAuth/service-principal authentication for shared or production use. Never commit `.env`, put credentials in source code, or paste tokens into chat. Local tests intentionally do not require Databricks credentials.

## Layout
- `backend/app/api/`: API routers
- `backend/app/core/`: configuration
- `backend/app/data_access/`: Databricks boundary
- `backend/app/services/`: business services
- `backend/app/agents/`: specialist agents
- `backend/app/recommendations/`: ranking and policy checks
- `backend/app/approvals/`: human approvals
- `backend/app/verification/`: KPI/outcome verification
- `databricks/`: notebook, SQL, and job assets
- `frontend/`: React application
- `tests/unit/`, `tests/integration/`, `tests/e2e/`: separate test levels
- `docs/`: architecture and testing decisions

## Engineering rules
1. Only use `retail_nexus` project objects; never overwrite company tables.
2. Keep secrets out of source control.
3. Keep numeric business calculations deterministic and unit-tested.
4. LLM output is not the source of truth for numeric calculations.
5. High-impact actions require server-side approval checks.
6. Clearly label synthetic data and simulated actions.
7. Add tests and verification steps for each feature.
