import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Any

from backend.app.copilot.copilot_service import CopilotService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/copilot", tags=["copilot"])


class ConversationMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    text: str = Field(max_length=20000)


class CopilotQuestion(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    conversation: list[ConversationMessage] = Field(default_factory=list, max_length=8)
    context: dict[str, Any] = Field(default_factory=dict)


@router.post("/ask")
def ask_copilot(payload: CopilotQuestion):
    try:
        conversation = [item.model_dump() for item in payload.conversation]
        return CopilotService().ask(
            payload.question,
            conversation=conversation,
            context=payload.context,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Retail Nexus Copilot request failed")
        raise HTTPException(
            status_code=503,
            detail="Retail Nexus Copilot could not retrieve the required business context.",
        ) from exc
