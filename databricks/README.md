Use the existing AWS Databricks workspace and SQL Warehouse. Project catalog:
`retail_nexus`, with `bronze`, `silver`, `gold`, and `ops` schemas.

Keep notebooks focused on data engineering and validation. Application logic belongs in
backend modules so it can be unit-tested locally. Do not create AWS storage or IAM resources
without company approval.
