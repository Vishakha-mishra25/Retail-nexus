from backend.app.data_access.catalog_repository import (
    CatalogRepository,
)

repository = CatalogRepository()

print("Retail Nexus Repository Verification")
print("-" * 45)

print("Active catalog:")
print(repository.get_active_catalog())

print("\nAvailable project schemas:")
print(repository.list_schemas())

print("\nGold tables:")
print(repository.list_tables("gold"))

print("\nRepository verification completed!")