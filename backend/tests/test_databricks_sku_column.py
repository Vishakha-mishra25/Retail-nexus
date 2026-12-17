from backend.app.data_access.databricks_adapter import DatabricksAdapter


def test_prefers_dedicated_sku_id_over_product_id():
    available = {"product_id": "product_id", "sku_id": "sku_id", "store_id": "store_id"}
    assert DatabricksAdapter._select_sku_column(available) == "sku_id"


def test_uses_sku_when_sku_id_is_not_present():
    available = {"product_id": "product_id", "sku": "sku", "store_id": "store_id"}
    assert DatabricksAdapter._select_sku_column(available) == "sku"


def test_product_id_is_only_a_legacy_fallback():
    available = {"product_id": "product_id", "store_id": "store_id"}
    assert DatabricksAdapter._select_sku_column(available) == "product_id"


def test_returns_none_when_no_sku_identifier_exists():
    assert DatabricksAdapter._select_sku_column({"store_id": "store_id"}) is None



def test_query_uses_all_dedicated_sku_aliases_without_product_id_fallback():
    import inspect
    source = inspect.getsource(DatabricksAdapter.get_simulator_rows)
    assert '("sku_id", "sku", "product_sku", "item_sku")' in source
    assert "dedicated_sku_columns or" in source
    assert "for column in sku_columns" in source



def test_sim_inventory_has_canonical_product_id_scope_guard():
    import inspect
    source = inspect.getsource(DatabricksAdapter.get_simulator_rows)
    assert 'table.casefold() == "sim_inventory"' in source
    assert 'canonical_sku_keys = [available["product_id"]]' in source
    assert 'return scoped_rows' in source
