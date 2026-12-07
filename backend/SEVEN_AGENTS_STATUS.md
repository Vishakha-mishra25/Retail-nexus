# Retail Nexus AI — Seven-Agent Backend

## Implemented agents

1. **Inventory Intelligence** — scans `demo_gold.inventory_risk` for explicit HIGH/CRITICAL risk levels or positive shortage quantities.
2. **Supply Chain Exception** — scans `demo_gold.purchase_order_analytics` for HIGH/CRITICAL risk, positive delivery delays, or delayed/late/at-risk statuses.
3. **Revenue & Margin Recovery** — screens available business KPI, product, store and sales rows for gross margin below 15%.
4. **Pricing & Markdown** — flags rows only when a discount field is at least 20% and a gross-margin field is below 15%. It does not calculate an optimal price.
5. **Root-Cause Analysis** — creates linked investigation hypotheses from specialist findings. It does not claim causal proof.
6. **Decision & Orchestration** — ranks and summarizes findings across specialists and recommends human-governed review.
7. **Verification & Learning** — summarizes decision workflow statuses and explicitly does not equate workflow completion with measured business impact.

## APIs

All business APIs remain protected by the existing bearer-token authentication.

- `GET /api/v1/agents/registry` — lists the seven registered agents.
- `GET /api/v1/agents/analyze` — executes all seven agents and returns findings, evidence, source availability and limitations.
- Existing orchestration API remains available and consumes the updated `AgentService`.

Example:
`GET /api/v1/agents/analyze?limit=100&offset=0`

## Data access and safety

- Reads the existing `retail_nexus.demo_gold` tables through `CatalogRepository`.
- Reads decision workflow records through the existing `DecisionService`.
- Each Gold table is currently read through `get_table_preview(..., limit=100)`. This is a bounded preview, not a full-table scan.
- Missing/unavailable tables are surfaced in `dataset_status`; the service does not invent findings.
- No Databricks tables are written or modified.
- No inventory, pricing, purchase-order or promotion actions are executed.
- Human approval remains required for operational recommendations.

## Heuristics

The 15% margin and 20% discount thresholds are screening defaults, not learned model parameters or universal retail rules. Validate and tune them with business owners before production use.

## Apply

Merge the `backend` folder into the project root. Keep your existing `.env` file and local SQLite databases; they are intentionally not included in this archive.

Start from the project root:
```powershell
python -m uvicorn backend.app.main:app --reload
```

Log in using the existing authentication flow, then call the endpoints with the bearer token.
