import { useEffect, useMemo, useState } from "react";
import type { DashboardOverview } from "./App";
import { formatUSD } from "./currency";

type Props = {
  onNavigate: (label: string) => void;
  dashboardData: DashboardOverview | null;
  selectedSku?: string;
  riskContext?: any;
  recommendation?: any;
  authToken: string | null;
};
type Inputs = {
  datasets: Record<string, Record<string, any>[]>;
  calendar_context?: Record<string, Record<string, any>[]>;
  source_status?: Record<string, { status: string; rows: number; scope?: string }>;
  store_options?: { store_id: string; store_name: string }[];
  data_environment?: string;
};
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";
const money = (n?: number) => formatUSD(n);
const get = (row: any, keys: string[]) => {
  if (!row) return undefined;
  const values = new Map(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]));
  for (const key of keys) { const value = values.get(key.toLowerCase()); if (value !== undefined && value !== null && value !== "") return value; }
  return undefined;
};
const num = (value: any): number | undefined => { if (value === undefined || value === null || value === "") return undefined; const n = Number(value); return Number.isFinite(n) ? n : undefined; };
const text = (value: any, fallback = "Not available in connected data") => value === undefined || value === null || value === "" ? fallback : String(value);
const firstRow = (rows: any[], keys: string[], value: any) => rows.find(row => String(get(row, keys) ?? "") === String(value));

