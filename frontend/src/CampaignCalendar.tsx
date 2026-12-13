import { useMemo, useState } from "react";
import type { DashboardOverview } from "./App";
import { formatUSD } from "./currency";

type Tone = "active" | "risk" | "planned" | "completed" | "unknown";
type Campaign = {
  id: string; name: string; start: string; end: string; tone: Tone; sku: string; store: string;
  status: string; discount: number; plannedPrice: number; quantity: number; budget: number;
  campaignType: string; channel: string; source: string; stock: number | null; incoming: number;
  available: number | null; shortage: number; riskLevel: string; nextDelivery: string;
  poCount: number; poRisk: string[]; evidenceDate: string; riskReasons: string[]; riskState: string;
};
type Props = { onNavigate: (label: string) => void; dashboardData: DashboardOverview | null; onInvestigateCampaign?: (campaign: Campaign) => void };
const num = (o: any, keys: string[], fallback = 0) => {
  for (const k of keys) { const v = o?.[k]; if (v !== undefined && v !== null && v !== "") { const n = Number(v); if (Number.isFinite(n)) return n; } }
  return fallback;
};
const nullableNum = (o: any, keys: string[]): number | null => {
  for (const k of keys) { const v = o?.[k]; if (v !== undefined && v !== null && v !== "") { const n = Number(v); if (Number.isFinite(n)) return n; } }
  return null;
};
const date = (v: any) => { if (!v) return ""; const s = String(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const money = (n?: number | null) => n == null ? "—" : formatUSD(n);
const key = (v: any) => String(v ?? "").trim().toLowerCase();
const severity = (v: any) => String(v ?? "").trim().toUpperCase();

function assessCampaign(p: any, inventoryBySkuStore: Map<string, any>, poBySkuStore: Map<string, any[]>, today: string): Campaign {
  const sku = String(p.sku_id ?? p.sku ?? p.product_id ?? "—");
  const store = String(p.store_id ?? "—");
  const start = date(p.planned_start_date), end = date(p.planned_end_date);
  const quantity = num(p, ["planned_quantity"]);
  const lookupKey = `${key(sku)}::${key(store)}`;
  const matchedInventory = inventoryBySkuStore.get(lookupKey);
  const inv = matchedInventory ? { ...p, ...matchedInventory } : (p.stock_quantity !== undefined ? p : undefined);
  const pos = poBySkuStore.get(lookupKey) ?? [];
  const openPOs = pos.filter(r => !["DELIVERED", "CLOSED", "CANCELLED", "RECEIVED"].includes(severity(r.po_status ?? r.order_status)));
  const incoming = inv ? num(inv, ["incoming_quantity", "outstanding_quantity"]) : 0;
  const stock = inv ? nullableNum(inv, ["stock_quantity"]) : null;
  const available = inv ? (nullableNum(inv, ["available_after_incoming"]) ?? ((stock ?? 0) + incoming)) : null;
  const shortage = inv ? num(inv, ["projected_shortage_units", "shortage_quantity"]) : 0;
  const invRisk = severity(inv?.campaign_risk_level ?? inv?.inventory_risk_level ?? inv?.promotion_risk);
  const nextDelivery = date(inv?.next_delivery_date ?? inv?.next_expected_delivery) || openPOs.map(r => date(r.expected_delivery_date)).filter(Boolean).sort()[0] || "";
  const evidenceDate = date(inv?.as_of_date ?? inv?.snapshot_date);
  const riskReasons: string[] = [];
  const poRisk: string[] = [];
  if (!inv) riskReasons.push("No matching SKU/store inventory record; stock risk cannot be verified.");
  else {
    const effectiveAvailable = available ?? ((stock ?? 0) + incoming);
    if (effectiveAvailable < quantity) riskReasons.push(`Available stock after listed inbound supply (${effectiveAvailable.toLocaleString()}) is below planned campaign quantity (${quantity.toLocaleString()}).`);
    if (shortage > 0) riskReasons.push(`Inventory snapshot reports a shortage of ${shortage.toLocaleString()} units.`);
    if (["HIGH", "CRITICAL"].includes(invRisk)) riskReasons.push(`Inventory risk level is ${invRisk}.`);
    if (nextDelivery && nextDelivery > start) riskReasons.push(`Next listed delivery is ${nextDelivery}, after campaign start (${start}).`);
  }
  for (const po of pos) {
    const st = severity(po.po_status), dr = severity(po.delivery_risk ?? po.po_risk_level), ds = severity(po.delivery_status);
    const delay = num(po, ["delivery_delay_days"]);
    if (!["DELIVERED", "CLOSED", "CANCELLED", "RECEIVED"].includes(st)) {
      const expected = date(po.expected_delivery_date);
      const late = dr === "HIGH" || dr === "CRITICAL" || ds.includes("DELAY") || ds.includes("LATE") || delay > 0;
      poRisk.push(`${po.po_id ?? "Purchase order"}: replenishment not confirmed complete${expected ? `; expected ${expected}` : "; delivery date unavailable"}${late ? `; delivery risk ${dr || ds || "DELAYED"}${delay > 0 ? ` (${delay} day delay)` : ""}` : ""}`);
    }
  }
  if (openPOs.length && nextDelivery && nextDelivery > start) poRisk.push(`${openPOs.length} open PO(s); next delivery ${nextDelivery} is after campaign start.`);
  const explicitComplete = severity(p.campaign_status).includes("COMPLETE");
  const completedByDate = !!end && end <= today;
  const isCompleted = explicitComplete || completedByDate;
  const hasRisk = riskReasons.length > 0 || poRisk.length > 0;
  let status = String(p.campaign_status ?? "PLANNED").toUpperCase();
  let tone: Tone = "planned";
  // Completion is the campaign lifecycle state. Keep risk as separate evidence;
  // never recolour a completed campaign as "At risk" just because an old snapshot flags it.
  if (isCompleted) { status = "COMPLETED"; tone = "completed"; }
  else if (hasRisk) { status = "AT RISK"; tone = "risk"; }
  else if (start <= today && end >= today) { status = "IN PROGRESS"; tone = "active"; }
  else if (!inv) { status = "INSUFFICIENT EVIDENCE"; tone = "unknown"; }
  else { status = "UPCOMING"; tone = "planned"; }
  return {
    id: String(p.campaign_id ?? ""), name: String(p.campaign_name ?? "Unnamed campaign"), start, end, tone,
    sku, store, status, discount: num(p,["planned_discount_pct"]), plannedPrice: num(p,["planned_selling_price"]),
    quantity, budget: num(p,["campaign_budget"]), campaignType: String(p.campaign_type ?? "—"),
    channel: String(p.marketing_channel ?? "—"), source: String(p.source_file ?? "—"), stock, incoming, available,
    shortage, riskLevel: invRisk || "—", nextDelivery, poCount: openPOs.length, poRisk, evidenceDate,
    riskReasons, riskState: hasRisk ? "RISK" : inv ? "NO RISK FLAG" : "UNKNOWN",
  };
}

export default function CampaignCalendar({ onNavigate, dashboardData, onInvestigateCampaign }: Props) {
  const today = todayISO();
  const inventoryRows = [...(dashboardData?.inventory_risks ?? []), ...(dashboardData?.sim_inventory ?? [])];
  const poRows = [...(dashboardData?.purchase_order_analytics ?? []), ...(dashboardData?.sim_purchase_orders ?? [])];
  const inventoryBySkuStore = new Map<string, any>();
  for (const row of inventoryRows) {
    const k = `${key(row.sku ?? row.sku_id ?? row.product_id)}::${key(row.store_id)}`;
    const existing = inventoryBySkuStore.get(k);
    if (!existing || date(row.as_of_date ?? row.snapshot_date) > date(existing.as_of_date ?? existing.snapshot_date)) inventoryBySkuStore.set(k, row);
  }
  const poBySkuStore = new Map<string, any[]>();
  for (const row of poRows) {
    const k = `${key(row.sku ?? row.sku_id ?? row.product_id)}::${key(row.store_id)}`;
    const list = poBySkuStore.get(k) ?? [];
    list.push(row);
    poBySkuStore.set(k, list);
  }
  const standardPlans = dashboardData?.marketing_campaign_plan ?? [];
  const simulatedPlans = dashboardData?.marketing_campaign_plan_sim ?? [];
  // Campaign plans are the source of campaign identity and lifecycle status.
  // Risk analysis is evidence joined by campaign_id, not another campaign list.
  // This prevents the risk table from duplicating campaigns or overwriting statuses.
  const riskByCampaign = new Map(
    (dashboardData?.campaign_risk_analysis ?? []).map((r: any) => [String(r.campaign_id), r])
  );
  const allPlans = [...standardPlans, ...simulatedPlans];
  const dedupedPlans = Array.from(
    new Map(allPlans.filter((p: any) => p.campaign_id).map((p: any) => [String(p.campaign_id), p])).values()
  );
  const campaigns: Campaign[] = dedupedPlans
    .map((p: any) => {
      const risk = riskByCampaign.get(String(p.campaign_id));
      return assessCampaign(risk ? { ...risk, ...p } : p, inventoryBySkuStore, poBySkuStore, today);
    })
    .filter(c => c.start && c.end);
  const historyRows = dashboardData?.promotion_performance ?? [];
  const [month, setMonth] = useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1); });
  const [selected, setSelected] = useState<Campaign | null>(null);
  const year = month.getFullYear(), monthIndex = month.getMonth();
  const monthName = month.toLocaleString("en-US", { month: "long", year: "numeric" });
  const firstWeekday = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells = useMemo(() => { const total = Math.ceil((firstWeekday + daysInMonth) / 7) * 7; return Array.from({ length: total }, (_, i) => { const d = i - firstWeekday + 1; return d < 1 || d > daysInMonth ? null : d; }); }, [firstWeekday, daysInMonth]);
  const dayEvents = (day: number) => { const d = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`; return campaigns.filter(c => c.start <= d && c.end >= d); };
  const changeMonth = (offset: number) => setMonth(new Date(year, monthIndex + offset, 1));
  const riskCount = campaigns.filter(c => c.tone === "risk").length;
  const completedCount = campaigns.filter(c => c.status.startsWith("COMPLETED")).length;
  const asOf = [...new Set(inventoryRows.map(r => date(r.as_of_date ?? r.snapshot_date)).filter(Boolean))].sort().pop() || "Not available";

  return <section className="calendar-page">
    <div className="calendar-heading"><div><div className="calendar-title-line"><h1>Campaign Calendar</h1><span className="calendar-tag">{dashboardData ? "CONNECTED BUSINESS DATA" : "WAITING FOR DATA"}</span></div><p>Campaign schedule with SKU/store stock, replenishment and unresolved purchase-order risk.</p></div></div>
    {!dashboardData && <div className="panel empty-state">Waiting for dashboard data from the API.</div>}
    {dashboardData && campaigns.length === 0 && <div className="panel empty-state">No planned campaign records were returned from marketing_campaign_plan.</div>}
    <div className="calendar-summary-grid">
      <div className="panel calendar-summary-card"><span>CAMPAIGNS IN PORTFOLIO</span><strong>{campaigns.length}</strong></div>
      <div className="panel calendar-summary-card risk-summary"><span>CAMPAIGNS AT RISK</span><strong>{riskCount}</strong></div>
      <div className="panel calendar-summary-card"><span>COMPLETED</span><strong>{completedCount}</strong></div>
      <div className="panel calendar-summary-card"><span>INVENTORY EVIDENCE AS OF</span><strong>{asOf}</strong></div>
    </div>
    <article className="panel month-panel">
      <div className="month-heading"><h2>{monthName} — Campaign Status & Risk</h2><div className="calendar-legend"><span><i className="legend-dot active-dot"/>Planned / In progress</span><span><i className="legend-dot risk-dot"/>At risk</span><span><i className="legend-dot completed-dot"/>Completed</span></div></div>
      <div className="month-controls"><button className="secondary-button" onClick={() => changeMonth(-1)}>← Previous</button><button className="secondary-button" onClick={() => { const now = new Date(); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); }}>Today</button><button className="secondary-button" onClick={() => changeMonth(1)}>Next →</button></div>
      <div className="calendar-grid">{["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map(d => <div className="weekday" key={d}>{d}</div>)}{cells.map((day, i) => <div key={i} className={`calendar-day ${day ? "" : "empty-day"} ${day && `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}` === today ? "today" : ""}`} aria-current={day && `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}` === today ? "date" : undefined}>{day && <><strong>{month.toLocaleString("en-US", { month: "short" })} {day}</strong><div className="day-event-list">{dayEvents(day).map(c => <button key={c.id} className={`day-event ${c.tone}`} onClick={() => setSelected(c)} title={`${c.name} · ${c.status}`}>{c.tone === "risk" ? "⚠ " : c.tone === "completed" ? "✓ " : ""}{c.name}</button>)}</div></>}</div>)}</div>
      {selected && <div className="calendar-event-detail"><button className="close-detail" onClick={() => setSelected(null)}>×</button><button className="primary-button" onClick={() => onInvestigateCampaign?.(selected)}>Run AI Investigation →</button><div><span className={`calendar-status ${selected.tone}`}>{selected.status}</span><strong>{selected.name}</strong><small>{selected.id} · SKU {selected.sku} · Store {selected.store} · {selected.start} to {selected.end}</small><p>{selected.campaignType} · {selected.channel} · Discount {selected.discount}% · Planned quantity {selected.quantity.toLocaleString()}</p><p>Planned price: {money(selected.plannedPrice)} · Budget: {money(selected.budget)}</p>{selected.tone === "completed" && <p><b>Campaign outcome:</b> Marked completed in the campaign schedule. Actual sales and profit results are shown separately only where recorded performance data is available.</p>}<p><b>Stock evidence:</b> On hand {selected.stock == null ? "Not available" : selected.stock.toLocaleString()} · Incoming {selected.incoming.toLocaleString()} · Available after incoming {selected.available == null ? "Not available" : selected.available.toLocaleString()} · Shortage {selected.shortage.toLocaleString()}</p><p><b>Inventory risk:</b> {selected.riskLevel} · <b>Open POs:</b> {selected.poCount} · <b>Next delivery:</b> {selected.nextDelivery || "Not available"}</p><p><b>Risk assessment:</b> {selected.riskReasons.length || selected.poRisk.length ? [...selected.riskReasons, ...selected.poRisk].join(" ") : selected.riskState === "UNKNOWN" ? "Insufficient matching inventory evidence. Do not interpret as safe." : "No current stock/PO risk flag found in the available snapshot."}</p>{selected.tone === "completed" && selected.riskState === "RISK" && <p><b>Post-campaign review:</b> Historical inventory or purchase-order evidence indicates a risk flag. Review the campaign outcome separately; the risk flag alone does not prove a loss.</p>}<p><b>Evidence as of:</b> {selected.evidenceDate || "Not available"}. This is a snapshot-based assessment, not live inventory.</p></div></div>}
    </article>
    <article className="panel outcome-panel"><div className="panel-heading"><div><h2>Campaign Risk Register</h2><p>Risk is matched by exact SKU and store. Unresolved risk is carried across every calendar day in the campaign window.</p></div><span className="panel-caption">{riskCount} at risk · {campaigns.length} total</span></div><div className="outcome-scroll"><table className="outcome-table"><thead><tr><th>CAMPAIGN</th><th>SKU / STORE</th><th>DATES</th><th>STATUS</th><th>STOCK / PLANNED QTY</th><th>PO / NEXT DELIVERY</th><th>RISK EVIDENCE</th></tr></thead><tbody>{campaigns.map(c => <tr key={c.id}><td>{c.name}<small>{c.id}</small></td><td>{c.sku}<small>{c.store}</small></td><td>{c.start}<small>to {c.end}</small></td><td><span className={`calendar-status ${c.tone}`}>{c.status}</span></td><td>{c.available == null ? "—" : c.available.toLocaleString()} / {c.quantity.toLocaleString()}<small>On hand {c.stock == null ? "—" : c.stock.toLocaleString()} · shortage {c.shortage}</small></td><td>{c.poCount} open<small>{c.nextDelivery || "No delivery date"}</small></td><td>{[...c.riskReasons, ...c.poRisk].join(" ") || (c.riskState === "UNKNOWN" ? "Insufficient evidence" : "No current risk flag")}</td></tr>)}</tbody></table></div></article>
    <article className="panel outcome-panel"><div className="panel-heading"><div><h2>Completed Campaigns</h2><p>Campaigns marked completed by the December 14 presentation cut-off.</p></div><span className="panel-caption">{completedCount} completed</span></div><div className="outcome-scroll"><table className="outcome-table"><thead><tr><th>CAMPAIGN</th><th>SKU / STORE</th><th>CAMPAIGN DATES</th><th>PLANNED UNITS</th><th>DISCOUNT</th><th>PERFORMANCE OUTCOME</th></tr></thead><tbody>{campaigns.filter(c => c.tone === "completed").sort((a,b) => a.end.localeCompare(b.end)).map(c => <tr key={`completed-${c.id}`}><td>{c.name}<small>{c.id}</small></td><td>{c.sku}<small>{c.store}</small></td><td>{c.start}<small>to {c.end}</small></td><td>{c.quantity.toLocaleString()}</td><td>{c.discount}%</td><td><span className="outcome-status">Completed</span><small>Actual sales outcome is not linked to this campaign record.</small></td></tr>)}</tbody></table></div></article>
    <article className="panel outcome-panel"><div className="panel-heading"><div><h2>Historical Promotion Performance</h2><p>Recorded promotion results, shown separately from campaign schedules and inventory risk.</p></div><span className="panel-caption">{historyRows.length} records loaded</span></div><div className="outcome-scroll"><table className="outcome-table"><thead><tr><th>PROMOTION</th><th>STATUS</th><th>START</th><th>END</th><th>ACTUAL REVENUE</th><th>ACTUAL UNITS</th><th>DEMAND ACHIEVEMENT</th></tr></thead><tbody>{historyRows.map((p: any, i: number) => <tr key={String(p.promotion_id ?? i)}><td>{String(p.promotion_name ?? p.promotion_id ?? `Promotion ${i + 1}`)}</td><td>{String(p.promotion_status ?? "—")}</td><td>{date(p.start_date) || "—"}</td><td>{date(p.end_date) || "—"}</td><td>{money(num(p, ["actual_revenue"]))}</td><td>{num(p, ["actual_units_sold"]).toLocaleString()}</td><td>{p.demand_achievement_percent == null ? "—" : `${num(p, ["demand_achievement_percent"]).toFixed(1)}%`}</td></tr>)}</tbody></table></div></article>
    <div className="calendar-footnote">Risk is based on the latest available inventory snapshot ({asOf}) and loaded purchase-order records. It is not live monitoring. A completed campaign with risk evidence is flagged for review; the snapshot cannot prove whether the issue was resolved after its as-of date.</div>
    <button className="text-link" onClick={() => onNavigate("Promotion Risk Centre")}>Open Promotion Risk Centre →</button>
  </section>;
}
