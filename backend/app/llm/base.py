from typing import Protocol

from backend.app.llm.contracts import LLMRequest, LLMResponse


class LLMProvider(Protocol):
    @property
    def provider_name(self) -> str:
        ...

    def generate(self, request: LLMRequest) -> LLMResponse:
        ...