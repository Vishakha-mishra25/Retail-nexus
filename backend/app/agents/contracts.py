
from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass
class AgentContext:
    """
    Shared context supplied to an agent.
    Agents receive business data, not direct warehouse connections.
    """

    decisions: list[dict[str, Any]]
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass
class AgentFinding:
    """
    Standard output produced by every Retail Nexus agent.
    """

    agent_id: str
    decision_id: str
    priority: str
    title: str
    root_cause: str
    business_risk: str
    recommended_action: str
    evidence: dict[str, Any] = field(default_factory=dict)
    requires_human_approval: bool = True


class RetailAgent(Protocol):
    """
    Common interface that every specialized agent must implement.
    """

    @property
    def agent_id(self) -> str:
        ...

    @property
    def display_name(self) -> str:
        ...

    def analyze(self, context: AgentContext) -> list[AgentFinding]:
        ...
