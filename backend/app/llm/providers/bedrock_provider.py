from __future__ import annotations

from typing import Any

import boto3
from botocore.config import Config as BotocoreConfig

from backend.app.core.config import Settings, get_settings
from backend.app.llm.contracts import LLMRequest, LLMResponse


class BedrockClaudeProvider:
    """Amazon Bedrock Converse adapter for Claude and compatible chat models."""

    def __init__(
        self,
        settings: Settings | None = None,
        client: Any | None = None,
    ):
        self.settings = settings or get_settings()
        self.model_name = self.settings.bedrock_model_id

        if client is not None:
            self.client = client
            return

        client_kwargs: dict[str, Any] = {
            "service_name": "bedrock-runtime",
            "region_name": self.settings.aws_region,
            "config": BotocoreConfig(
                read_timeout=self.settings.llm_timeout_seconds,
                connect_timeout=10,
                retries={"max_attempts": self.settings.llm_max_retries + 1, "mode": "standard"},
            ),
        }

        # Explicit credentials are supported for local development, but are not
        # required. boto3 otherwise uses its standard credential chain (profile,
        # environment, container credentials, or instance/task IAM role).
        if self.settings.aws_access_key_id and self.settings.aws_secret_access_key:
            client_kwargs["aws_access_key_id"] = (
                self.settings.aws_access_key_id.get_secret_value()
            )
            client_kwargs["aws_secret_access_key"] = (
                self.settings.aws_secret_access_key.get_secret_value()
            )
            if self.settings.aws_session_token:
                client_kwargs["aws_session_token"] = (
                    self.settings.aws_session_token.get_secret_value()
                )

        self.client = boto3.client(**client_kwargs)

    @property
    def provider_name(self) -> str:
        return "amazon_bedrock"

    def generate(self, request: LLMRequest) -> LLMResponse:
        response = self.client.converse(
            modelId=self.model_name,
            system=[{"text": request.system_prompt}],
            messages=[
                {
                    "role": "user",
                    "content": [{"text": request.user_prompt}],
                }
            ],
            inferenceConfig={
                "maxTokens": request.max_output_tokens,
                "temperature": 0.3,
            },
        )

        message = response.get("output", {}).get("message", {})
        content_blocks = message.get("content", [])
        content = "\n".join(
            block.get("text", "")
            for block in content_blocks
            if isinstance(block, dict) and block.get("text")
        ).strip()

        usage_data = response.get("usage", {})
        usage = {
            "prompt_tokens": int(usage_data.get("inputTokens", 0) or 0),
            "completion_tokens": int(usage_data.get("outputTokens", 0) or 0),
            "total_tokens": int(usage_data.get("totalTokens", 0) or 0),
        }

        return LLMResponse(
            content=content,
            provider=self.provider_name,
            model=self.model_name,
            usage=usage,
            metadata={
                "is_mock": False,
                "api": "bedrock.converse",
                "region": self.settings.aws_region,
                "task": request.task,
                "stop_reason": response.get("stopReason"),
            },
        )
