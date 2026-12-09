# Retail Nexus AI — integration update

This update is based on the uploaded project archive and preserves the existing React layout and component structure.

## Changes in this update
- Kept the Executive Command Centre dashboard connected to `/api/v1/dashboard/overview` and the `DATABRICKS_DEMO_GOLD` response shape.
- Improved the Recommendation Simulator's product price/stock/demand field mapping to tolerate common source-column variants and derive a unit price from revenue/units only when a direct price field is absent.
- Removed the unsupported automatic 8% demand uplift from the simulator. The scenario now changes price/margin while keeping source-backed demand and stock fixed until the ML forecasting phase is implemented.
- Restored the simulator's intended two-column baseline/scenario comparison layout.
- Added consistent enterprise styling for the Agent Control Room approval section and orchestration flow.
- Added explicit loading feedback to the AI Investigation agent-analysis panel.
- Replaced the Campaign Calendar's hardcoded risk examples with records from the dashboard API.

## Run locally
1. Restore your local backend `.env` from your secure local copy (it is intentionally not included in this archive).
2. Backend: activate your existing virtual environment and start FastAPI using your normal project command.
3. Frontend: `cd frontend`, run `npm ci`, then `npm run dev`.
4. Confirm `VITE_API_BASE_URL` points to the running FastAPI host if it is not `http://127.0.0.1:8000`.

## Important boundaries
- Campaign scheduling remains a local draft because the backend does not currently expose a campaign-write endpoint.
- The simulator is a transparent what-if calculation, not an ML forecast and does not write changes to Databricks.
- The seven-agent UI consumes the existing agent/recommendation/approval/orchestration APIs. This update does not claim all seven specialist models are implemented; that remains in the planned AI phase.
- The uploaded archive did not include `node_modules`; dependency installation/build verification could not be completed in this environment.
