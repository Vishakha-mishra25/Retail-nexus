# Amazon Bedrock setup — Claude Sonnet 4.6

## 1. Rotate exposed credentials first
The AWS access key and secret pasted into the conversation must be deactivated/rotated in IAM.
Do not reuse them. Do not commit `.env`, send it in ZIPs, or put credentials in frontend code.

## 2. Install the backend dependency
Run from the backend Python environment:
```powershell
pip install --upgrade boto3 botocore
```

## 3. Configure the local environment
Keep your existing local `backend/.env` because it may contain application/authentication settings.
Copy the values from `.env.bedrock.example` into that existing `.env`; do not overwrite the whole file.
Add fresh rotated credentials locally only if company policy permits:
```dotenv
AWS_ACCESS_KEY_ID=YOUR_NEW_ACCESS_KEY
AWS_SECRET_ACCESS_KEY=YOUR_NEW_SECRET_KEY
# Only for temporary credentials:
AWS_SESSION_TOKEN=YOUR_TEMPORARY_SESSION_TOKEN
```
Prefer an IAM role, AWS profile, or short-lived credentials. Never commit the resulting `.env`.

Required Bedrock settings:
```dotenv
LLM_ENABLED=true
LLM_PROVIDER=bedrock
AWS_REGION=us-east-1
BEDROCK_MODEL_ID=us.anthropic.claude-sonnet-4-6
LLM_MAX_OUTPUT_TOKENS=6000
LLM_TIMEOUT_SECONDS=90
LLM_MAX_RETRIES=2
```

## 4. IAM and model access
The AWS principal needs `bedrock:InvokeModel` permission for the selected model/inference profile.
Confirm Claude Sonnet 4.6 is enabled/available for the AWS account in `us-east-1`.
The application uses the Bedrock Converse API. Credentials are resolved through boto3's standard
credential chain unless explicit local environment credentials are configured.

## 5. What is connected in this update
- LLM gateway can select `bedrock` and instantiate `BedrockClaudeProvider`.
- Copilot can route requests through Claude when `LLM_PROVIDER=bedrock`.
- Provider/model metadata is returned in the existing Copilot response.
- Report prompts now request a structured, detailed executive risk report with urgent actions,
  recommendations, business impact, monitoring plan, data limitations and confidence.
- Deterministic calculations/evidence remain the source of truth; Claude interprets supplied
  evidence and writes the narrative. This update does not automatically make every specialist
  agent an LLM agent, nor does it add campaign/inventory/PO tables to the Copilot evidence
  retrieval pipeline. That data integration is a separate next implementation step.

## 6. Restart and verify
Restart FastAPI after installing dependencies and changing `.env`.
Call the existing `POST /api/v1/copilot/ask` endpoint with a report-style question.
Check response fields `provider` and `model`: they should identify `amazon_bedrock` and
`us.anthropic.claude-sonnet-4-6`. If they say `deterministic`, the LLM was not invoked.
If the call fails, inspect backend logs for AWS credential, IAM permission, region or model-access errors.
