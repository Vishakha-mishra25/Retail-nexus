from fastapi import APIRouter, HTTPException, Query

from backend.app.orchestration.orchestrator import RetailOrchestrator

router = APIRouter(
    prefix="/api/v1/orchestration",
    tags=["orchestration"],
)


@router.post("/run")
def run_orchestration(
    priority: str | None = None,
    agent_domain: str | None = None,
    decision_status: str | None = None,
    data_environment: str | None = None,
    q: str | None = None,
    limit: int = Query(default=100, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    """Run coordinated analysis across the registered retail specialist agents."""
    filters = {
        key: value
        for key, value in {
            "priority": priority,
            "agent_domain": agent_domain,
            "decision_status": decision_status,
            "data_environment": data_environment,
            "q": q,
        }.items()
        if value is not None and value.strip()
    }
    try:
        return RetailOrchestrator().run(
            filters=filters,
            limit=limit,
            offset=offset,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to complete retail orchestration run.",
        ) from exc
