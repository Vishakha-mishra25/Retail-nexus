# Test strategy

- Unit: calculations, policy checks, agent decisions, configuration.
- Data quality: schema, nulls, duplicates, valid keys, date rules.
- Integration: opt-in Databricks reads/writes against `retail_nexus` only.
- API: request validation, response contracts, error behavior, permissions.
- E2E: risk detected -> recommendation -> approval -> simulated action -> verification.
- Regression: run the complete suite before each demo/release.

Never treat synthetic scenario outcomes as real savings or production accuracy.
