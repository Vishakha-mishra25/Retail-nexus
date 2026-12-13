
from fastapi import APIRouter, HTTPException, Query

from backend.app.agents.agent_service import AgentService

router = APIRouter(
    prefix="/api/v1/agents",
    tags=["agents"],
)


@router.get("/analyze")
def analyze_decisions(
    priority: str | None = None,
    agent_domain: str | None = None,
    decision_status: str | None = None,
    data_environment: str | None = None,
    q: str | None = None,
    sku: str | None = Query(default=None, min_length=1, max_length=128),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    """
    Retrieve decision records and distribute them
    across the registered specialized agents.
    """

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
        service = AgentService()

        return service.analyze(
            filters=filters,
            limit=limit,
            offset=offset,
            sku=sku,
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc

    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to analyze retail decisions.",
        ) from exc


@router.get("/registry")
def agent_registry():
    """Return the registered specialist agents and their responsibilities."""
    service = AgentService()
    return {
        "agent_count": len(service.agents),
        "agents": [
            {"agent_id": agent.agent_id, "agent_name": agent.display_name}
            for agent in service.agents
        ],
    }


@router.post("/campaign/{campaign_id}/investigate")
def investigate_campaign(campaign_id: str):
    """Run a fresh, campaign-scoped evidence investigation and Claude synthesis."""
    from backend.app.services.campaign_investigation_service import CampaignInvestigationService

    try:
        return CampaignInvestigationService().investigate(campaign_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Campaign investigation could not complete: {str(exc)[:300]}") from exc
