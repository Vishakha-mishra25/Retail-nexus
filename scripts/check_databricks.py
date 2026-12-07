
from backend.app.data_access.databricks_client import (
    open_databricks_connection,
)

TARGET_CATALOG = "retail_nexus"
EXPECTED_SCHEMAS = {"bronze", "silver", "gold", "ops"}

print("Retail Nexus AI — Databricks verification")
print("-" * 50)

with open_databricks_connection() as connection:
    with connection.cursor() as cursor:

        # Step 1: Explicitly select our project catalog
        cursor.execute(f"USE CATALOG `{TARGET_CATALOG}`")

        # Step 2: Verify active catalog
        cursor.execute("SELECT current_catalog()")
        active_catalog = cursor.fetchone()[0]

        print("Active catalog:", active_catalog)

        if active_catalog != TARGET_CATALOG:
            raise RuntimeError(
                f"Expected {TARGET_CATALOG}, got {active_catalog}"
            )

        # Step 3: Verify connected identity
        cursor.execute("SELECT current_user()")
        print("Connected user:", cursor.fetchone()[0])

        # Step 4: Verify project schemas
        cursor.execute(f"SHOW SCHEMAS IN `{TARGET_CATALOG}`")
        schemas = {row[0] for row in cursor.fetchall()}

        print("Schemas found:", sorted(schemas))

        missing = EXPECTED_SCHEMAS - schemas

        if missing:
            raise RuntimeError(
                f"Missing schemas: {sorted(missing)}"
            )

        print("\nDatabricks connectivity: PASSED")
        print("Catalog selection: PASSED")
        print("Schema verification: PASSED")
