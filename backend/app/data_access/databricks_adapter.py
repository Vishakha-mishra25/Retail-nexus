from typing import Any

from backend.app.core.config import Settings, get_settings
from backend.app.data_access.databricks_client import open_databricks_connection


class DatabricksAdapter:
    """Databricks implementation of the warehouse-neutral adapter contract."""

    ALLOWED_SCHEMAS = {
    "bronze", "silver", "gold", "ops",
    "demo_bronze", "demo_silver", "demo_gold",
}

    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.catalog = self.settings.databricks_catalog

    @staticmethod
    def _validate_identifier(value: str, label: str) -> str:
        if not value or not value.replace("_", "").isalnum():
            raise ValueError(f"Invalid {label}.")
        return value

    def _schema(self, schema: str) -> str:
        if schema not in self.ALLOWED_SCHEMAS:
            raise ValueError(f"Schema '{schema}' is not an approved Retail Nexus schema.")
        return schema

    def get_active_catalog(self) -> str:
        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(f"USE CATALOG `{self.catalog}`")
                cursor.execute("SELECT current_catalog()")
                return cursor.fetchone()[0]

    def list_schemas(self) -> list[str]:
        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(f"SHOW SCHEMAS IN `{self.catalog}`")
                return [
                    row[0] for row in cursor.fetchall()
                    if row[0] in self.ALLOWED_SCHEMAS
                ]

    def list_tables(self, schema: str) -> list[str]:
        schema = self._schema(schema)
        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(f"SHOW TABLES IN `{self.catalog}`.`{schema}`")
                return [row[1] for row in cursor.fetchall()]

    def get_table_preview(
        self, schema: str, table: str, limit: int = 10
    ) -> list[dict[str, Any]]:
        schema = self._schema(schema)
        table = self._validate_identifier(table, "table name")
        if not 1 <= limit <= 20000:
            raise ValueError("Preview limit must be between 1 and 20000.")

        qualified = f"`{self.catalog}`.`{schema}`.`{table}`"
        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(f"SELECT * FROM {qualified} LIMIT {int(limit)}")
                columns = [item[0] for item in cursor.description]
                return [dict(zip(columns, row)) for row in cursor.fetchall()]
    
    def get_table_rows_by_column(
        self, schema: str, table: str, column: str, value: str, limit: int = 1000
    ) -> list[dict[str, Any]]:
        """Query an exact, validated column/value pair using bound parameters."""
        schema = self._schema(schema)
        table = self._validate_identifier(table, "table name")
        column = self._validate_identifier(column, "column name")
        if value is None or not str(value).strip():
            raise ValueError("A non-empty filter value is required.")
        if not 1 <= limit <= 1000:
            raise ValueError("Row limit must be between 1 and 1000.")

        qualified = f"`{self.catalog}`.`{schema}`.`{table}`"
        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(f"SELECT * FROM {qualified} LIMIT 0")
                available = {str(item[0]).casefold(): str(item[0]) for item in (cursor.description or [])}
                actual_column = available.get(column.casefold())
                if not actual_column:
                    return []
                cursor.execute(
                    f"SELECT * FROM {qualified} WHERE LOWER(CAST(`{actual_column}` AS STRING)) = LOWER(:value) LIMIT {int(limit)}",
                    {"value": str(value).strip()},
                )
                names = [item[0] for item in cursor.description]
                return [dict(zip(names, row)) for row in cursor.fetchall()]

    def get_table_rows_by_sku(
        self, schema: str, table: str, sku: str, limit: int = 100
    ) -> list[dict[str, Any]]:
        schema = self._schema(schema)
        table = self._validate_identifier(table, "table name")
        if not sku or not sku.strip():
            raise ValueError("SKU is required.")
        if not 1 <= limit <= 100:
            raise ValueError("SKU query limit must be between 1 and 100.")

        qualified = f"`{self.catalog}`.`{schema}`.`{table}`"
        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                # Discover the available SKU key instead of assuming every Gold
                # table has the same column layout.
                cursor.execute(f"SELECT * FROM {qualified} LIMIT 0")
                available = {str(item[0]).casefold(): str(item[0]) for item in (cursor.description or [])}
                candidates = ("sku", "product_sku", "product_id", "item_sku")
                columns = [available[key] for key in candidates if key in available]
                if not columns:
                    return []

                predicate = " OR ".join(
                    f"LOWER(CAST(`{column}` AS STRING)) = LOWER(:sku)"
                    for column in columns
                )
                cursor.execute(
                    f"SELECT * FROM {qualified} WHERE ({predicate}) LIMIT {int(limit)}",
                    {"sku": sku.strip()},
                )
                names = [item[0] for item in cursor.description]
                return [dict(zip(names, row)) for row in cursor.fetchall()]

    @staticmethod
    def _select_sku_column(available: dict[str, str]) -> str | None:
        """Choose one canonical SKU key; product_id is legacy fallback only."""
        return next(
            (
                available[key]
                for key in ("sku_id", "sku", "product_sku", "item_sku", "product_id")
                if key in available
            ),
            None,
        )

    def get_simulator_rows(
        self,
        schema: str,
        table: str,
        sku: str,
        store_id: str | None = None,
        limit: int = 1000,
    ) -> list[dict[str, Any]]:
        """Read exact SKU-scoped simulator evidence; never fall back to aggregates."""
        schema = self._schema(schema)
        table = self._validate_identifier(table, "table name")
        if not sku or not sku.strip():
            raise ValueError("SKU is required.")
        if not 1 <= limit <= 1000:
            raise ValueError("Simulator query limit must be between 1 and 1000.")

        qualified = f"`{self.catalog}`.`{schema}`.`{table}`"
        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(f"SELECT * FROM {qualified} LIMIT 0")
                available = {
                    str(item[0]).casefold(): str(item[0])
                    for item in (cursor.description or [])
                }
                # Some demo source tables carry multiple SKU aliases (sku_id,
                # sku, product_sku, item_sku). These aliases are not always populated
                # consistently, so match the requested SKU against any dedicated SKU
                # alias. Never OR product_id into that predicate when a dedicated SKU
                # column exists: product_id may be a different identifier domain.
                dedicated_sku_columns = [
                    available[key]
                    for key in ("sku_id", "sku", "product_sku", "item_sku")
                    if key in available
                ]
                sku_columns = dedicated_sku_columns or (
                    [available["product_id"]] if "product_id" in available else []
                )
                if not sku_columns:
                    return []

                # SKU identifiers may be represented as SKU01549 or SKU-4069
                # across connected source tables. Normalize separators on both
                # sides while keeping the comparison exact otherwise.
                conditions = [
                    f"REGEXP_REPLACE(LOWER(TRIM(CAST(`{column}` AS STRING))), '[-_ ]', '') "
                    "= REGEXP_REPLACE(LOWER(:sku), '[-_ ]', '')"
                    for column in sku_columns
                ]
                parameters: dict[str, Any] = {"sku": sku.strip()}
                store_column = next(
                    (available[key] for key in ("store_id", "store_code", "location_id") if key in available),
                    None,
                )
                if store_id and store_column:
                    conditions.append(f"LOWER(CAST(`{store_column}` AS STRING)) = LOWER(:store_id)")
                    parameters["store_id"] = store_id.strip()
                elif store_id and not store_column:
                    return []

                date_column = next(
                    (
                        available[key]
                        for key in (
                            "snapshot_date", "inventory_snapshot_date", "inventory_date",
                            "sale_date", "transaction_date", "order_date", "date", "event_date",
                        )
                        if key in available
                    ),
                    None,
                )
                order = f" ORDER BY `{date_column}` DESC" if date_column else ""
                query = (
                    f"SELECT * FROM {qualified} WHERE ({' OR '.join(conditions)})"
                    f"{order} LIMIT {int(limit)}"
                )
                cursor.execute(query, parameters)
                names = [item[0] for item in cursor.description]
                fetched = [dict(zip(names, row)) for row in cursor.fetchall()]

                # Defense in depth: some warehouse/proxy execution paths may return
                # a broader result than the parameterized predicate. Never pass an
                # out-of-scope row to campaign agents. For the confirmed
                # sim_inventory schema, product_id is the canonical SKU column.
                if table.casefold() == "sim_inventory" and "product_id" in available:
                    canonical_sku_keys = [available["product_id"]]
                else:
                    canonical_sku_keys = sku_columns

                expected_sku = sku.strip().replace("-", "").replace("_", "").replace(" ", "").casefold()
                expected_store = store_id.strip().casefold() if store_id else None
                scoped_rows = []
                for row in fetched:
                    row_lookup = {str(key).casefold(): value for key, value in row.items()}
                    sku_matches = any(
                        row_lookup.get(str(key).casefold()) is not None
                        and str(row_lookup[str(key).casefold()]).strip().replace("-", "").replace("_", "").replace(" ", "").casefold() == expected_sku
                        for key in canonical_sku_keys
                    )
                    if not sku_matches:
                        continue
                    if expected_store is not None:
                        actual_store = next(
                            (row_lookup.get(key) for key in ("store_id", "store_code", "location_id") if row_lookup.get(key) is not None),
                            None,
                        )
                        if actual_store is None or str(actual_store).strip().casefold() != expected_store:
                            continue
                    scoped_rows.append(row)
                return scoped_rows

    DECISION_TABLE = "sim_decision_feed"

    DECISION_COLUMNS = [
        "decision_id",
        "agent_domain",
        "risk_type",
        "priority",
        "title",
        "product_id",
        "store_id",
        "supplier_id",
        "source_record_id",
        "root_cause",
        "business_risk",
        "recommended_action",
        "evidence",
        "data_environment",
        "requires_human_approval",
        "decision_status",
        "impact_note",
    ]

    @staticmethod
    def _build_decision_filters(filters: dict[str, str]):
        allowed_filters = {
            "priority": "priority",
            "agent_domain": "agent_domain",
            "decision_status": "decision_status",
            "data_environment": "data_environment",
        }

        conditions = []
        parameters = {}

        for key, column in allowed_filters.items():
            value = filters.get(key)
            if value:
                conditions.append(f"`{column}` = :{key}")
                parameters[key] = value

        search_text = filters.get("q")
        if search_text:
            conditions.append(
                "("
                "`decision_id` LIKE :search "
                "OR `title` LIKE :search "
                "OR `risk_type` LIKE :search "
                "OR `product_id` LIKE :search "
                "OR `store_id` LIKE :search "
                "OR `supplier_id` LIKE :search"
                ")"
            )
            parameters["search"] = f"%{search_text}%"

        where_clause = (
            " WHERE " + " AND ".join(conditions)
            if conditions else ""
        )

        return where_clause, parameters

    def get_decisions(
        self,
        filters: dict[str, str],
        limit: int,
        offset: int,
    ) -> list[dict[str, Any]]:
        if not 1 <= limit <= 100:
            raise ValueError("Decision limit must be between 1 and 100.")

        if offset < 0:
            raise ValueError("Decision offset cannot be negative.")

        where_clause, parameters = self._build_decision_filters(filters)

        columns = ", ".join(f"`{column}`" for column in self.DECISION_COLUMNS)

        query = f"""
            SELECT {columns}
            FROM `{self.catalog}`.`gold`.`{self.DECISION_TABLE}`
            {where_clause}
            ORDER BY
                CASE UPPER(priority)
                    WHEN 'CRITICAL' THEN 1
                    WHEN 'HIGH' THEN 2
                    WHEN 'MEDIUM' THEN 3
                    WHEN 'LOW' THEN 4
                    ELSE 5
                END,
                decision_id
            LIMIT {limit}
            OFFSET {offset}
        """

        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(query, parameters)
                columns = [item[0] for item in cursor.description]
                return [
                    dict(zip(columns, row))
                    for row in cursor.fetchall()
                ]

    def get_decision_by_id(
        self, decision_id: str
    ) -> dict[str, Any] | None:
        if not decision_id or len(decision_id) > 256:
            raise ValueError("Invalid decision ID.")

        columns = ", ".join(f"`{column}`" for column in self.DECISION_COLUMNS)

        query = f"""
            SELECT {columns}
            FROM `{self.catalog}`.`gold`.`{self.DECISION_TABLE}`
            WHERE decision_id = :decision_id
            LIMIT 1
        """

        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(query, {"decision_id": decision_id})
                row = cursor.fetchone()

                if row is None:
                    return None

                column_names = [item[0] for item in cursor.description]
                return dict(zip(column_names, row))

    def get_decision_summary(self) -> dict[str, Any]:
        query = f"""
            SELECT
                priority,
                agent_domain,
                decision_status,
                COUNT(*) AS total
            FROM `{self.catalog}`.`gold`.`{self.DECISION_TABLE}`
            GROUP BY priority, agent_domain, decision_status
        """

        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(query)
                columns = [item[0] for item in cursor.description]

                groups = [
                    dict(zip(columns, row))
                    for row in cursor.fetchall()
                ]

        return {
            "total": sum(int(group["total"]) for group in groups),
            "groups": groups,
        }
    def insert_marketing_campaign(self, campaign: dict[str, Any]) -> None:
        """Insert one evaluated, approved campaign into demo_gold planning table."""
        query = f"""
            INSERT INTO `{self.catalog}`.`demo_gold`.`marketing_campaign_plan` (
                campaign_id, campaign_name, product_id, sku_id, store_id,
                planned_start_date, planned_end_date, planned_discount_pct,
                planned_selling_price, campaign_type, marketing_channel,
                campaign_budget, planned_quantity, campaign_status,
                source_file, created_at
            ) VALUES (
                :campaign_id, :campaign_name, :product_id, :sku_id, :store_id,
                CAST(:planned_start_date AS DATE), CAST(:planned_end_date AS DATE),
                :planned_discount_pct, :planned_selling_price, :campaign_type,
                :marketing_channel, :campaign_budget, :planned_quantity,
                :campaign_status, :source_file, CURRENT_TIMESTAMP()
            )
        """
        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(query, campaign)

    def get_sales_history(self) -> list[dict[str, Any]]:
        query = f"""
            SELECT sale_date, total_revenue
            FROM `{self.catalog}`.`demo_gold`.`sales_performance`
            WHERE sale_date IS NOT NULL
            ORDER BY sale_date
        """

        with open_databricks_connection(self.settings) as connection:
            with connection.cursor() as cursor:
                cursor.execute(query)
                columns = [item[0] for item in cursor.description]
                return [
                    dict(zip(columns, row))
                    for row in cursor.fetchall()
                ]
