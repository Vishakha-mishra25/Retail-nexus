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
        converse_args = {
            "modelId": self.model_name,
            "system": [{"text": request.system_prompt}],
            "messages": [{"role": "user", "content": [{"text": request.user_prompt}]}],
            "inferenceConfig": {"maxTokens": request.max_output_tokens, "temperature": 0.1},
        }
        # Force a schema-constrained tool response for the campaign investigation.
        # This prevents free-form prose from being mistaken for a final recommendation.
        if request.task == "campaign_root_cause_investigation":
            schema = {
                "type": "object",
                "properties": {
                    "recommended_action": {"type": "string"},
                    "recommendation_rationale": {"type": "string"},
                    "why_it_is_happening": {"type": "array", "items": {"type": "object", "properties": {"factor": {"type": "string"}, "evidence": {"type": "string"}, "confidence": {"type": "string"}}, "required": ["factor", "evidence", "confidence"]}},
                    "what_happens_if_no_action": {"type": "string"},
                    "alternative_actions": {"type": "array", "items": {"type": "object", "properties": {"action": {"type": "string"}, "trade_off": {"type": "string"}}, "required": ["action", "trade_off"]}},
                    "prevention_plan": {"type": "array", "items": {"type": "string"}},
                    "financial_impact": {"type": "string"},
                    "confidence": {"type": "string"},
                    "missing_information": {"type": "array", "items": {"type": "string"}},
                    "human_approval_required": {"type": "boolean"}
                },
                "required": ["recommended_action", "recommendation_rationale", "why_it_is_happening", "what_happens_if_no_action", "alternative_actions", "prevention_plan", "financial_impact", "confidence", "missing_information", "human_approval_required"]
            }
            converse_args["toolConfig"] = {
                "tools": [{"toolSpec": {"name": "submit_campaign_investigation", "description": "Return the final evidence-grounded campaign investigation and recommendation.", "inputSchema": {"json": schema}}}],
                "toolChoice": {"tool": {"name": "submit_campaign_investigation"}}
            }
        response = self.client.converse(**converse_args)

        message = response.get("output", {}).get("message", {})
        content_blocks = message.get("content", [])
        tool_inputs = [block.get("toolUse", {}).get("input") for block in content_blocks if isinstance(block, dict) and isinstance(block.get("toolUse"), dict)]
        if tool_inputs and isinstance(tool_inputs[0], dict):
            content = __import__("json").dumps(tool_inputs[0])
        else:
            content = "\n".join(block.get("text", "") for block in content_blocks if isinstance(block, dict) and block.get("text")).strip()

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
