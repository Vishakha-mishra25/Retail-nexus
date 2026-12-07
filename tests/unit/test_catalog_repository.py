
import pytest

from backend.app.data_access.catalog_repository import (
    CatalogRepository,
)


@pytest.fixture
def repository():
    return CatalogRepository()


def test_valid_schema(repository):
    assert repository._validate_schema("bronze") == "bronze"
    assert repository._validate_schema("silver") == "silver"
    assert repository._validate_schema("gold") == "gold"
    assert repository._validate_schema("ops") == "ops"


def test_invalid_schema_rejected(repository):
    with pytest.raises(ValueError):
        repository._validate_schema("analytics")


def test_invalid_table_name_rejected(repository):
    with pytest.raises(ValueError):
        repository._validate_table("sales; DROP TABLE products")


def test_valid_table_name(repository):
    assert repository._validate_table("sales_daily") == "sales_daily"


def test_preview_limit_validation(repository):
    with pytest.raises(ValueError):
        repository.get_table_preview("gold", "inventory_risk", 101)

    with pytest.raises(ValueError):
        repository.get_table_preview("gold", "inventory_risk", 0)
