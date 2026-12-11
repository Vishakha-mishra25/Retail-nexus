from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi import Depends
from backend.app.api.dashboard import router as dashboard_router
from backend.app.core.config import get_settings
from backend.app.api.recommendations import router as recommendations_router
from backend.app.api.decisions import router as decisions_router
from backend.app.api.agents import router as agents_router
from backend.app.api.approvals import router as approvals_router
from backend.app.api.orchestration import router as orchestration_router
from backend.app.api.copilot import router as copilot_router
from backend.app.api.auth import router as auth_router, require_current_user
from backend.app.api.notifications import router as notifications_router
from backend.app.api.forecasting import router as forecasting_router
from backend.app.api.simulator import router as simulator_router
from backend.app.api.promotion_planner import router as promotion_planner_router

settings = get_settings()

app = FastAPI(
    title="Retail Nexus AI API",
    version="0.1.0",
    description="Retail risk and decision-support API foundation.",
)


app.add_middleware(
    GZipMiddleware,
    minimum_size=1000,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(notifications_router)
# All business/data APIs require a valid bearer token. /health and auth login stay public.
protected = [dashboard_router, recommendations_router, decisions_router, agents_router, approvals_router, orchestration_router, copilot_router, forecasting_router, simulator_router, promotion_planner_router]
for protected_router in protected:
    app.include_router(protected_router, dependencies=[Depends(require_current_user)])


@app.get("/health", tags=["operations"])
def health() -> dict[str, str]:
    # Liveness endpoint; intentionally does not require Databricks.
    return {
        "status": "ok",
        "service": settings.app_name,
        "environment": settings.app_env,
    }
