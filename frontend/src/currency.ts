// Demo workspace currency display. Product/campaign source values are stored in INR.
// Fixed presentation FX rate keeps the demo consistent; replace with a dated FX feed for production.
export const INR_PER_USD = 83.5;
export const toUSD = (value: number) => value / INR_PER_USD;
export const formatUSD = (value?: number | null, maximumFractionDigits = 0) =>
  value == null || !Number.isFinite(Number(value)) ? "Not available" :
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits }).format(toUSD(Number(value)));
export const formatCompactUSD = (value?: number | null) =>
  value == null || !Number.isFinite(Number(value)) ? "Not available" :
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 }).format(toUSD(Number(value)));
