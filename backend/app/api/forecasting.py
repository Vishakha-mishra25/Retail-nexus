import logging

from fastapi import APIRouter, HTTPException, Query

from backend.app.services.forecasting_service import ForecastingService

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/v1/forecasting",
    tags=["forecasting"],
)


@router.get("/sales")
def forecast_sales(
    horizon: int = Query(default=30, description="Forecast horizon: 30, 60 or 90 days")
):
    try:
        return ForecastingService().forecast_sales(horizon)

    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    except Exception as exc:
        logger.exception("Sales forecasting failed")
        raise HTTPException(
            status_code=503,
            detail="Unable to generate sales forecast.",
        ) from exc