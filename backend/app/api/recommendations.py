
import logging

from fastapi import APIRouter, HTTPException

from backend.app.recommendations.recommendation_service import (
    RecommendationService,
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/v1/recommendations",
    tags=["recommendations"],
)


@router.get("")
def get_recommendations():
    try:
        service = RecommendationService()
        return service.get_recommendations()

    except Exception as exc:
        logger.exception("Retail Nexus recommendations request failed")
        raise HTTPException(
            status_code=503,
            detail="Unable to generate retail recommendations.",
        ) from exc
