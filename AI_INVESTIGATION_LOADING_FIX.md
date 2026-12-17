# AI Investigation and workspace loading fixes

## Frontend behaviour
- Workspace modules are eagerly imported and mounted after login-time dashboard and shared option/agent/recommendation/approval data preloading completes.
- Modules remain mounted in hidden page containers. Navigating between pages no longer unmounts them or repeats their initial data effects.
- The selected investigation risk is retained while navigating between modules.
- AI Investigation does not start agent analysis on page mount.
- A first explicit Run 7-Agent Investigation action runs analysis for the selected SKU/store/campaign.
- Results are stored in sessionStorage under a SKU/store/campaign-specific key and restored on revisit. The Run button becomes disabled after a successful run for that context. Selecting a different SKU/store/campaign creates a new cache key and requires an explicit run.

## Agent investigation behaviour
- Campaign risks call the campaign-scoped investigation endpoint.
- The campaign service reads the selected campaign, product, SKU/store inventory, historical sales and purchase-order evidence.
- Seven specialist evidence checks are returned, followed by one Claude synthesis call for a consolidated recommendation. This is one coordinated run, not seven separate LLM calls.
- Non-campaign SKU risks use the existing SKU-scoped deterministic specialist endpoint.
- Agent finding serialization now exposes SKU/product/store identifiers from the nested source record so the frontend can correctly group findings by the selected SKU.
- The repository and Databricks adapter now implement exact column-value retrieval used by CampaignInvestigationService. Values are parameter-bound; identifiers are validated.

## Verification
- Frontend TypeScript project build (`tsc -b`) passed.
- Backend Python compileall passed.
- Backend tests: 25 passed.
- Vite production bundling could not be run in this Linux container because the uploaded node_modules is missing the optional `@rollup/rollup-linux-x64-gnu` package. Run `npm ci` then `npm run build` locally before deployment.
