# Retail Nexus AI — Frontend Integration

## Connected data flow
- React/Vite frontend calls FastAPI using `VITE_API_BASE_URL`.
- `main.tsx` attaches the current `rn_access_token` bearer token to protected `/api/v1/*` requests.
- Executive dashboard fetches `GET /api/v1/dashboard/overview` once after login.
- The returned `demo_gold` data is passed into the dashboard, Promotion Planner, Promotion Risk Centre, AI Investigation, Recommendation Simulator and Campaign Calendar.
- Agent Control Room uses `GET /api/v1/agents/analyze`, `GET /api/v1/recommendations`, and approval endpoints.
- Agent orchestration uses `POST /api/v1/orchestration/run`.
- Copilot uses `POST /api/v1/copilot/ask`.

## Environment
Create `frontend/.env` (or use the repository root convention configured by Vite) with:
`VITE_API_BASE_URL=http://127.0.0.1:8000`

## Important behavior boundaries
- KPI cards, sales chart, promotion summaries, inventory/purchase-order risks, product inputs and campaign records are populated from the dashboard API response.
- Promotion Planner and Recommendation Simulator perform transparent client-side what-if calculations using live product/inventory inputs. They are not ML forecasts and do not write changes to Databricks.
- Campaign Calendar reads promotion rows from Databricks. Creating a new campaign is a local frontend draft because the current API routes do not expose a campaign-write endpoint.
- Agent findings and Copilot answers are retrieved from their backend endpoints. They are not hardcoded demo narratives.
- If a field is not present in the API response, the UI shows a neutral fallback rather than inventing a business value.

## Run
From `frontend/`:
1. `npm install`
2. `npm run dev`
3. Sign in through the existing Retail Nexus login screen.
