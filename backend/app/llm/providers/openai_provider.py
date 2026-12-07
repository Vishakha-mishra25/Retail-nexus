
from typing import Any

from openai import OpenAI

from backend.app.core.config import Settings, get_settings
from backend.app.llm.contracts import LLMRequest, LLMResponse


class OpenAIProvider:
    """OpenAI and Azure OpenAI v1 Chat Completions adapter."""

    def __init__(
        self,
        settings: Settings | None = None,
        client: Any | None = None,
        azure: bool = False,
    ):
        self.settings = settings or get_settings()

        # Automatically select Azure when Azure configuration is enabled.
        self.azure = azure or self.settings.azure_openai_configured

        if self.azure:
            endpoint = self.settings.azure_openai_endpoint
            api_key = self.settings.azure_openai_api_key
            deployment = self.settings.azure_openai_deployment

            if not endpoint or not api_key:
                raise ValueError(
                    "Azure OpenAI endpoint and API key must be configured."
                )

            if not deployment:
                raise ValueError(
                    "AZURE_OPENAI_DEPLOYMENT must be configured."
                )

            self.model_name = deployment

            # Azure OpenAI v1 endpoint.
            # Example: https://resource.openai.azure.com/openai/v1/
            base_url = endpoint.rstrip("/") + "/"

            self.client = client or OpenAI(
                api_key=api_key.get_secret_value(),
                base_url=base_url,
                timeout=self.settings.llm_timeout_seconds,
                max_retries=self.settings.llm_max_retries,
            )

        else:
            if not self.settings.llm_model or not self.settings.llm_api_key:
                raise ValueError(
                    "LLM_MODEL and LLM_API_KEY must be configured."
                )

            self.model_name = self.settings.llm_model

            self.client = client or OpenAI(
                api_key=self.settings.llm_api_key.get_secret_value(),
                base_url=self.settings.llm_base_url or None,
                timeout=self.settings.llm_timeout_seconds,
                max_retries=self.settings.llm_max_retries,
            )

    @property
    def provider_name(self) -> str:
        return "azure_openai" if self.azure else "openai"

    def generate(self, request: LLMRequest) -> LLMResponse:

        response = self.client.chat.completions.create(
            model=self.model_name,
            messages=[
                {
                    "role": "system",
                    "content": request.system_prompt,
                },
                {
                    "role": "user",
                    "content": request.user_prompt,
                },
            ],
            max_completion_tokens=request.max_output_tokens,
        )

        content = response.choices[0].message.content or ""

        usage_data = getattr(response, "usage", None)

        usage = {
            "prompt_tokens": getattr(
                usage_data, "prompt_tokens", 0
            ) or 0,
            "completion_tokens": getattr(
                usage_data, "completion_tokens", 0
            ) or 0,
            "total_tokens": getattr(
                usage_data, "total_tokens", 0
            ) or 0,
        }

        return LLMResponse(
            content=content,
            provider=self.provider_name,
            model=self.model_name,
            usage=usage,
            metadata={
                "is_mock": False,
                "api": "chat.completions",
                "endpoint_type": (
                    "azure_openai_v1" if self.azure else "openai"
                ),
                "task": request.task,
            },
        )
