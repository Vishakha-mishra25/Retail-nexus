
from fastapi import APIRouter, HTTPException, Query

from backend.app.decisions.decision_service import DecisionService

router = APIRouter(
    prefix="/api/v1/decisions",
    tags=["decisions"],
)


def get_service() -> DecisionService:
    return DecisionService()


@router.get("")
def list_decisions(
    priority: str | None = None,
    agent_domain: str | None = None,
    decision_status: str | None = None,
    data_environment: str | None = None,
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    filters = {
        key: value
        for key, value in {
            "priority": priority,
            "agent_domain": agent_domain,
            "decision_status": decision_status,
            "data_environment": data_environment,
            "q": q,
        }.items()
        if value
    }

    try:
        return get_service().list_decisions(
            filters=filters,
            limit=limit,
            offset=offset,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve decision records.",
        ) from exc


@router.get("/summary")
def decision_summary():
    try:
        return get_service().get_summary()
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve decision summary.",
        ) from exc


@router.get("/{decision_id}")
def decision_detail(decision_id: str):
    try:
        result = get_service().get_decision(decision_id)

        if result is None:
            raise HTTPException(
                status_code=404,
                detail="Decision not found.",
            )

        return result

    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve decision details.",
        ) from exc
