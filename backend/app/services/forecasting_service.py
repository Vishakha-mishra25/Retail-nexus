from datetime import timedelta
from typing import Any

import numpy as np
import pandas as pd

from backend.app.data_access.catalog_repository import CatalogRepository


class ForecastingService:
    """Daily retail sales forecasting using trend and weekly seasonality."""

    def __init__(self, repository: CatalogRepository | None = None):
        self.repository = repository or CatalogRepository()

    @staticmethod
    def _features(dates: pd.Series, origin: pd.Timestamp) -> np.ndarray:
        dates = pd.to_datetime(dates)
        trend = (dates - origin).dt.days.to_numpy(dtype=float)

        weekdays = pd.get_dummies(
            dates.dt.dayofweek, dtype=float
        ).reindex(columns=range(1, 7), fill_value=0)

        return np.column_stack([
            np.ones(len(dates)),
            trend,
            weekdays.to_numpy(dtype=float),
        ])

    @staticmethod
    def _fit_predict(
        train_dates: pd.Series,
        train_values: np.ndarray,
        target_dates: pd.Series,
        origin: pd.Timestamp,
    ) -> np.ndarray:
        x_train = ForecastingService._features(train_dates, origin)
        x_target = ForecastingService._features(target_dates, origin)

        coefficients, *_ = np.linalg.lstsq(
            x_train, train_values, rcond=None
        )
        return np.maximum(x_target @ coefficients, 0)

    def forecast_sales(self, horizon: int = 30) -> dict[str, Any]:
        if horizon not in (30, 60, 90):
            raise ValueError("Horizon must be 30, 60 or 90 days.")

        records = self.repository.get_sales_history()

        if not records:
            raise ValueError("No historical sales data found in Databricks.")

        df = pd.DataFrame(records)

        required = {"sale_date", "total_revenue"}
        if not required.issubset(df.columns):
            raise ValueError(
                "Sales table must contain sale_date and total_revenue."
            )

        df["sale_date"] = pd.to_datetime(
            df["sale_date"], errors="coerce"
        )
        df["total_revenue"] = pd.to_numeric(
            df["total_revenue"], errors="coerce"
        )

        df = (
            df.dropna(subset=["sale_date", "total_revenue"])
            .groupby("sale_date", as_index=False)["total_revenue"].sum()
            .sort_values("sale_date")
            .reset_index(drop=True)
        )

        if len(df) < 30:
            raise ValueError(
                f"At least 30 daily observations are required; found {len(df)}."
            )

        dates = df["sale_date"]
        values = df["total_revenue"].to_numpy(dtype=float)
        origin = dates.iloc[0]

        # Chronological holdout evaluation: never train on future observations.
        split = max(21, int(len(df) * 0.8))
        if len(df) - split < 7:
            split = len(df) - 7

        test_predictions = self._fit_predict(
            dates.iloc[:split],
            values[:split],
            dates.iloc[split:],
            origin,
        )

        actual = values[split:]
        errors = actual - test_predictions

        mae = float(np.mean(np.abs(errors)))
        rmse = float(np.sqrt(np.mean(errors ** 2)))

        nonzero = np.abs(actual) > 1e-9
        mape = (
            float(np.mean(np.abs(errors[nonzero] / actual[nonzero])) * 100)
            if nonzero.any() else None
        )

        # Fit final model on all available history.
        future_dates = pd.Series([
            dates.iloc[-1] + timedelta(days=i)
            for i in range(1, horizon + 1)
        ])

        predictions = self._fit_predict(
            dates, values, future_dates, origin
        )

        residual_std = float(np.std(values - self._fit_predict(
            dates, values, dates, origin
        )))

        forecasts = []
        for date, prediction in zip(future_dates, predictions):
            forecasts.append({
                "date": date.strftime("%Y-%m-%d"),
                "predicted_revenue": round(float(prediction), 2),
                "lower_bound": round(max(0.0, float(prediction) - 1.96 * residual_std), 2),
                "upper_bound": round(float(prediction) + 1.96 * residual_std, 2),
            })

        return {
            "model": "Trend + Weekly Seasonality (Linear Regression)",
            "data_source": "retail_nexus.demo_gold.sales_performance",
            "historical_observations": len(df),
            "historical_start": dates.iloc[0].strftime("%Y-%m-%d"),
            "historical_end": dates.iloc[-1].strftime("%Y-%m-%d"),
            "forecast_horizon_days": horizon,
            "evaluation": {
                "method": "Chronological holdout",
                "test_observations": len(actual),
                "mae": round(mae, 2),
                "rmse": round(rmse, 2),
                "mape_percent": round(mape, 2) if mape is not None else None,
            },
            "forecast_total_revenue": round(float(predictions.sum()), 2),
            "forecast": forecasts,
        }