# Currency and Demo Scale Update

- Frontend financial values sourced from INR-valued product/campaign records are now displayed in USD using a fixed demo conversion assumption of 1 USD = 83.50 INR.
- The exchange rate is a presentation assumption for this synthetic demo, not a live FX quote. Replace it with a dated FX source before production use.
- Dashboard aggregate revenue, gross profit, and total units are normalized by 1,000 for a more readable synthetic retail demonstration scale. SKU-level selling prices, unit costs, inventory quantities, and campaign quantities are not scaled.
- No Databricks source tables are modified by this frontend change. The underlying synthetic Gold data remains unchanged.
- Currency formatting has been aligned across Executive Command Centre, Promotion Risk Centre, AI Investigation, Recommendation Simulator, Promotion Planner, Campaign Calendar, and Agent Control Room.

## Important demo disclosure
The dashboard aggregate normalization is a display-layer adjustment for the current synthetic dataset. Do not describe it as a source-data correction or a measured business result. For production, normalize the synthetic source records in the Databricks data-generation/ETL layer and use an approved FX rate source.
