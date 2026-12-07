# Retail Nexus AI – Pages 3 & 4 data connection

Updated only:
- `src/PromotionRiskCentre.tsx`
- `src/AIInvestigation.tsx`
- `src/App.tsx` (passes the live dashboard payload and selected risk between the two pages)

## Data flow
- Promotion Risk Centre consumes the existing `GET /api/v1/dashboard/overview` response already loaded by `App.tsx`.
- Inventory risk rows are built from `inventory_risks`; purchase-order rows from `purchase_order_analytics`.
- Selecting a row opens its evidence drawer. “Open 7-Agent Investigation” passes that exact selected source record into AI Investigations.
- AI Investigations calls `GET /api/v1/agents/analyze?limit=100` and renders returned findings by specialist agent.
- Contextual Copilot calls `POST /api/v1/copilot/ask` with the selected risk and source-record context.
- Existing CSS class names and page layout structure have been retained.

No backend files, Databricks tables, or other frontend pages were changed.

## Verify locally
From `frontend`:
```powershell
npm ci
npm run build
npm run dev
```
