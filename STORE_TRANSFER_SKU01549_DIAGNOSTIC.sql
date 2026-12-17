-- Read-only check: same SKU across all stores for the Retail Nexus demo
SELECT *
FROM retail_nexus.bronze.sim_inventory
WHERE LOWER(TRIM(CAST(product_id AS STRING))) = 'sku01549'
ORDER BY snapshot_date DESC
LIMIT 100;
