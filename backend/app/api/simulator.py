from fastapi import APIRouter, HTTPException, Query

from backend.app.recommendations.simulator_service import RecommendationSimulatorService

router = APIRouter(prefix="/api/v1/simulator", tags=["recommendation-simulator"])


@router.get("/products")
def get_simulator_products():
    try:
        return RecommendationSimulatorService().get_products()
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to retrieve simulator product data.") from exc


@router.get("/inputs")
def get_simulator_inputs(
    sku: str = Query(..., min_length=1, max_length=256),
    store_id: str | None = Query(default=None, max_length=256),
    po_id: str | None = Query(default=None, max_length=256),
):
    try:
        return RecommendationSimulatorService().get_inputs(sku, store_id, po_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to retrieve SKU-scoped simulator evidence.") from exc
