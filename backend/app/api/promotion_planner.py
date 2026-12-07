from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from backend.app.services.promotion_planning_service import PromotionPlanningService

router = APIRouter(prefix="/api/v1/promotion-planner", tags=["promotion-planner"])


class PromotionEvaluationRequest(BaseModel):
    sku: str = Field(min_length=1, max_length=100)
    store_id: str = Field(min_length=1, max_length=100)
    start_date: str
    end_date: str
    planned_quantity: int = Field(gt=0, le=10_000_000)
    discount_pct: float = Field(ge=0, le=80)
    budget: float = Field(ge=0)
    campaign_name: str | None = Field(default=None, max_length=200)
    campaign_type: str | None = Field(default="Promotion", max_length=100)
    marketing_channel: str | None = Field(default="Multi-Channel", max_length=100)


@router.get("/options")
def get_options():
    try:
        return PromotionPlanningService().get_options()
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to load SKU and store options from Databricks.") from exc


@router.post("/evaluate")
def evaluate_promotion(payload: PromotionEvaluationRequest):
    try:
        return PromotionPlanningService().evaluate(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to evaluate promotion against Databricks evidence.") from exc


@router.post("/create")
def create_promotion(payload: PromotionEvaluationRequest):
    try:
        return PromotionPlanningService().create_if_safe(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to save the evaluated campaign to Databricks.") from exc
