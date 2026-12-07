
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from backend.app.approvals.approval_service import ApprovalService


router = APIRouter(
    prefix="/api/v1/approvals",
    tags=["approvals"],
)


class ApprovalReviewRequest(BaseModel):
    reviewer_id: str = Field(min_length=1, max_length=100)
    status: Literal["APPROVED", "REJECTED"]
    comment: str | None = Field(default=None, max_length=1000)


def get_service() -> ApprovalService:
    return ApprovalService()


@router.post("/{decision_id}/request")
def request_approval(decision_id: str):
    try:
        return get_service().request_approval(decision_id)

    except ValueError as exc:
        message = str(exc)
        status_code = 404 if message == "Decision not found." else 400

        raise HTTPException(
            status_code=status_code,
            detail=message,
        ) from exc

    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to create approval request.",
        ) from exc


@router.post("/{decision_id}/review")
def review_approval(
    decision_id: str,
    payload: ApprovalReviewRequest,
):
    try:
        return get_service().review(
            decision_id=decision_id,
            reviewer_id=payload.reviewer_id.strip(),
            status=payload.status,
            comment=payload.comment,
        )

    except ValueError as exc:
        message = str(exc)

        if message == "Decision not found." or message == "Approval request not found.":
            status_code = 404
        else:
            status_code = 400

        raise HTTPException(
            status_code=status_code,
            detail=message,
        ) from exc

    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to process approval review.",
        ) from exc


@router.get("")
def list_approvals(
    status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    try:
        return get_service().list_approvals(
            status=status,
            limit=limit,
            offset=offset,
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc

    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve approval records.",
        ) from exc


@router.get("/{decision_id}")
def approval_detail(decision_id: str):
    try:
        result = get_service().get_approval(decision_id)

        if result is None:
            raise HTTPException(
                status_code=404,
                detail="Approval request not found.",
            )

        return result

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve approval details.",
        ) from exc
