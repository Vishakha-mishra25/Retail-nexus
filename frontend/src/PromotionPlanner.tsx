import { useEffect, useMemo, useState } from "react";
import type { DashboardOverview } from "./App";
import { formatUSD } from "./currency";
import { readWorkspaceCache, writeWorkspaceCache } from "./workspaceDataCache";

type Props = {
  onNavigate: (page: string) => void;
  dashboardData: DashboardOverview | null;
  authToken: string;
};
type ProductOption = {
  sku: string; product_id: string; product_name: string; category: string;
  selling_price: number; unit_cost: number;
};
type StoreOption = { store_id: string; store_name: string; city: string; region: string };
type Evaluation = {
  decision: "SAFE" | "AT_RISK" | "NEEDS_VERIFICATION";
  sku: string; product_id: string; product_name: string; store_id: string; store_name: string;
  start_date: string; end_date: string; planned_quantity: number; discount_pct: number; budget: number;
  selling_price: number; unit_cost: number; discounted_price: number; projected_margin_pct: number;
  on_hand_stock: number | null; incoming_quantity: number; inventory_risk_level: string;
  inventory_as_of: string | null; open_purchase_orders: Array<{
    po_id: string; supplier: string; status: string; expected_delivery_date: string | null;
    actual_delivery_date: string | null; delivery_status: string; delivery_risk: string;
    delay_days: number; order_quantity: number;
  }>;
  risks: Array<{severity: string; type: string; message: string; po_id?: string; supplier?: string; expected_delivery_date?: string | null}>;
  warnings: Array<{severity: string; type: string; message: string}>;
  recommendation: {recommended_start_date: string | null; basis: string; note: string} | null;
  can_create: boolean; evaluated_at: string; evidence_note: string;
};
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";
const money = (n: number) => formatUSD(n, 2);
const fmt = (n: number | null) => n == null ? "Not available" : `${n.toLocaleString()} units`;

