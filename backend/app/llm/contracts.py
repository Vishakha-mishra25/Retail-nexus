from dataclasses import dataclass, field
from typing import Any


@dataclass
class LLMRequest:
    task: str
    system_prompt: str
    user_prompt: str
    context: dict[str, Any] = field(default_factory=dict)
    max_output_tokens: int = 1500


@dataclass
class LLMResponse:
    content: str
    provider: str
    model: str
    usage: dict[str, int] = field(default_factory=dict)
    metadata: dict[str, Any] = field(default_factory=dict)