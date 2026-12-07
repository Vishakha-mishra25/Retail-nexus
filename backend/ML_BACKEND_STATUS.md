# Retail Nexus AI — ML Backend Status

## Sales forecasting (implementation included; runtime validation pending)

- Historical sales source: `{catalog}.demo_gold.sales_performance`
- Required columns: `sale_date`, `total_revenue`
- Forecast horizons: 30, 60, or 90 days
- Model: trend + weekly seasonality using NumPy least squares
- Evaluation: chronological holdout with MAE, RMSE, and MAPE
- API: `GET /api/v1/forecasting/sales?horizon=30`
- Authentication: registered as a protected router in `backend/app/main.py`

### Important integration fix
`CatalogRepository.get_sales_history()` delegates to the Databricks adapter. This method is required by `ForecastingService`; without it, the forecast API fails at runtime.

### Not implemented yet
- SKU-level demand prediction
- Inventory replenishment optimization
- Dynamic pricing optimization
- Promotion impact prediction
- Store/product-level forecast analysis
- Persisting ML results in Databricks

These are deliberately listed as pending. Their implementation should be based on verified table schemas and business rules, rather than assumed columns or fabricated outputs.

## Apply
Extract this archive into the project root, allowing it to merge with the existing `backend` folder. Do not replace your `.env` file.