export default function PromotionPlanner({ onNavigate, dashboardData, authToken }: Props) {
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [sku, setSku] = useState("");
  const [storeId, setStoreId] = useState("");
  const [discount, setDiscount] = useState(10);
  const [budget, setBudget] = useState(0);
  const [quantity, setQuantity] = useState(100);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10));
  const [campaignName, setCampaignName] = useState("");
  const [campaignType, setCampaignType] = useState("Seasonal");
  const [channel, setChannel] = useState("Multi-Channel");
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function loadOptions() {
      const cached = readWorkspaceCache<{ products?: ProductOption[]; stores?: StoreOption[] }>("promotion-options-us-locations-v1");
      if (cached) {
        setProducts(cached.products ?? []);
        setStores(cached.stores ?? []);
        if (cached.products?.length) setSku((current: string) => current || cached.products![0].sku);
        if (cached.stores?.length) setStoreId((current: string) => current || cached.stores![0].store_id);
        setLoadingOptions(false);
        return;
      }
      setLoadingOptions(true); setError("");
      try {
        const response = await fetch(`${API_BASE}/api/v1/promotion-planner/options`, {
          signal: controller.signal, headers: { Authorization: `Bearer ${authToken}` },
        });
        const body = await response.json();
        if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Could not load promotion options.");
        setProducts(body.products ?? []); setStores(body.stores ?? []);
        writeWorkspaceCache("promotion-options-us-locations-v1", body);
        if (body.products?.length) setSku((current: string) => current || body.products[0].sku);
        if (body.stores?.length) setStoreId((current: string) => current || body.stores[0].store_id);
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load Databricks options.");
      } finally { if (!controller.signal.aborted) setLoadingOptions(false); }
    }
    loadOptions();
    return () => controller.abort();
  }, [authToken]);

  const product = products.find(p => p.sku === sku);
  const store = stores.find(s => s.store_id === storeId);
  const invalidate = () => { setEvaluation(null); setMessage(""); setError(""); };
  const requestBody = () => ({
    sku, store_id: storeId, start_date: startDate, end_date: endDate,
    planned_quantity: quantity, discount_pct: discount, budget,
    campaign_name: campaignName, campaign_type: campaignType, marketing_channel: channel,
  });

  async function evaluate() {
    setEvaluating(true); setError(""); setMessage(""); setEvaluation(null);
    try {
      const response = await fetch(`${API_BASE}/api/v1/promotion-planner/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(requestBody()),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Promotion evaluation failed.");
      setEvaluation(body);
    } catch (e) { setError(e instanceof Error ? e.message : "Promotion evaluation failed."); }
    finally { setEvaluating(false); }
  }

  async function createCampaign() {
    if (!evaluation?.can_create || evaluation.decision !== "SAFE") return;
    setCreating(true); setError(""); setMessage("");
    try {
      const response = await fetch(`${API_BASE}/api/v1/promotion-planner/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(requestBody()),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Campaign could not be saved.");
      setMessage(`Campaign ${body.campaign_id} was created successfully and saved to Databricks.`);
      setEvaluation(body.evaluation);
      window.dispatchEvent(new Event("retail-nexus-dashboard-refresh"));
    } catch (e) { setError(e instanceof Error ? e.message : "Campaign could not be saved."); }
    finally { setCreating(false); }
  }

  const marginAtCurrentDiscount = useMemo(() => {
    if (!product) return null;
    const discounted = product.selling_price * (1 - discount / 100);
    return discounted > 0 ? ((discounted - product.unit_cost) / discounted) * 100 : -100;
  }, [product, discount]);

  return <section className="promotion-planner-v2">
    <div className="page-heading planner-heading">
      <div><div className="title-line"><h1>Promotion Planner</h1><span className="illustrative-tag">{dashboardData?.data_environment ?? "DATABRICKS"}</span></div>
        <p>Evaluate a proposed campaign against SKU/store inventory, supplier orders and margin before creating it.</p></div>
      <div className="heading-actions">
        <button className="secondary-button" onClick={() => onNavigate("Promotion Risk Centre")}>View Risk Register</button>
        <button className="secondary-button" onClick={() => onNavigate("Campaign Calendar")}>Open Campaign Calendar</button>
      </div>
    </div>

    {error && <div className="planner-feedback error" role="alert">{error}</div>}
    {message && <div className="planner-feedback success" role="status">{message}</div>}

    <div className="planner-v2-grid">
      <section className="panel planner-form-panel">
        <div className="panel-heading"><h2>Campaign details</h2><span className="panel-caption">{loadingOptions ? "Loading Databricks…" : `${products.length} SKUs · ${stores.length} stores`}</span></div>
        <label className="planner-field full"><span>Product / SKU</span>
          <select value={sku} onChange={e => {setSku(e.target.value);invalidate();}}>
            {products.map(p => <option key={p.sku} value={p.sku}>{p.sku} — {p.product_name}</option>)}
          </select>
        </label>
        <label className="planner-field full"><span>Store</span>
          <select value={storeId} onChange={e => {setStoreId(e.target.value);invalidate();}}>
            {stores.map(s => <option key={s.store_id} value={s.store_id}>{s.store_id} — {s.store_name || s.city || s.region}</option>)}
          </select>
        </label>
        <label className="planner-field full"><span>Campaign name (optional)</span>
          <input value={campaignName} onChange={e => {setCampaignName(e.target.value);invalidate();}} placeholder="e.g. Winter Weekend Sale"/>
        </label>
        <div className="planner-field-grid">
          <label className="planner-field"><span>Campaign type</span><select value={campaignType} onChange={e => {setCampaignType(e.target.value);invalidate();}}><option>Seasonal</option><option>Clearance</option><option>New Product</option><option>Customer Loyalty</option><option>Flash Sale</option></select></label>
          <label className="planner-field"><span>Marketing channel</span><select value={channel} onChange={e => {setChannel(e.target.value);invalidate();}}><option>Multi-Channel</option><option>In-Store</option><option>Social Media</option><option>Email</option><option>Website</option></select></label>
        </div>
        <div className="planner-field-grid">
          <label className="planner-field"><span>Discount (%)</span><input type="number" min="0" max="80" value={discount} onChange={e => {setDiscount(Math.max(0,Math.min(80,Number(e.target.value))));invalidate();}}/></label>
          <label className="planner-field"><span>Budget</span><input type="number" min="0" value={budget} onChange={e => {setBudget(Math.max(0,Number(e.target.value)));invalidate();}}/></label>
        </div>
        <div className="planner-field-grid">
          <label className="planner-field"><span>Planned quantity (units)</span><input type="number" min="1" value={quantity} onChange={e => {setQuantity(Math.max(1,Number(e.target.value)));invalidate();}}/></label>
          <label className="planner-field"><span>Start date</span><input type="date" value={startDate} onChange={e => {setStartDate(e.target.value);if(endDate<e.target.value)setEndDate(e.target.value);invalidate();}}/></label>
        </div>
        <label className="planner-field full"><span>End date</span><input type="date" min={startDate} value={endDate} onChange={e => {setEndDate(e.target.value);invalidate();}}/></label>
        <button className="primary-button evaluate-button" disabled={loadingOptions || evaluating || !sku || !storeId || !startDate || !endDate || endDate < startDate} onClick={evaluate}>
          {evaluating ? "Evaluating against Databricks…" : "Evaluate Promotion"}
        </button>
        <p className="planner-footnote">Evaluation does not create or publish a campaign. Creation is available only after a SAFE result.</p>
        {product && <div className="planner-product-context"><b>{product.product_name}</b><span>{product.category} · Selling price {money(product.selling_price)} · Unit cost {money(product.unit_cost)}</span>{marginAtCurrentDiscount != null && <span>Estimated margin at selected discount: {marginAtCurrentDiscount.toFixed(1)}%</span>}</div>}
      </section>

      <div className="planner-evaluation-column">
        {!evaluation && <section className="panel planner-empty-result"><div className="empty-result-icon">✓</div><h2>Evaluate your campaign</h2><p>Choose a SKU, store, quantity, discount and campaign dates, then select <b>Evaluate Promotion</b>. Risk findings and PO evidence will appear here. Nothing is saved during evaluation.</p></section>}
        {evaluation && <>
          <section className={`panel evaluation-decision ${evaluation.decision === "SAFE" ? "safe" : evaluation.decision === "NEEDS_VERIFICATION" ? "verification" : "risk"}`}>
            <div><span className="evaluation-eyebrow">PROMOTION EVALUATION</span>
              <h2>{evaluation.decision === "SAFE" ? "Safe to create" : evaluation.decision === "NEEDS_VERIFICATION" ? "Needs verification — campaign not saved" : "At risk — campaign not saved"}</h2>
              <p>{evaluation.decision === "SAFE" ? "No blocking inventory, purchase-order or margin risks were identified in the available evidence." : evaluation.decision === "NEEDS_VERIFICATION" ? "Business risk has not been established, but the available data is insufficiently current or complete to certify this promotion as safe." : `${evaluation.risks.length} business risk finding(s) require attention before this campaign can be created.`}</p>
            </div>
            <span className="evaluation-state">{evaluation.decision === "SAFE" ? "SAFE" : evaluation.decision === "NEEDS_VERIFICATION" ? "VERIFY DATA" : "AT RISK"}</span>
          </section>

          <section className="planner-evidence-kpis">
            <article className="planner-kpi"><span>On-hand stock</span><strong>{fmt(evaluation.on_hand_stock)}</strong><small>Snapshot: {evaluation.inventory_as_of || "Not available"}</small></article>
            <article className="planner-kpi"><span>Planned campaign quantity</span><strong>{fmt(evaluation.planned_quantity)}</strong><small>{evaluation.store_id} · {evaluation.sku}</small></article>
            <article className="planner-kpi"><span>Price after discount</span><strong>{money(evaluation.discounted_price)}</strong><small>Regular price {money(evaluation.selling_price)}</small></article>
            <article className="planner-kpi"><span>Projected gross margin</span><strong className={evaluation.projected_margin_pct <= 0 ? "negative" : ""}>{evaluation.projected_margin_pct.toFixed(1)}%</strong><small>Unit cost {money(evaluation.unit_cost)}</small></article>
          </section>

          <section className="panel planner-evidence-panel">
            <div className="panel-heading"><div><h2>Inventory & supply evidence</h2><p>Exact SKU/store match. Incoming orders are not treated as received stock.</p></div><span className="panel-caption">{evaluation.open_purchase_orders.length} open PO(s)</span></div>
            <div className="planner-evidence-grid">
              <div><span>Available on hand</span><b>{fmt(evaluation.on_hand_stock)}</b></div>
              <div><span>Incoming quantity (reference only)</span><b>{fmt(evaluation.incoming_quantity)}</b></div>
              <div><span>Inventory risk level</span><b>{evaluation.inventory_risk_level}</b></div>
              <div><span>Evidence date</span><b>{evaluation.inventory_as_of || "Not available"}</b></div>
            </div>
            {evaluation.open_purchase_orders.length > 0 ? <div className="outcome-scroll"><table className="outcome-table"><thead><tr><th>PO</th><th>SUPPLIER</th><th>STATUS</th><th>EXPECTED</th><th>DELIVERY RISK</th><th>DELAY</th><th>ORDER QTY</th></tr></thead><tbody>{evaluation.open_purchase_orders.map(po => <tr key={po.po_id}><td>{po.po_id}</td><td>{po.supplier || "—"}</td><td>{po.status || "—"}</td><td>{po.expected_delivery_date || "—"}</td><td>{po.delivery_risk || po.delivery_status || "—"}</td><td>{po.delay_days} days</td><td>{po.order_quantity.toLocaleString()}</td></tr>)}</tbody></table></div> : <p className="planner-no-po">No open purchase orders matched this SKU and store.</p>}
          </section>

          <section className="panel planner-risk-panel">
            <div className="panel-heading"><div><h2>Risk assessment</h2><p>Findings are derived from Databricks source records.</p></div><span className={`risk-count-pill ${evaluation.risks.length ? "has-risk" : ""}`}>{evaluation.risks.length} findings</span></div>
            {evaluation.risks.length ? <div className="planner-risk-list">{evaluation.risks.map((risk,i) => <div className="planner-risk-item" key={`${risk.type}-${risk.po_id ?? i}`}><b className={risk.severity === "CRITICAL" ? "critical" : "high"}>{risk.severity}</b><div><strong>{risk.type.replaceAll("_"," ")}</strong><p>{risk.message}</p>{risk.po_id && <small>{risk.po_id}{risk.supplier ? ` · ${risk.supplier}` : ""}</small>}</div></div>)}</div> : <div className="planner-safe-note">No confirmed business risk findings for this SKU, store and campaign window.</div>}
            {(evaluation.warnings ?? []).length > 0 && <div className="planner-warning-list"><b>Data quality / verification notices</b>{evaluation.warnings.map((warning,i) => <div key={`${warning.type}-${i}`}><strong>{warning.type.replaceAll("_"," ")}</strong><p>{warning.message}</p></div>)}</div>}
            {evaluation.recommendation && <div className="planner-recommendation"><b>Recommended next step</b><p>{evaluation.recommendation.basis}</p><p>{evaluation.recommendation.note}</p>{evaluation.recommendation.recommended_start_date && <strong>Candidate start date: {evaluation.recommendation.recommended_start_date}</strong>}</div>}
            <p className="planner-evidence-note">{evaluation.evidence_note} Evaluated at {new Date(evaluation.evaluated_at).toLocaleString()}.</p>
          </section>

          <div className="planner-create-row">
            <button className="primary-button" disabled={!evaluation.can_create || creating || evaluating} onClick={createCampaign}>
              {creating ? "Rechecking and saving…" : "Create Campaign"}
            </button>
            {!evaluation.can_create && <span>{evaluation.decision === "NEEDS_VERIFICATION" ? "Refresh or complete the source data, then evaluate again. This is not being labelled as a business stockout risk." : "Resolve the business risks, then evaluate again."}</span>}
            {evaluation.can_create && <span>Before saving, the backend rechecks the latest Databricks evidence.</span>}
          </div>
        </>}
      </div>
    </div>
  </section>;
}
