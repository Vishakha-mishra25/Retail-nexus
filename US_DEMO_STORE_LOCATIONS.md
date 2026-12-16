# US demo store labels

The Promotion Planner and Recommendation Simulator now show US demo locations for STORE001–STORE017.
Store IDs are unchanged, so SKU/store joins and relationships remain intact.

Important: this is an application-layer display mapping for the demo. It does not rewrite the underlying Databricks store master or transaction tables. If other dashboards query those tables directly, their raw city/state fields may still show the previous locations. A coordinated Databricks master-data update should be done separately after confirming the affected schemas and tables.

The project archive intentionally excludes `.env`, virtual environments, `.git`, `node_modules`, and generated build output. Recreate local dependencies and configure secrets from `.env.example`.
