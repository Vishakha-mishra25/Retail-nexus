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
  const investigationEvidence = recommendation?.investigation_evidence ?? {};
  const campaignScenario = investigationEvidence?.calculated_scenario ?? {};
  const campaignPoSummary = investigationEvidence?.purchase_order_summary ?? {};
  const campaignPoExamples: any[] = Array.isArray(campaignPoSummary?.outstanding_po_examples) ? campaignPoSummary.outstanding_po_examples : [];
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
    const inventoryRows = [...(ds.inventory_risk ?? []), ...(ds.sim_inventory ?? [])];
    const poRows = [...(ds.purchase_order_analytics ?? []), ...(ds.sim_purchase_orders ?? [])];
    const skuKeys = ["sku", "sku_id", "product_sku", "product_id", "item_sku"];
    // A row may carry both a sellable SKU and a different product-master ID.
    // Match any explicit SKU alias instead of trusting whichever alias appears first.
    const exactSku = (r: any) => skuKeys.some(key => {
      const value = get(r, [key]);
      return value !== undefined && String(value).trim().toLowerCase() === sku.trim().toLowerCase();
    });
    const productMatches = productRows.filter(exactSku);
    const product = productMatches.find(r => get(r, ["selling_price", "current_selling_price", "avg_selling_price", "unit_price", "price"]) !== undefined || get(r, ["unit_cost", "avg_unit_cost", "cost_price"]) !== undefined) ?? productMatches[0];
    const inventoryMatches = inventoryRows.filter(r => exactSku(r) && (!storeId || storeId === "—" || String(get(r, ["store_id", "store_code", "location_id"]) ?? "").trim().toLowerCase() === storeId.trim().toLowerCase()));
    const inventory = inventoryMatches.sort((a,b) => String(get(b,["snapshot_date","as_of_date","updated_at"]) ?? "").localeCompare(String(get(a,["snapshot_date","as_of_date","updated_at"]) ?? "")))[0];
    const poMatches = poRows.filter(r => exactSku(r) && (!storeId || storeId === "—" || String(get(r, ["store_id", "store_code", "location_id"]) ?? "").trim().toLowerCase() === storeId.trim().toLowerCase()) && (!selectedPoId || String(get(r, ["po_id", "purchase_order_id"]) ?? "").trim().toLowerCase() === selectedPoId.trim().toLowerCase()));
    // The selected risk record is a valid SKU/store evidence source too. Keep it as
    // a fallback when the inputs endpoint returns no matching rows (e.g. legacy IDs).
    const campaignRiskRows = ds.campaign_risk_analysis ?? [];
    const campaignRisk = campaignRiskRows.find((r:any) =>
      exactSku(r) &&
      (!storeId || String(get(r, ["store_id"]) ?? "").trim().toLowerCase() === storeId.trim().toLowerCase())
    );
    // Campaign/Gold records provide campaign context, but the latest exact
    // SKU/store inventory row is authoritative for on-hand stock and snapshot.
    // Do not let an older campaign snapshot or the carried raw risk record
    // overwrite the validated Bronze inventory quantity.
    const inventoryEvidence = {
      ...(campaignRisk ?? {}),
      ...(raw ?? {}),
      ...(inventory ?? {}),
    };
    // Daily simulation sales are exact SKU/store records; legacy aggregated sales remain excluded.
    const salesMatches: any[] = (ds.sim_sales_daily ?? []).filter(r => exactSku(r) && (!storeId || storeId === "—" || String(get(r, ["store_id"]) ?? "").trim().toLowerCase() === storeId.trim().toLowerCase()));
    const price = num(campaignScenario?.regular_price) ?? num(get(product, ["selling_price", "current_selling_price", "avg_selling_price", "unit_price", "price"]) ?? get(inventoryEvidence, ["selling_price", "unit_price", "price"]));
    const cost = num(campaignScenario?.unit_cost) ?? num(get(product, ["unit_cost", "avg_unit_cost", "cost_price"]) ?? get(inventoryEvidence, ["unit_cost", "cost_price"]));
    const stock = num(get(inventoryEvidence, ["stock_quantity", "on_hand_quantity", "available_stock"]));
    const availableAfterIncoming = num(get(inventoryEvidence, ["available_after_incoming"]));
    const explicitShortage = num(campaignScenario?.campaign_units_at_risk_estimate) ??
      num(get(inventoryEvidence, ["projected_shortage_units", "reorder_gap_units", "shortage_quantity", "stockout_units", "demand_gap_units"]));
    const reorderLevel = num(get(inventoryEvidence, ["reorder_level", "reorder_point", "minimum_stock"]));
    const promoDemand = num(get(inventoryEvidence, ["promotional_demand", "planned_quantity", "forecast_demand", "projected_demand"]));
    const baselineDemand = num(get(inventoryEvidence, ["baseline_demand", "baseline_demand_units"]));
    const calculatedCampaignShortage = stock !== undefined && baselineDemand !== undefined && promoDemand !== undefined
      ? Math.max(0, baselineDemand + promoDemand - stock)
      : undefined;
    const shortage = explicitShortage ?? calculatedCampaignShortage ?? (stock !== undefined && reorderLevel !== undefined ? Math.max(0, reorderLevel - stock) : undefined);
    const expectedDelivery = campaignPoSummary?.earliest_expected_delivery_date ??
      get(campaignPoExamples[0], ["expected_delivery_date", "expected_date", "delivery_date"]) ??
      get(inventoryEvidence, ["next_delivery_date", "next_expected_delivery"]) ??
      get(poMatches[0], ["expected_delivery_date", "expected_date", "delivery_date"]) ??
      get(raw, ["next_expected_delivery"]);
    const sourceRisk = get(inventoryEvidence, ["inventory_risk_level", "promotion_risk", "campaign_risk_level"]) ?? get(poMatches[0], ["po_risk_level", "delivery_risk"]);
    const sourceDate = get(inventoryEvidence, ["as_of_date", "snapshot_date"]);
    const exampleSuppliers = [...new Set(campaignPoExamples.map(row => get(row, ["supplier", "supplier_name", "supplier_id"])).filter(Boolean).map(String))];
    const supplier = exampleSuppliers.join(", ") || (Array.isArray(campaignPoSummary?.supplier_names) ? campaignPoSummary.supplier_names.join(", ") : "") ||
      get(poMatches[0], ["supplier_name", "supplier_id"]) || get(raw, ["supplier_name", "supplier_id"]);
    const examplePoIds = [...new Set(campaignPoExamples.map(row => get(row, ["po_id", "purchase_order_id"])).filter(Boolean).map(String))];
    const poId = examplePoIds.join(", ") || get(poMatches[0], ["po_id", "purchase_order_id"]) || get(raw, ["po_id", "purchase_order_id"]);
    const overdueQuantity = num(campaignPoSummary?.delayed_outstanding_units) ?? (
      poMatches.reduce((sum, row) => {
        const status = String(get(row, ["order_status", "po_status", "status", "delivery_status"]) ?? "").toUpperCase();
        const isDelayed = /DELAY|OVERDUE|LATE/.test(status);
        return sum + (isDelayed ? (num(get(row, ["outstanding_quantity", "open_quantity", "remaining_quantity"])) ?? 0) : 0);
      }, 0) || (num(get(raw, ["overdue_quantity"])) ?? 0)
    );
    const outstandingPoCount = num(campaignPoSummary?.outstanding_po_count) ?? poMatches.filter(row =>
      (num(get(row, ["outstanding_quantity", "open_quantity", "remaining_quantity"])) ?? 0) > 0
    ).length;
    const outstandingPoUnits = num(campaignPoSummary?.outstanding_units) ?? poMatches.reduce((sum, row) =>
      sum + (num(get(row, ["outstanding_quantity", "open_quantity", "remaining_quantity"])) ?? 0), 0);
    const poRowsReturned = num(campaignPoSummary?.rows_returned) ?? poMatches.length;
    const poStatus = outstandingPoCount > 0
      ? `${outstandingPoCount} outstanding PO${outstandingPoCount === 1 ? "" : "s"} · ${outstandingPoUnits.toLocaleString("en-IN")} units`
      : poRowsReturned > 0 ? "No outstanding PO" : "PO evidence unavailable";
    const dailyDemand = num(get(inventoryEvidence, ["avg_daily_units_28d", "avg_daily_demand", "daily_demand"]));
    const campaignDiscountPct = num(campaignScenario?.planned_discount_pct) ?? num(get(inventoryEvidence, ["planned_discount_pct", "discount_pct", "promotion_discount_pct"]));
    const discountedPrice = num(campaignScenario?.discounted_price) ?? (price !== undefined && campaignDiscountPct !== undefined
      ? price * (1 - Math.max(0, Math.min(100, campaignDiscountPct)) / 100)
      : price);
    const salesUnits = salesMatches.reduce((sum, row) => sum + (num(get(row, ["units_sold"])) ?? 0), 0);
    const salesRevenue = salesMatches.reduce((sum, row) => sum + (num(get(row, ["total_revenue"])) ?? 0), 0);
    const inferredPrice = salesUnits > 0 && salesRevenue > 0 ? salesRevenue / salesUnits : undefined;
    const recommendedDate = recommendation?.recommended_date ?? recommendation?.alternative_date ?? recommendation?.evidence?.recommended_date;
    const resolvedPrice = price ?? inferredPrice;
    const resolvedDiscountedPrice = num(campaignScenario?.discounted_price) ?? (price !== undefined ? discountedPrice : inferredPrice);
    return { product, productMatches, inventory: inventoryEvidence, inventoryMatches, poMatches, salesMatches, price: resolvedPrice, discountedPrice: resolvedDiscountedPrice, campaignDiscountPct, cost, stock, availableAfterIncoming, shortage, promoDemand, sourceRisk, sourceDate, expectedDelivery, supplier, poId, poStatus, outstandingPoCount, outstandingPoUnits, poRowsReturned, overdueQuantity, dailyDemand, salesUnits, salesRevenue, recommendedDate, campaignScenario };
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
    // Use the campaign-specific unfulfilled quantity first. Delayed PO units and
    // demand-window exposure explain the cause; they are not additional lost
    // campaign units and must not be added/maxed into the same revenue estimate.
    const unitsAtRisk = shortage !== undefined && shortage > 0 ? shortage
      : demandGap !== undefined && demandGap > 0 ? demandGap
      : poExposure !== undefined && poExposure > 0 ? poExposure
      : windowDemandGap !== undefined && windowDemandGap > 0 ? windowDemandGap
      : undefined;
    const recoverableUnits = unitsAtRisk !== undefined && selectedAction ? unitsAtRisk * recoveryRate / 100 : undefined;
    const revenuePrice = evidence.discountedPrice ?? evidence.price;
    const revenueAtRisk = unitsAtRisk !== undefined && revenuePrice !== undefined ? unitsAtRisk * revenuePrice : undefined;
    const revenueProtected = recoverableUnits !== undefined && revenuePrice !== undefined ? recoverableUnits * revenuePrice : undefined;
    const unitGrossProfit = revenuePrice !== undefined && evidence.cost !== undefined ? revenuePrice - evidence.cost : undefined;
    const grossProfitAtRisk = unitsAtRisk !== undefined && unitGrossProfit !== undefined ? unitsAtRisk * unitGrossProfit : undefined;
    const grossProfitProtected = recoverableUnits !== undefined && unitGrossProfit !== undefined ? recoverableUnits * unitGrossProfit : undefined;
    const remainingUnits = unitsAtRisk !== undefined && recoverableUnits !== undefined ? Math.max(0, unitsAtRisk - recoverableUnits) : undefined;
    const driver = shortage !== undefined && shortage > 0 ? "Campaign fulfilment shortfall after baseline demand" : demandGap !== undefined && demandGap > 0 ? "Connected promotional demand exceeds available stock" : poExposure !== undefined && poExposure > 0 ? "Delayed replenishment exposed to observed daily demand" : windowDemandGap !== undefined && windowDemandGap > 0 ? "Observed SKU/store demand exceeds on-hand stock within the selected exposure window" : "No quantified SKU/store risk driver is available";
    const canEstimate = unitsAtRisk !== undefined && unitsAtRisk > 0 && revenuePrice !== undefined && evidence.cost !== undefined && unitGrossProfit !== undefined && unitGrossProfit > 0;
    return { unitsAtRisk, recoverableUnits, remainingUnits, revenueAtRisk, revenueProtected, grossProfitAtRisk, grossProfitProtected, driver, canEstimate, demandGap, revenuePrice };
  }, [evidence, recoveryRate, selectedAction, exposureDays]);

  const action = String(selectedAction?.action ?? recommendation?.recommended_action ?? recommendation?.action ?? recommendation?.title ?? "No AI recommendation was passed from the investigation.");
  const riskTitle = String(riskContext?.title ?? recommendation?.title ?? "Selected retail risk");
  const hasFinancialImpact = impactModel.canEstimate;

  return <section className="sim-page">
    <div className="sim-heading">
      <div><div className="sim-title-line"><h1>AI Recommendation &amp; Business Impact</h1><span>Investigation-led what-if analysis</span></div>
        <p>See the business impact of resolving this specific risk using the recommendation produced by AI Investigations.</p><p className="sim-executive-context">{text(evidence.stock, "—")} verified units on hand · {text(impactModel.unitsAtRisk, "—")} campaign units exposed · {text(evidence.sourceDate, "Snapshot date unavailable")}</p></div>
      <button className="primary-button sim-apply" onClick={() => setApplied(true)} disabled={loading || !recommendation}>▶ &nbsp; Apply to Simulation</button>
    </div>
    {!recommendation && <div className="risk-empty" role="alert">No investigation recommendation was received. Open a risk in Promotion Risk Centre, complete AI Investigation, then select “Simulate AI Recommendation”.</div>}
    {error && <div className="risk-empty" role="alert">{error}</div>}

    <section className="panel" style={{ padding: 22 }}>
      <div className="panel-heading"><div><h2>Risk being resolved</h2><p>Original issue carried forward from Promotion Risk Centre and AI Investigation.</p></div><span className={`risk-pill ${String(riskContext?.severity ?? recommendation?.priority ?? "medium").toLowerCase()}`}>{riskContext?.severity ?? recommendation?.priority ?? "REVIEW"}</span></div>
      <h3 style={{ margin: "8px 0" }}>{riskTitle}</h3>
      <p style={{ color: "#64748b", margin: 0 }}>Risk ID: <b>{text(riskContext?.id ?? recommendation?.id)}</b> · SKU: <b>{text(sku)}</b> · Store: <b>{text(storeId)}</b></p>
      <p style={{ color: "#64748b", margin: "8px 0 0" }}>Supplier: <b>{text(evidence.supplier, "Supplier data unavailable")}</b> · PO: <b>{text(evidence.poId, evidence.outstandingPoCount > 0 ? "PO ID not supplied" : evidence.poRowsReturned > 0 ? "No outstanding PO" : "PO evidence unavailable")}</b> · <b>{text(evidence.poStatus, "PO status unavailable")}</b> · Expected delivery: <b>{text(evidence.expectedDelivery, evidence.outstandingPoCount > 0 ? "ETA not supplied" : "ETA unavailable")}</b></p>
      <div className="sim-decision-brief">
        <div className="sim-decision-brief-heading"><span>DECISION CARRIED FORWARD FROM AI INVESTIGATION</span><span className="sim-priority">{text(selectedAction?.priority ?? recommendation?.priority ?? riskContext?.severity, "HIGH")}</span></div>
        {remediationPlan.length > 1 && <label className="sim-action-select">Scenario intervention<select value={selectedActionIndex} onChange={e=>{setSelectedActionIndex(Number(e.target.value));setApplied(false);}}>{remediationPlan.map((item:any,index:number)=><option value={index} key={`${index}-${item.agent_name}`}>{index+1}. {item.action}</option>)}</select></label>}
        <p className="sim-decision-action">{action}</p>
        <p className="sim-decision-meta">{text(selectedAction?.agent_name ?? recommendation?.agent_name, "AI Investigation")} · {text(selectedAction?.priority ?? recommendation?.priority ?? riskContext?.severity, "HIGH")} priority</p>
        <p className="sim-decision-note">Detailed operational steps remain on the AI Investigation page. This page focuses on the financial and operational impact of the selected intervention.</p>
      </div>
    </section>

    <section className="metrics-grid" style={{ marginTop: 18 }}>
      <Metric label="CAMPAIGN REVENUE AT RISK" value={money(impactModel.revenueAtRisk)} note={`${impactModel.unitsAtRisk ?? "—"} unfulfilled units at campaign selling price`} tone="red" />
      <Metric label="REVENUE PROTECTED" value={money(impactModel.revenueProtected)} note={`${recoveryRate}% what-if recovery assumption`} tone="teal" />
      <Metric label="GROSS PROFIT PROTECTED" value={money(impactModel.grossProfitProtected)} note="After campaign discount; before intervention costs" tone="teal" />
      <Metric label="UNITS STILL EXPOSED" value={impactModel.remainingUnits === undefined ? "Not available" : impactModel.remainingUnits.toLocaleString("en-IN", { maximumFractionDigits: 1 })} note="Estimated after selected recovery assumption" tone="blue" />
    </section>

    <section className="panel" style={{ padding: 20, marginTop: 18 }}>
      <div className="panel-heading"><div><h2>Scenario assumptions</h2><p>Change the recovery assumption to see how the estimated business outcome moves. Selection does not apply the scenario.</p></div></div>
      <label style={{ display: "block", fontWeight: 600, marginBottom: 8 }}>Assumed recovery of at-risk units: {recoveryRate}%</label>
      <input aria-label="Assumed recovery percentage" type="range" min="10" max="100" step="5" value={recoveryRate} onChange={e => { setRecoveryRate(Number(e.target.value)); setApplied(false); }} style={{ width: "100%" }} />
      <label style={{ display: "block", fontWeight: 600, margin: "18px 0 8px" }}>Supplier-delay exposure window: {exposureDays} days</label>
      <input aria-label="Exposure window days" type="range" min="7" max="90" step="1" value={exposureDays} onChange={e => { setExposureDays(Number(e.target.value)); setApplied(false); }} style={{ width: "100%" }} />
      <p style={{ color: "#64748b", fontSize: 13, marginBottom: 0 }}>The recovery percentage and exposure window are explicit what-if assumptions. The simulator does not claim the AI action guarantees this recovery.</p>
    </section>

    <div className="sim-content-grid" style={{ marginTop: 18 }}>
      <article className="panel sim-table-panel">
        <div className="panel-heading sim-table-heading"><h2>Without intervention vs. AI recommendation</h2><span className="applied-tag">{applied ? "Simulation applied" : "Preview · not applied"}</span></div>
        <div className="sim-table-scroll"><table className="sim-table"><thead><tr><th>BUSINESS MEASURE</th><th>WITHOUT INTERVENTION</th><th>WITH AI RECOMMENDATION</th></tr></thead><tbody>
          <tr><td>Revenue at risk / residual exposure</td><td className="negative">{money(impactModel.revenueAtRisk)}</td><td>{money(impactModel.revenueAtRisk !== undefined && impactModel.revenueProtected !== undefined ? Math.max(0, impactModel.revenueAtRisk - impactModel.revenueProtected) : undefined)}</td></tr>
          <tr><td>Estimated revenue protected</td><td>—</td><td className="positive">{money(impactModel.revenueProtected)}</td></tr>
          <tr><td>Gross profit at risk / protected</td><td>{money(impactModel.grossProfitAtRisk)}</td><td className="positive">{money(impactModel.grossProfitProtected)}</td></tr>
          <tr><td>Verified on-hand inventory</td><td>{evidence.stock === undefined ? "Not available" : `${evidence.stock.toLocaleString("en-IN")} units`}</td><td>{evidence.stock === undefined ? "Not available" : `${evidence.stock.toLocaleString("en-IN")} units · no physical stock change assumed`}</td></tr>
          <tr><td>Campaign units unfulfilled</td><td>{evidence.shortage === undefined ? "Not available" : `${evidence.shortage.toLocaleString("en-IN")} units`}</td><td>{impactModel.remainingUnits === undefined ? "Not available" : `${impactModel.remainingUnits.toLocaleString("en-IN", { maximumFractionDigits: 1 })} units estimated still exposed`}</td></tr>
          <tr><td>Campaign / replenishment date</td><td>{text(get(raw, ["planned_start_date", "campaign_start_date", "expected_delivery_date"]))}</td><td>{text(evidence.recommendedDate, "No alternative date supplied")}</td></tr>
        </tbody></table></div>
        <div className="sim-selection-note"><strong>How to read this scenario</strong><p>{impactModel.canEstimate ? `${impactModel.unitsAtRisk?.toLocaleString("en-IN", { maximumFractionDigits: 1 })} campaign units are exposed. At the selected ${recoveryRate}% recovery assumption, ${impactModel.recoverableUnits?.toLocaleString("en-IN", { maximumFractionDigits: 1 })} units and ${money(impactModel.revenueProtected)} in sales value are modelled as protected; ${impactModel.remainingUnits?.toLocaleString("en-IN", { maximumFractionDigits: 1 })} units remain exposed.` : "A campaign-specific shortage, selling price and unit cost are required to calculate the financial impact."}</p><p>PO quantities are treated as inbound supply only after receipt confirmation. Figures are scenario estimates, not booked revenue or guaranteed savings.</p></div>
      </article>
      <article className="panel sim-chart-panel"><div className="panel-heading"><div><h2>Expected business benefit</h2><p>Estimated from connected risk drivers and the assumptions selected on this page.</p></div></div>
        {hasFinancialImpact ? <div style={{ display: "grid", gap: 18, padding: 24 }}>
          {[["Revenue at risk", impactModel.revenueAtRisk, "#bd3434"], ["Revenue protected", impactModel.revenueProtected, "#087a68"], ["Residual revenue exposure", impactModel.revenueAtRisk !== undefined && impactModel.revenueProtected !== undefined ? Math.max(0, impactModel.revenueAtRisk - impactModel.revenueProtected) : undefined, "#d28a2d"]].filter((x): x is [string, number, string] => x[1] !== undefined).map(([label, value, color]) => <div key={label}><div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 8 }}><b>{label}</b><b>{money(value)}</b></div><div style={{ height: 14, background: "#e8eef2", borderRadius: 20, overflow: "hidden" }}><div style={{ height: "100%", width: `${Math.max(0, Math.min(100, value / Math.max(impactModel.revenueAtRisk ?? value, value, 1) * 100))}%`, background: color, borderRadius: 20 }} /></div></div>)}
          <p style={{ margin: "2px 0 0", color: "#64748b", fontSize: 12 }}>Revenue exposure = campaign shortfall × selling price after planned discount.</p>
        </div> : <div className="empty-state"><strong>Waiting for quantified AI impact</strong><p>Once the investigation returns an evidence-backed financial estimate, this chart will show the expected benefit of the recommendation.</p></div>}
      </article>
    </div>


    <div className="sim-bottom-row"><div className="sim-assumption"><strong>{applied ? "What-if scenario active" : "Simulation preview only"}</strong><span>{applied ? "The AI recommendation is now marked as applied to this simulation. No Databricks source records or operational systems have been changed." : "Review the recommendation and evidence, then select Apply to Simulation to activate the what-if comparison."}</span></div>
      <button className="secondary-button" onClick={() => onNavigate("AI Investigations")}>← Back to AI Investigation</button>
    </div>
  </section>;
}

function Metric({ label, value, note, tone }: { label: string; value: string; note: string; tone: "red" | "teal" | "blue" }) {
  return <article className="metric-card"><div className="metric-label">{label}</div><div className={`metric-value ${tone === "red" ? "negative" : tone === "teal" ? "positive" : ""}`} style={{ fontSize: 22 }}>{value}</div><div className="metric-note">{note}</div></article>;
}
