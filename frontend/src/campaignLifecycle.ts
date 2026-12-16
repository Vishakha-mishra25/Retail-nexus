/**
 * Shared campaign lifecycle rules used by the Executive Command Centre and Calendar.
 * Demo as-of date is fixed to the December 18, 2026 presentation scenario.
 * After the demo, replace this with a server-provided business as-of date.
 */
export const CAMPAIGN_DEMO_AS_OF_DATE = "2026-12-18";

export type CampaignLifecycleStatus = "COMPLETED" | "IN_PROGRESS" | "PLANNED";

const asDate = (value: unknown): string => String(value ?? "").slice(0, 10);

export function buildCampaignPortfolio(
  standardPlans: Record<string, any>[] = [],
  simulatedPlans: Record<string, any>[] = [],
): Record<string, any>[] {
  const byId = new Map<string, Record<string, any>>();
  for (const row of [...standardPlans, ...simulatedPlans]) {
    const id = String(row?.campaign_id ?? "").trim();
    if (!id) continue;
    // Simulation rows enrich/override the matching standard row only when the
    // same campaign ID exists; distinct IDs remain separate portfolio campaigns.
    byId.set(id, { ...(byId.get(id) ?? {}), ...row });
  }
  return [...byId.values()];
}

export function getCampaignLifecycleStatus(
  campaign: Record<string, any>,
  asOfDate = CAMPAIGN_DEMO_AS_OF_DATE,
): CampaignLifecycleStatus {
  const start = asDate(campaign.planned_start_date ?? campaign.start_date);
  const end = asDate(campaign.planned_end_date ?? campaign.end_date);
  if (!start || !end) return "PLANNED";
  if (end < asOfDate) return "COMPLETED";
  if (start <= asOfDate && end >= asOfDate) return "IN_PROGRESS";
  return "PLANNED";
}

export function getCampaignStatusCounts(campaigns: Record<string, any>[]) {
  return campaigns.reduce((counts, campaign) => {
    const status = getCampaignLifecycleStatus(campaign);
    counts[status] += 1;
    return counts;
  }, { COMPLETED: 0, IN_PROGRESS: 0, PLANNED: 0 });
}

export function getInventorySnapshotAsOf(
  standardInventory: Record<string, any>[] = [],
  simulatedInventory: Record<string, any>[] = [],
): string {
  const dates = [...standardInventory, ...simulatedInventory]
    .map(row => asDate(row.as_of_date ?? row.snapshot_date))
    .filter(value => /^\\d{4}-\\d{2}-\\d{2}$/.test(value))
    .sort();
  return dates.length ? dates[dates.length - 1] : "Not available";
}
