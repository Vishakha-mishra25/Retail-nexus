
from types import SimpleNamespace

from pydantic import SecretStr

from backend.app.core.config import Settings
from backend.app.llm.contracts import LLMRequest
from backend.app.llm.providers.openai_provider import OpenAIProvider


class FakeResponses:
    def __init__(self):
        self.received_args = None

    def create(self, **kwargs):
        self.received_args = kwargs

        return SimpleNamespace(
            output_text="Inventory risk is elevated due to low stock.",
            usage=SimpleNamespace(
                input_tokens=120,
                output_tokens=35,
                total_tokens=155,
            ),
        )


class FakeOpenAIClient:
    def __init__(self):
        self.responses = FakeResponses()


def test_openai_provider_sends_responses_api_request():
    settings = Settings(
        _env_file=None,
        llm_enabled=True,
        llm_provider="openai",
        llm_model="test-model",
        llm_api_key=SecretStr("test-key"),
    )

    fake_client = FakeOpenAIClient()
    provider = OpenAIProvider(
        settings=settings,
        client=fake_client,
    )

    request = LLMRequest(
        task="inventory_risk_analysis",
        system_prompt="You are a retail intelligence analyst.",
        user_prompt="Analyze the inventory risk.",
        max_output_tokens=500,
    )

    response = provider.generate(request)

    assert fake_client.responses.received_args == {
        "model": "test-model",
        "instructions": "You are a retail intelligence analyst.",
        "input": "Analyze the inventory risk.",
        "max_output_tokens": 500,
    }

    assert response.content == (
        "Inventory risk is elevated due to low stock."
    )
    assert response.provider == "openai"
    assert response.model == "test-model"
    assert response.usage["prompt_tokens"] == 120
    assert response.usage["completion_tokens"] == 35
    assert response.usage["total_tokens"] == 155
    assert response.metadata["is_mock"] is False


def test_openai_provider_rejects_missing_model():
    settings = Settings(
        _env_file=None,
        llm_enabled=True,
        llm_provider="openai",
        llm_model=None,
        llm_api_key=SecretStr("test-key"),
    )

    try:
        OpenAIProvider(settings=settings)
        assert False, "Expected ValueError for missing model"
    except ValueError as exc:
        assert "LLM_MODEL" in str(exc)


def test_openai_provider_rejects_missing_api_key():
    settings = Settings(
        _env_file=None,
        llm_enabled=True,
        llm_provider="openai",
        llm_model="test-model",
        llm_api_key=None,
    )

    try:
        OpenAIProvider(settings=settings)
        assert False, "Expected ValueError for missing API key"
    except ValueError as exc:
        assert "LLM_API_KEY" in str(exc)