export default function RecommendationSimulator({ onNavigate, selectedSku, riskContext, recommendation, authToken }: Props) {
  const raw = riskContext?.raw ?? riskContext?.source_record ?? recommendation?.source_record ?? recommendation?.raw ?? {};
  const sku = String(recommendation?.sku ?? riskContext?.sku ?? selectedSku ?? get(raw, ["sku", "sku_id", "product_sku", "product_id", "item_sku"]) ?? "");
  const storeId = String(recommendation?.store_id ?? riskContext?.store_id ?? get(raw, ["store_id", "store_code", "location_id"]) ?? "");
  const selectedPoId = String(recommendation?.po_id ?? get(raw, ["po_id", "purchase_order_id"]) ?? riskContext?.po_id ?? "");
  const [inputs, setInputs] = useState<Inputs | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);
  const [recoveryRate, setRecoveryRate] = useState(70);
  const [exposureDays, setExposureDays] = useState(30);
  const [selectedActionIndex, setSelectedActionIndex] = useState(0);
  const remediationPlan: any[] = Array.isArray(recommendation?.remediation_plan) ? recommendation.remediation_plan : [];
  const selectedAction = remediationPlan[selectedActionIndex] ?? (recommendation?.recommended_action ? { action: recommendation.recommended_action, agent_name: recommendation.agent_name, priority: recommendation.priority } : undefined);

  useEffect(() => {
    if (!authToken || !sku) { setInputs(null); return; }
    const controller = new AbortController();
    const load = async () => {
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ sku });
        if (storeId && storeId !== "—") params.set("store_id", storeId);
        if (selectedPoId && selectedPoId !== "—") params.set("po_id", selectedPoId);
        const response = await fetch(`${API_BASE}/api/v1/simulator/inputs?${params}`, { signal: controller.signal, headers: { Authorization: `Bearer ${authToken}` } });
        if (!response.ok) throw new Error(`Could not load evidence (HTTP ${response.status}).`);
        setInputs(await response.json());
      } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load source evidence."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    };
    void load();
    return () => controller.abort();
  }, [authToken, sku, storeId, selectedPoId]);

  useEffect(() => { setApplied(false); }, [recommendation?.id, recommendation?.decision_id, riskContext?.id]);

  const evidence = useMemo(() => {
    const ds = inputs?.datasets ?? {};
    const productRows = [...(ds.product_performance ?? []), ...(ds.sim_products ?? [])];
    const operationalInventoryRows = ds.sim_inventory ?? [];
    const goldInventoryRows = ds.inventory_risk ?? [];
    const poRows = [...(ds.purchase_order_analytics ?? []), ...(ds.sim_purchase_orders ?? [])];
    const skuKeys = ["sku", "sku_id", "product_sku", "product_id", "item_sku"];
    const exactSku = (r: any) => String(get(r, skuKeys) ?? "").trim().toLowerCase() === sku.trim().toLowerCase();
    const productMatches = productRows.filter(exactSku);
    const product = productMatches.find(r => get(r, ["selling_price", "current_selling_price", "avg_selling_price", "unit_price", "price"]) !== undefined || get(r, ["unit_cost", "avg_unit_cost", "cost_price"]) !== undefined) ?? productMatches[0];
    const inSelectedStore = (r: any) => exactSku(r) && (!storeId || storeId === "—" || String(get(r, ["store_id", "store_code", "location_id"]) ?? "").trim().toLowerCase() === storeId.trim().toLowerCase());
    const operationalInventoryMatches = operationalInventoryRows.filter(inSelectedStore);
    const goldInventoryMatches = goldInventoryRows.filter(inSelectedStore);
    // Bronze simulation inventory is the operational stock authority. Only fall
    // back to the legacy Gold inventory-risk view when no Bronze row is available.
    const inventoryMatches = operationalInventoryMatches.length ? operationalInventoryMatches : goldInventoryMatches;
    const inventory = inventoryMatches.sort((a,b) => String(get(b,["snapshot_date","as_of_date","updated_at"]) ?? "").localeCompare(String(get(a,["snapshot_date","as_of_date","updated_at"]) ?? "")))[0];
    const poMatches = poRows.filter(r => exactSku(r) && (!storeId || storeId === "—" || String(get(r, ["store_id", "store_code", "location_id"]) ?? "").trim().toLowerCase() === storeId.trim().toLowerCase()) && (!selectedPoId || String(get(r, ["po_id", "purchase_order_id"]) ?? "").trim().toLowerCase() === selectedPoId.trim().toLowerCase()));
    // The selected risk record is a valid SKU/store evidence source too. Keep it as
    // a fallback when the inputs endpoint returns no matching rows (e.g. legacy IDs).
    const campaignRiskRows = ds.campaign_risk_analysis ?? [];
    const campaignRisk = campaignRiskRows.find((r:any) =>
      String(get(r, ["product_id"]) ?? "").trim().toLowerCase() === sku.trim().toLowerCase() &&
      (!storeId || String(get(r, ["store_id"]) ?? "").trim().toLowerCase() === storeId.trim().toLowerCase())
    );
    // Prefer the exact, latest SKU/store operational inventory row. Campaign-risk
    // and selected-risk records enrich campaign/PO context, but must not overwrite
    // verified on-hand stock or daily demand from the operational inventory table.
    const inventoryEvidence = {
      ...(raw ?? {}),
      ...(campaignRisk ?? {}),
      ...(inventory ?? {}),
    };
    // Daily simulation sales are exact SKU/store records; legacy aggregated sales remain excluded.
    const salesMatches: any[] = (ds.sim_sales_daily ?? []).filter(r => exactSku(r) && (!storeId || storeId === "—" || String(get(r, ["store_id"]) ?? "").trim().toLowerCase() === storeId.trim().toLowerCase()));
    const campaignPrice = num(get(inventoryEvidence, ["planned_selling_price", "campaign_selling_price", "discounted_selling_price"]));
    const price = campaignPrice ?? num(get(product, ["selling_price", "current_selling_price", "avg_selling_price", "unit_price", "price"]) ?? get(inventoryEvidence, ["selling_price", "unit_price", "price"]));
    const cost = num(get(product, ["unit_cost", "avg_unit_cost", "cost_price"]) ?? get(inventoryEvidence, ["unit_cost", "cost_price"]));
    const stock = num(get(inventory, ["stock_quantity", "on_hand_quantity", "available_stock"])
      ?? get(campaignRisk, ["stock_quantity", "on_hand_quantity", "available_stock"])
      ?? get(raw, ["stock_quantity", "on_hand_quantity", "available_stock"]));
    const availableAfterIncoming = num(get(inventory, ["available_after_incoming"])
      ?? get(campaignRisk, ["available_after_incoming"])
      ?? get(raw, ["available_after_incoming"]));
    const explicitShortage = num(get(inventoryEvidence, ["shortage_quantity", "stockout_units", "demand_gap_units"]));
    const reorderLevel = num(get(inventoryEvidence, ["reorder_level", "reorder_point", "minimum_stock"]));
    const promoDemand = num(get(inventoryEvidence, ["planned_units", "promotional_demand", "planned_quantity", "forecast_demand", "projected_demand"]));
    const dailyDemandForCampaign = num(get(inventory, ["avg_daily_units_28d", "avg_daily_demand", "daily_demand"])
      ?? get(campaignRisk, ["avg_daily_units_28d", "avg_daily_demand", "daily_demand"])
      ?? get(raw, ["avg_daily_units_28d", "avg_daily_demand", "daily_demand"]));
    const campaignStart = get(inventoryEvidence, ["planned_start_date", "campaign_start_date"]);
    const campaignEnd = get(inventoryEvidence, ["planned_end_date", "campaign_end_date"]);
    const campaignStartMs = campaignStart ? Date.parse(String(campaignStart)) : NaN;
    const campaignEndMs = campaignEnd ? Date.parse(String(campaignEnd)) : NaN;
    const campaignDays = Number.isFinite(campaignStartMs) && Number.isFinite(campaignEndMs) && campaignEndMs >= campaignStartMs
      ? Math.floor((campaignEndMs - campaignStartMs) / 86400000) + 1
      : undefined;
    const baselineCampaignDemand = dailyDemandForCampaign !== undefined && campaignDays !== undefined
      ? dailyDemandForCampaign * campaignDays
      : undefined;
    const calculatedCampaignShortage = stock !== undefined && promoDemand !== undefined && baselineCampaignDemand !== undefined
      ? Math.max(0, baselineCampaignDemand + promoDemand - stock)
      : undefined;
    const shortage = calculatedCampaignShortage ?? explicitShortage ?? (stock !== undefined && reorderLevel !== undefined ? Math.max(0, reorderLevel - stock) : undefined);
    const expectedDelivery = get(inventoryEvidence, ["next_delivery_date", "next_expected_delivery"]) ?? get(poMatches[0], ["expected_delivery_date"]) ?? get(raw, ["next_expected_delivery"]);
    const sourceRisk = get(inventoryEvidence, ["inventory_risk_level", "promotion_risk", "campaign_risk_level"]) ?? get(poMatches[0], ["po_risk_level", "delivery_risk"]);
    const sourceDate = get(inventoryEvidence, ["as_of_date", "snapshot_date"]);
    const supplier = get(poMatches[0], ["supplier_name", "supplier_id"]) ?? get(raw, ["supplier_name", "supplier_id"]);
    const poId = get(poMatches[0], ["po_id"]) ?? get(raw, ["po_id"]);
    const overdueQuantity = poMatches.reduce((sum, row) => {
      const isDelayed = String(get(row, ["order_status", "po_status", "status"]) ?? "").toUpperCase().includes("DELAY");
      return sum + (isDelayed ? (num(get(row, ["outstanding_quantity"])) ?? 0) : 0);
    }, 0) || (num(get(raw, ["overdue_quantity"])) ?? 0);
    const dailyDemand = dailyDemandForCampaign;
    const salesUnits = salesMatches.reduce((sum, row) => sum + (num(get(row, ["units_sold"])) ?? 0), 0);
    const salesRevenue = salesMatches.reduce((sum, row) => sum + (num(get(row, ["total_revenue"])) ?? 0), 0);
    const inferredPrice = salesUnits > 0 && salesRevenue > 0 ? salesRevenue / salesUnits : undefined;
    const recommendedDate = recommendation?.recommended_date ?? recommendation?.alternative_date ?? recommendation?.evidence?.recommended_date;
    return { product, productMatches, inventory: inventoryEvidence, inventoryMatches, poMatches, salesMatches, price: price ?? inferredPrice, cost, stock, availableAfterIncoming, shortage, promoDemand, baselineCampaignDemand, campaignDays, calculatedCampaignShortage, sourceRisk, sourceDate, expectedDelivery, supplier, poId, recommendedDate, overdueQuantity, dailyDemand, salesUnits, salesRevenue };
  }, [inputs, sku, storeId, selectedPoId, recommendation]);

  const impactModel = useMemo(() => {
    const shortage = evidence.shortage;
    const promoDemand = evidence.promoDemand;
    const available = evidence.availableAfterIncoming ?? evidence.stock;
    const demandGap = promoDemand !== undefined && available !== undefined ? Math.max(0, promoDemand - available) : undefined;
    // Estimate units exposed during the selected delay window. Overdue PO units
    // are not treated as available stock; exposure is capped by the observed demand
    // in the window and by the actual overdue quantity.
    const poExposure = evidence.overdueQuantity > 0 && evidence.dailyDemand !== undefined
      ? Math.min(evidence.overdueQuantity, evidence.dailyDemand * exposureDays)
      : undefined;
    const windowDemandGap = evidence.dailyDemand !== undefined && evidence.stock !== undefined
      ? Math.max(0, evidence.dailyDemand * exposureDays - evidence.stock)
      : undefined;
    // When campaign duration, baseline demand and planned units are known, the
    // campaign fulfilment shortfall is the primary exposure. Delayed PO quantity
    // is a supply risk signal, not automatically lost sales, so it is not added
    // on top of the campaign shortfall.
    const calculatedExposure = evidence.calculatedCampaignShortage !== undefined
      ? evidence.calculatedCampaignShortage
      : Math.max(shortage ?? 0, demandGap ?? 0, poExposure ?? 0, windowDemandGap ?? 0);
    const unitsAtRisk = calculatedExposure > 0 ? calculatedExposure : undefined;
    const recoverableUnits = unitsAtRisk !== undefined && selectedAction ? unitsAtRisk * recoveryRate / 100 : undefined;
    const revenueAtRisk = unitsAtRisk !== undefined && evidence.price !== undefined ? unitsAtRisk * evidence.price : undefined;
    const revenueProtected = recoverableUnits !== undefined && evidence.price !== undefined ? recoverableUnits * evidence.price : undefined;
    const grossProfitAtRisk = unitsAtRisk !== undefined && evidence.price !== undefined && evidence.cost !== undefined ? unitsAtRisk * (evidence.price - evidence.cost) : undefined;
    const grossProfitProtected = recoverableUnits !== undefined && evidence.price !== undefined && evidence.cost !== undefined ? recoverableUnits * (evidence.price - evidence.cost) : undefined;
    const remainingUnits = unitsAtRisk !== undefined && recoverableUnits !== undefined ? Math.max(0, unitsAtRisk - recoverableUnits) : undefined;
    const driver = evidence.calculatedCampaignShortage !== undefined && evidence.calculatedCampaignShortage > 0
      ? `Campaign demand exceeds verified on-hand stock by ${evidence.calculatedCampaignShortage.toLocaleString("en-IN", { maximumFractionDigits: 1 })} units`
      : shortage !== undefined && shortage > 0 ? "Connected inventory shortage / reorder gap" : demandGap !== undefined && demandGap > 0 ? "Connected promotional demand exceeds available stock" : poExposure !== undefined && poExposure > 0 ? "Delayed purchase order may constrain replenishment; units are not automatically treated as lost sales" : windowDemandGap !== undefined && windowDemandGap > 0 ? "Observed SKU/store demand exceeds on-hand stock within the selected exposure window" : "No quantified SKU/store risk driver is available";
    const canEstimate = unitsAtRisk !== undefined && unitsAtRisk > 0 && evidence.price !== undefined && evidence.cost !== undefined;
    return { unitsAtRisk, recoverableUnits, remainingUnits, revenueAtRisk, revenueProtected, grossProfitAtRisk, grossProfitProtected, driver, canEstimate, demandGap, poExposure };
  }, [evidence, recoveryRate, selectedAction, exposureDays]);

  const action = String(selectedAction?.action ?? recommendation?.recommended_action ?? recommendation?.action ?? recommendation?.title ?? "No AI recommendation was passed from the investigation.");
  const riskTitle = String(riskContext?.title ?? recommendation?.title ?? "Selected retail risk");
  const hasFinancialImpact = impactModel.canEstimate;

  return <section className="sim-page">
    <div className="sim-heading">
      <div><div className="sim-title-line"><h1>AI Recommendation &amp; Business Impact</h1><span>Investigation-led what-if analysis</span></div>
        <p>See the business impact of resolving this specific risk using the recommendation produced by AI Investigations.</p></div>
      <button className="primary-button sim-apply" onClick={() => setApplied(true)} disabled={loading || !recommendation}>▶ &nbsp; Apply to Simulation</button>
    </div>
    {!recommendation && <div className="risk-empty" role="alert">No investigation recommendation was received. Open a risk in Promotion Risk Centre, complete AI Investigation, then select “Simulate AI Recommendation”.</div>}
    {error && <div className="risk-empty" role="alert">{error}</div>}

    <section className="exec-risk-card">
      <div className="exec-risk-top">
        <div>
          <div className="exec-eyebrow">EXECUTIVE DECISION BRIEF</div>
          <h2>{riskTitle}</h2>
          <p>Risk ID {text(riskContext?.id ?? recommendation?.id)} <span>·</span> SKU {text(sku)} <span>·</span> Store {text(storeId)}</p>
        </div>
        <span className={`risk-pill ${String(riskContext?.severity ?? recommendation?.priority ?? "medium").toLowerCase()}`}>{text(riskContext?.severity ?? recommendation?.priority, "REVIEW").toUpperCase()} RISK</span>
      </div>
      <div className="exec-decision-grid">
        <div className="exec-decision-main">
          <div className="exec-eyebrow">RECOMMENDED BUSINESS ACTION</div>
          {remediationPlan.length > 1 && <label className="exec-action-select">Intervention to evaluate
            <select value={selectedActionIndex} onChange={e=>{setSelectedActionIndex(Number(e.target.value));setApplied(false);}}>
              {remediationPlan.map((item:any,index:number)=><option value={index} key={`${index}-${item.agent_name}`}>{index+1}. {item.action}</option>)}
            </select>
          </label>}
          <h3>{action}</h3>
          {selectedAction?.why && <p>{selectedAction.why}</p>}
          <div className="exec-decision-meta">Priority: <strong>{text(selectedAction?.priority ?? recommendation?.priority ?? riskContext?.severity, "Review")}</strong> <span>·</span> Human approval required before operational execution</div>
        </div>
        <div className="exec-decision-side">
          <div className="exec-eyebrow">DECISION REQUIRED</div>
          <strong>Approve the proposed intervention for simulation.</strong>
          <p>Review the estimated business impact below. Applying this scenario changes this simulation only; it does not update inventory, purchase orders or campaigns.</p>
        </div>
      </div>
      {remediationPlan.length > 1 && <div className="exec-action-plan">
        <div className="exec-eyebrow">SUPPORTING ACTION PLAN</div>
        <ol>{remediationPlan.slice(0, 4).map((item:any,index:number)=><li key={`${item.step??index}-${item.agent_name??"agent"}`}><strong>{item.action}</strong>{item.why && <span>{item.why}</span>}</li>)}</ol>
      </div>}
    </section>

    <section className="metrics-grid" style={{ marginTop: 18 }}>
      <Metric label="REVENUE AT RISK" value={money(impactModel.revenueAtRisk)} note="Estimated sales exposure from the quantified campaign shortfall" tone="red" />
      <Metric label="POTENTIAL REVENUE PROTECTED" value={money(impactModel.revenueProtected)} note={`${recoveryRate}% scenario assumption · not guaranteed savings`} tone="teal" />
      <Metric label="POTENTIAL GROSS PROFIT" value={money(impactModel.grossProfitProtected)} note="Before intervention, transfer and campaign costs" tone="teal" />
      <Metric label="UNITS AT RISK" value={impactModel.unitsAtRisk === undefined ? "Not available" : impactModel.unitsAtRisk.toLocaleString("en-IN", { maximumFractionDigits: 1 })} note="Calculated campaign fulfilment shortfall" tone="blue" />
    </section>

    <section className="panel" style={{ padding: 20, marginTop: 18 }}>
      <div className="panel-heading"><div><h2>Scenario assumptions</h2><p>Change these assumptions to see the potential financial outcome. The preview does not execute an operational change.</p></div></div>
      <label style={{ display: "block", fontWeight: 600, marginBottom: 8 }}>Assumed recovery of at-risk units: {recoveryRate}%</label>
      <input aria-label="Assumed recovery percentage" type="range" min="10" max="100" step="5" value={recoveryRate} onChange={e => setRecoveryRate(Number(e.target.value))} style={{ width: "100%" }} />
      <label style={{ display: "block", fontWeight: 600, margin: "18px 0 8px" }}>Supplier-delay planning window: {exposureDays} days</label>
      <input aria-label="Exposure window days" type="range" min="7" max="90" step="1" value={exposureDays} onChange={e => setExposureDays(Number(e.target.value))} style={{ width: "100%" }} />
      <p style={{ color: "#64748b", fontSize: 13, marginBottom: 0 }}>The recovery percentage and exposure window are explicit what-if assumptions. The simulator does not claim the AI action guarantees this recovery.</p>
    </section>

    <div className="sim-content-grid" style={{ marginTop: 18 }}>
      <article className="panel sim-table-panel">
        <div className="panel-heading sim-table-heading"><h2>Business outcome comparison</h2><span className="applied-tag">{applied ? "Simulation applied" : "Preview · not applied"}</span></div>
        <div className="sim-table-scroll"><table className="sim-table"><thead><tr><th>BUSINESS MEASURE</th><th>BASELINE</th><th>SCENARIO PREVIEW</th></tr></thead><tbody>
          <tr><td>Revenue exposure remaining</td><td className="negative">{money(impactModel.revenueAtRisk)}</td><td>{money(impactModel.revenueAtRisk !== undefined && impactModel.revenueProtected !== undefined ? Math.max(0, impactModel.revenueAtRisk - impactModel.revenueProtected) : undefined)}</td></tr>
          <tr><td>Estimated revenue protected</td><td>—</td><td className="positive">{money(impactModel.revenueProtected)}</td></tr>
          <tr><td>Gross profit exposure / protected</td><td>{money(impactModel.grossProfitAtRisk)}</td><td className="positive">{money(impactModel.grossProfitProtected)}</td></tr>
          <tr><td>Inventory available</td><td>{evidence.stock === undefined ? "Not available" : `${evidence.stock.toLocaleString("en-IN")} units`}</td><td>{evidence.stock === undefined ? "Not available" : `${evidence.stock.toLocaleString("en-IN")} units · unchanged until action verified`}</td></tr>
          <tr><td>Shortage quantity</td><td>{evidence.shortage === undefined ? "Not available" : `${evidence.shortage.toLocaleString("en-IN")} units`}</td><td>{impactModel.remainingUnits === undefined ? "Not available" : `${impactModel.remainingUnits.toLocaleString("en-IN", { maximumFractionDigits: 1 })} units estimated remaining`}</td></tr>
          <tr><td>Delayed PO units in planning window</td><td>{impactModel.poExposure === undefined ? "Not quantified" : `${impactModel.poExposure.toLocaleString("en-IN", { maximumFractionDigits: 1 })} units`}</td><td>Not counted as available until receipt is confirmed</td></tr>
          <tr><td>Campaign / replenishment date</td><td>{text(get(raw, ["planned_start_date", "campaign_start_date", "expected_delivery_date"]))}</td><td>{text(evidence.recommendedDate, "No alternative date supplied")}</td></tr>
        </tbody></table></div>
        <div className="sim-selection-note"><strong>How to read this estimate · {impactModel.canEstimate ? "Calculated from connected data" : "More data required"}</strong><p>{impactModel.canEstimate ? `${impactModel.driver}. The scenario estimates ${impactModel.unitsAtRisk?.toLocaleString("en-IN", { maximumFractionDigits: 1 })} units exposed and ${impactModel.recoverableUnits === undefined ? "no quantified recovery" : impactModel.recoverableUnits.toLocaleString("en-IN", { maximumFractionDigits: 1 })} units potentially protected at the selected assumption.` : "A verified SKU/store demand gap, selling price and unit cost are required before a financial impact can be calculated."}</p><p>Potential outcomes are planning estimates, not guaranteed savings. Unverified logistics, transfer and campaign costs are excluded.</p></div>
      </article>
      <article className="panel sim-chart-panel"><div className="panel-heading"><div><h2>Expected business benefit</h2><p>Estimated from connected risk drivers and the assumptions selected on this page.</p></div></div>
        {hasFinancialImpact ? <div style={{ display: "grid", gap: 18, padding: 24 }}>
          {[["Revenue protected", impactModel.revenueProtected], ["Gross profit protected", impactModel.grossProfitProtected]].filter((x): x is [string, number] => x[1] !== undefined).map(([label, value]) => <div key={label}><div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 8 }}><b>{label}</b><b className="positive">{money(value)}</b></div><div style={{ height: 14, background: "#e8eef2", borderRadius: 20, overflow: "hidden" }}><div style={{ height: "100%", width: `${Math.max(0, Math.min(100, value / Math.max(impactModel.revenueAtRisk ?? value, value, 1) * 100))}%`, background: "#087a68", borderRadius: 20 }} /></div></div>)}
        </div> : <div className="empty-state"><strong>Waiting for quantified AI impact</strong><p>Once the investigation returns an evidence-backed financial estimate, this chart will show the expected benefit of the recommendation.</p></div>}
      </article>
    </div>

    <div className="sim-bottom-row"><div className="sim-assumption"><strong>{applied ? "Scenario applied to this simulation" : "Preview only · no operational changes"}</strong><span>{applied ? "The comparison now reflects the selected scenario. No inventory, purchase order or campaign records have been changed." : "Review the projected business impact, then apply the scenario to activate this what-if comparison."}</span></div>
      <button className="secondary-button" onClick={() => onNavigate("AI Investigations")}>← Back to AI Investigation</button>
    </div>
  </section>;
}

function Metric({ label, value, note, tone }: { label: string; value: string; note: string; tone: "red" | "teal" | "blue" }) {
  return <article className="metric-card"><div className="metric-label">{label}</div><div className={`metric-value ${tone === "red" ? "negative" : tone === "teal" ? "positive" : ""}`} style={{ fontSize: 22 }}>{value}</div><div className="metric-note">{note}</div></article>;
}
