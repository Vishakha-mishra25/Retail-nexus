# AI Investigation Claude token-limit fix

## Root cause
The campaign investigation endpoint requested a 1,400-token Claude response while requiring a multi-field structured recommendation. Bedrock returned `stopReason=max_tokens`; the service then raised an exception and discarded the specialist evidence from the API response.

## Changes
- Increased the campaign synthesis response budget to 2,600 tokens while explicitly limiting the requested JSON to a concise response (under 350 words).
- Corrected Markdown JSON-fence parsing so whitespace is stripped correctly.
- Preserved all seven specialist evidence-check results if Claude returns truncated/invalid JSON or the Bedrock synthesis call fails.
- Added a transparent evidence-based fallback recommendation. It uses recorded stock, calculated projected stock and delayed outstanding PO evidence; it does not claim realized savings or guaranteed revenue.
- The API now marks the result `completed_with_fallback` and includes `execution.synthesis_status`, `synthesis_note`, token usage and Bedrock stop reason for diagnosis.
- The AI Investigation page displays a clear notice when the fallback is used rather than showing a generic failed/empty investigation.

## Verification
- `python -m compileall` passed for the changed backend files.
- `python -m pytest -q backend/tests` passed (all backend tests in the uploaded project, including the new regression test).
- Frontend production build was not run because frontend dependencies were not installed in this environment. Run `npm ci` and `npm run build` in the frontend folder before deployment.
- No live AWS Bedrock or Databricks call was made in this environment. Verify with the deployed credentials and workspace after deployment.

## Deployment
Deploy both backend and frontend. The backend change is required to prevent Bedrock truncation from discarding specialist evidence. Keep your existing deployment environment variables configured separately; real `.env` files are intentionally excluded from the archive.
