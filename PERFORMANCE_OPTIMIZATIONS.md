# Performance optimizations

This update targets the measured bottlenecks in the current dashboard implementation.

## Changes
- Dashboard table reads run concurrently with a bounded pool (6 workers) instead of sequentially.
- Dashboard overview is cached in-process for 60 seconds to avoid repeating the same 13 Databricks reads on every request.
- FastAPI GZip middleware compresses larger API responses.
- Frontend risk calculations now build SKU/store indexes once. The old code repeatedly scanned up to 5,000 purchase orders for each of 15,000 inventory rows.
- Removed full dashboard JSON console logging, which serialized and printed a large payload on every refresh.
- Main workspace modules and Copilot are lazy-loaded so the initial JavaScript bundle is smaller.

## Deployment verification
1. Run `python -m compileall backend`.
2. Run frontend `npm ci` then `npm run build` on the deployment/build machine.
3. Deploy and compare Render request duration for `/api/v1/dashboard/overview`.
4. In browser DevTools Network, verify the dashboard response has `Content-Encoding: gzip`.
5. Navigate between modules and verify each lazy-loaded module opens correctly.
6. Confirm dashboard data refreshes after the 60-second cache expires.

## Notes
- The 60-second cache is process-local. Multiple Render instances maintain independent caches.
- The full simulation data is still returned to preserve current Risk Centre and Campaign Calendar functionality. The response is compressed; a future improvement would be page-specific APIs so modules fetch only the data they need.
- Databricks calls use up to six concurrent connections. If the SQL Warehouse throttles or shows higher load, reduce `max_workers` to 3.
