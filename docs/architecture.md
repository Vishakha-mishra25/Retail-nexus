# Architecture decisions

- Databricks Unity Catalog + Delta Lake is the data warehouse.
- Local FastAPI owns APIs and business workflow enforcement.
- React/TypeScript is the manager UI.
- Numeric business calculations are deterministic and testable; LLM use is optional.
- Synthetic data and simulated external actions must be clearly labelled.

## Data layers
- `retail_nexus.bronze`: ingested source-shaped data.
- `retail_nexus.silver`: validated and standardized data.
- `retail_nexus.gold`: decision-ready business datasets.
- `retail_nexus.ops`: recommendations, approvals, audit and verification records.

## Security
- No secrets in source control.
- No automatic network calls at application startup.
- Use least-privilege approved Databricks credentials.
- The backend enforces approval requirements for high-impact actions.
