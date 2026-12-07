import pytest

from backend.app.core.config import Settings
from backend.app.llm.contracts import LLMRequest
from backend.app.llm.gateway import LLMGateway


def test_gateway_rejects_disabled_llm():
    settings = Settings(
        _env_file=None,
        llm_enabled=False,
        llm_provider="mock",
    )

    with pytest.raises(RuntimeError, match="disabled"):
        LLMGateway(settings=settings)


def test_mock_provider_generates_response():
    settings = Settings(
        _env_file=None,
        llm_enabled=True,
        llm_provider="mock",
    )

    gateway = LLMGateway(settings=settings)

    response = gateway.generate(
        LLMRequest(
            task="retail_risk_analysis",
            system_prompt="You are a retail analyst.",
            user_prompt="Explain the inventory risk.",
        )
    )

    assert response.provider == "mock"
    assert response.model == "mock-v1"
    assert response.metadata["is_mock"] is True
    assert "not by a real language model" in response.content


def test_unimplemented_provider_fails_clearly():
    settings = Settings(
        _env_file=None,
        llm_enabled=True,
        llm_provider="anthropic",
        llm_model="test-model",
        llm_api_key="test-key",
    )

    with pytest.raises(NotImplementedError, match="anthropic"):
        LLMGateway(settings=settings)