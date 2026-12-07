import logging

logger = logging.getLogger(__name__)

from fastapi import APIRouter, HTTPException

from backend.app.services.dashboard_service import DashboardService

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/v1/dashboard",
    tags=["dashboard"],
)


@router.get("/overview")
def get_dashboard_overview():
    try:
        service = DashboardService()
        return service.get_overview()

    except Exception as exc:
        logger.exception("Dashboard overview retrieval failed")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve Retail Nexus dashboard data.",
        ) from exc
