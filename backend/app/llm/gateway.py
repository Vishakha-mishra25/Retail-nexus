from backend.app.core.config import Settings, get_settings
from backend.app.llm.base import LLMProvider
from backend.app.llm.contracts import LLMRequest, LLMResponse
from backend.app.llm.providers.mock_provider import MockLLMProvider
from backend.app.llm.providers.openai_provider import OpenAIProvider
from backend.app.llm.providers.bedrock_provider import BedrockClaudeProvider


class LLMGateway:
    """Central entry point for all Retail Nexus language-model requests."""

    def __init__(self, settings: Settings | None = None, provider: LLMProvider | None = None):
        self.settings = settings or get_settings()

        if not self.settings.llm_configured:
            raise RuntimeError("LLM provider configuration is incomplete or disabled.")

        if provider is not None:
            self.provider = provider
        elif self.settings.llm_provider == "bedrock":
            self.provider = BedrockClaudeProvider(settings=self.settings)
        elif self.settings.azure_openai_configured:
            self.provider = OpenAIProvider(settings=self.settings, azure=True)
        elif self.settings.llm_provider == "mock":
            self.provider = MockLLMProvider()
        elif self.settings.llm_provider == "openai":
            self.provider = OpenAIProvider(settings=self.settings)
        else:
            raise NotImplementedError(
                f"Provider '{self.settings.llm_provider}' has not been implemented."
            )

    def generate(self, request: LLMRequest) -> LLMResponse:
        return self.provider.generate(request)
