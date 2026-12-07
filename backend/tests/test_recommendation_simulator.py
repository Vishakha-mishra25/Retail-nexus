from backend.app.recommendations.simulator_service import RecommendationSimulatorService


class FakeRepository:
    def __init__(self):
        self.calls = []
        self.tables = {
            "product_performance": [
                {"sku": "SKU-100", "product_name": "Trail Shoe", "selling_price": 120, "unit_cost": 70, "total_units_sold": 20},
                {"sku": "SKU-200", "product_name": "Other SKU", "selling_price": 80},
                {"product_name": "Unscoped aggregate", "total_units_sold": 9999},
            ],
            "inventory_risk": [
                {"sku": "SKU-100", "store_id": "STORE-A", "stock_quantity": 15},
                {"sku": "SKU-100", "store_id": "STORE-B", "stock_quantity": 8},
                {"sku": "SKU-200", "store_id": "STORE-A", "stock_quantity": 200},
            ],
            "sales_performance": [
                {"sku": "SKU-100", "store_id": "STORE-A", "units_sold": 10},
                {"sku": "SKU-100", "store_id": "STORE-B", "units_sold": 5},
                {"sku": "SKU-200", "store_id": "STORE-A", "units_sold": 400},
            ],
            "purchase_order_analytics": [
                {"sku": "SKU-100", "store_id": "STORE-A", "supplier_name": "Supplier A", "po_id": "PO-1"},
            ],
            "promotion_performance": [
                {"sku": "SKU-100", "promotion_name": "Winter Sale", "start_date": "2026-12-01", "end_date": "2026-12-10"},
            ],
            "festival_calendar": [
                {"festival_name": "Winter Festival", "start_date": "2026-12-01", "end_date": "2026-12-10"},
            ],
        }

    def list_tables(self, schema):
        if schema == "bronze":
            return []
        assert schema == "demo_gold"
        return list(self.tables)

    def get_table_preview(self, schema, table, limit):
        return self.tables.get(table, [])[:limit]

    def get_simulator_rows(self, schema, table, sku, store_id=None, limit=1000):
        self.calls.append((table, sku, store_id, limit))
        rows = self.tables.get(table, [])
        matches = [r for r in rows if str(r.get("sku", "")).casefold() == sku.casefold()]
        if store_id:
            matches = [r for r in matches if str(r.get("store_id", "")).casefold() == store_id.casefold()]
        return matches[:limit]


def test_product_catalog_excludes_aggregate_rows_without_sku_and_deduplicates():
    service = RecommendationSimulatorService(FakeRepository())
    result = service.get_products()

    assert [p["sku"] for p in result["products"]] == ["SKU-100", "SKU-200"]
    assert result["products_without_sku_excluded"] is True


def test_inputs_are_exact_sku_scoped_and_include_calendar_context():
    repository = FakeRepository()
    service = RecommendationSimulatorService(repository)

    result = service.get_inputs("SKU-100")

    assert result["selected_sku"] == "SKU-100"
    assert [r["store_id"] for r in result["datasets"]["inventory_risk"]] == ["STORE-A", "STORE-B"]
    assert [r["units_sold"] for r in result["datasets"]["sales_performance"]] == [10, 5]
    assert result["calendar_context"]["festival_calendar"][0]["festival_name"] == "Winter Festival"
    assert all(call[1] == "SKU-100" for call in repository.calls)
    # Product master is not incorrectly store-filtered.
    product_call = next(call for call in repository.calls if call[0] == "product_performance")
    assert product_call[2] is None


def test_store_filter_is_passed_to_operational_sources_but_not_product_master():
    repository = FakeRepository()
    service = RecommendationSimulatorService(repository)

    result = service.get_inputs("SKU-100", store_id="STORE-A")

    assert [r["store_id"] for r in result["datasets"]["inventory_risk"]] == ["STORE-A"]
    assert [r["units_sold"] for r in result["datasets"]["sales_performance"]] == [10]
    assert result["datasets"]["product_performance"][0]["sku"] == "SKU-100"
    assert {option["store_id"] for option in result["store_options"]} == {"STORE-A", "STORE-B"}
    assert ("inventory_risk", "SKU-100", "STORE-A", 1000) in repository.calls
    assert ("product_performance", "SKU-100", None, 1000) in repository.calls


def test_missing_source_tables_are_reported_not_filled_with_other_data():
    class SparseRepository(FakeRepository):
        def list_tables(self, schema):
            return ["product_performance"]

    result = RecommendationSimulatorService(SparseRepository()).get_inputs("SKU-100")

    assert result["datasets"]["inventory_risk"] == []
    assert result["source_status"]["inventory_risk"]["status"] == "TABLE_NOT_FOUND"
    assert result["datasets"]["sales_performance"] == []
    assert result["calculation_policy"]["demand_uplift"] == "NOT_ASSUMED"


def test_repository_compatibility_fallback_keeps_only_exact_sku_rows():
    from backend.app.data_access.catalog_repository import CatalogRepository

    class LegacyAdapter:
        def get_table_preview(self, schema, table, limit):
            return [
                {"sku": "SKU-100", "units_sold": 12},
                {"sku": "SKU-200", "units_sold": 500},
                {"units_sold": 9000},
            ]

    rows = CatalogRepository(adapter=LegacyAdapter()).get_simulator_rows(
        "demo_gold", "sales_performance", "SKU-100"
    )
    assert rows == [{"sku": "SKU-100", "units_sold": 12}]


def test_selected_po_filters_other_pos_for_same_sku_and_store():
    repository = FakeRepository()
    repository.tables["purchase_order_analytics"].append({"sku": "SKU-100", "store_id": "STORE-A", "supplier_name": "Supplier B", "po_id": "PO-2"})
    result = RecommendationSimulatorService(repository).get_inputs("SKU-100", store_id="STORE-A", po_id="PO-1")
    assert [row["po_id"] for row in result["datasets"]["purchase_order_analytics"]] == ["PO-1"]
    assert result["selected_po_id"] == "PO-1"
    assert result["source_status"]["purchase_order_analytics"]["scope"] == "SKU_STORE_AND_PO"


def test_unmatched_selected_po_does_not_fall_back_to_another_po():
    result = RecommendationSimulatorService(FakeRepository()).get_inputs("SKU-100", store_id="STORE-A", po_id="PO-NOT-FOUND")
    assert result["datasets"]["purchase_order_analytics"] == []
    assert result["source_status"]["purchase_order_analytics"]["status"] == "NO_MATCHING_SELECTED_RECORD"
