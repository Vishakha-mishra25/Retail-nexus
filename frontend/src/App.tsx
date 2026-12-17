import { FormEvent, Suspense, lazy, useEffect, useMemo, useState } from "react";
import "./styles.css";
import { formatCompactUSD, formatUSD } from "./currency";
import { buildCampaignPortfolio, getCampaignStatusCounts } from "./campaignLifecycle";

import PromotionPlanner from "./PromotionPlanner";
import PromotionRiskCentre from "./PromotionRiskCentre";
import AIInvestigation from "./AIInvestigation";
import RecommendationSimulator from "./RecommendationSimulator";
import CampaignCalendar from "./CampaignCalendar";
import AgentWorkspace from "./AgentWorkspace";
const CopilotPanel = lazy(() => import("./CopilotPanel"));

type Risk = {
  id: string; sku: string; title: string; severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  exposure: number; detail: string; campaign: string;
};

const risks: Risk[] = [
  { id: "RSK-204", sku: "SKU-4092", title: "Stockout exposure on Alpine Down Parka", severity: "CRITICAL", exposure: 184500, detail: "PO-8821 delayed 6 days; 9 days of stock against 14 days of promotional demand.", campaign: "Winter Solstice Flash" },
  { id: "RSK-192", sku: "SKU-1904", title: "Excessive 35% discount on Thermal Fleece", severity: "CRITICAL", exposure: 142000, detail: "Discount depth may cannibalize full-price demand in Northeast stores.", campaign: "Holiday Outdoor Event" },
  { id: "RSK-211", sku: "SKU-7710", title: "Supplier delivery risk on Trailblazer Boot", severity: "HIGH", exposure: 112000, detail: "Port congestion is affecting the West Coast distribution centre.", campaign: "Holiday Outdoor Event" },
  { id: "RSK-215", sku: "SKU-5521", title: "Margin pressure on insulated bottle bundle", severity: "HIGH", exposure: 96200, detail: "Proposed markdown is above the category margin guardrail.", campaign: "Gifting Weekend" },
  { id: "RSK-198", sku: "SKU-3328", title: "Demand uncertainty for Knitwear Bundle", severity: "MEDIUM", exposure: 83300, detail: "Recent demand volatility increases forecast uncertainty.", campaign: "Winter Solstice Flash" },
  { id: "RSK-221", sku: "SKU-6612", title: "Promotion window overlaps low stock cover", severity: "MEDIUM", exposure: 41200, detail: "Current inventory cover is below the campaign duration.", campaign: "End-of-Season Clear" },
  { id: "RSK-223", sku: "SKU-8830", title: "Potential excess inventory after campaign", severity: "LOW", exposure: 24800, detail: "Expected sell-through leaves residual inventory.", campaign: "Gifting Weekend" },
  { id: "RSK-229", sku: "SKU-9012", title: "Low confidence in regional uplift", severity: "LOW", exposure: 16400, detail: "Limited comparable campaign history in this region.", campaign: "End-of-Season Clear" },
];

const navItems = [
  ["Executive Command Centre", "▦"], ["Promotion Planner", "☷"], ["Promotion Risk Centre", "△"],
  ["AI Investigations", "♧"], ["Recommendation Simulator", "⚗"], ["Campaign Calendar", "▦"],
  ["Agent Control Room", "♙"], ["AI Copilot", "✦"],
] as const;

const DEMO_AGGREGATE_NORMALIZER = 1000;
const money = (v: number) => formatCompactCurrency(v / DEMO_AGGREGATE_NORMALIZER);
const compactMoney = (v: number) => formatCompactCurrency(v);
const formatCompactCurrency = (value: number = 0) => formatCompactUSD(value);

const formatCompactNumber = (value: number = 0) =>
  new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);

function Icon({ children }: { children: React.ReactNode }) {
  return <span className="icon" aria-hidden="true">{children}</span>;
}

function KpiEvidenceTable({ title, rows, columns }: { title: string; rows: Record<string, any>[]; columns: string[] }) {
  const available = columns.filter(column => rows?.some(row => row?.[column] !== undefined && row?.[column] !== null));
  return <div className="kpi-detail-table"><h3>{title}</h3>{!rows?.length || !available.length ? <div className="empty-state">No supporting detail rows are available in the current dashboard response.</div> :
    <div className="kpi-detail-scroll"><table><thead><tr>{available.map(c=><th key={c}>{c.replaceAll("_"," ")}</th>)}</tr></thead><tbody>{rows.slice(0,100).map((row,i)=><tr key={row.campaign_id??row.po_line_id??row.po_id??row.product_id??i}>{available.map(c=><td key={c}>{row[c] === null || row[c] === undefined ? "—" : String(row[c])}</td>)}</tr>)}</tbody></table></div>}
  </div>;
}

function Metric({ label, value, note, icon, tone = "teal", tag, onDoubleClick }: {
  label: string; value: string; note: string; icon: string; tone?: string; tag?: string; onDoubleClick?: () => void;
}) {
  return <article className="metric-card metric-card-interactive" title="Double-click to see what this KPI means and its supporting records" onDoubleClick={onDoubleClick} onKeyDown={e => { if (e.key === "Enter") onDoubleClick?.(); }} tabIndex={0} role="button" aria-label={`${label}. Double-click for details.`}>
    <div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}>{icon}</span></div>
    <div className="metric-bottom"><strong>{value}</strong>{tag && <em>{tag}</em>}</div>
    <div className="metric-note">{note} · Double-click for details</div>
  </article>;
}

function RevenueChart({ rows }: { rows: Record<string, any>[] }) {
  const allRows = useMemo(() => {
    const grouped = new Map<string, { revenue: number; profit: number }>();
    for (const row of rows || []) {
      const date = String(row.sale_date ?? row.date ?? row.period_start ?? row.week_start ?? row.period ?? "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const current = grouped.get(date) ?? { revenue: 0, profit: 0 };
      current.revenue += Number(row.total_revenue ?? row.revenue ?? 0) || 0;
      current.profit += Number(row.gross_profit ?? 0) || 0;
      grouped.set(date, current);
    }
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({ date, ...values }));
  }, [rows]);

  const toInputDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
  const latestDate = allRows.length ? allRows[allRows.length - 1].date : toInputDate(new Date());
  const earliestDate = allRows.length ? allRows[0].date : latestDate;
  const [range, setRange] = useState("3m");
  const [granularity, setGranularity] = useState("day");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  const rangeStart = (() => {
    if (range === "all") return earliestDate;
    if (range === "custom") return customStart || earliestDate;
    const end = new Date(`${latestDate}T12:00:00`);
    const start = new Date(end);
    if (range === "30d") start.setDate(start.getDate() - 29);
    else if (range === "3m") start.setMonth(start.getMonth() - 3);
    else if (range === "6m") start.setMonth(start.getMonth() - 6);
    else if (range === "12m") start.setFullYear(start.getFullYear() - 1);
    return toInputDate(start);
  })();
  const rangeEnd = range === "custom" ? (customEnd || latestDate) : latestDate;
  const selectedRows = allRows.filter(row => row.date >= rangeStart && row.date <= rangeEnd);

  const data = (() => {
    const buckets = new Map<string, { revenue: number; profit: number }>();
    for (const row of selectedRows) {
      const date = new Date(`${row.date}T12:00:00`);
      let key = row.date;
      if (granularity === "month") key = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-01`;
      if (granularity === "week") {
        const monday = new Date(date);
        monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
        key = toInputDate(monday);
      }
      const bucket = buckets.get(key) ?? { revenue: 0, profit: 0 };
      bucket.revenue += row.revenue;
      bucket.profit += row.profit;
      buckets.set(key, bucket);
    }
    return [...buckets.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([date, values]) => ({date, ...values}));
  })();

  if (!allRows.length) return <div className="empty-state">Sales trend is not available in the connected sales data.</div>;
  if (!data.length) return <div className="empty-state">No sales records are available in this date range. Choose another period.</div>;

  const maxValue = Math.max(...data.flatMap(d => [d.revenue, d.profit]), 1);
  const left = 76, right = 690, top = 42, bottom = 220;
  const xFor = (index: number) => data.length === 1 ? (left + right) / 2 : left + index * ((right - left) / (data.length - 1));
  const yFor = (value: number) => bottom - (Math.max(0, value) / maxValue) * (bottom - top);
  const points = data.map((d, i) => ({ ...d, x: xFor(i), revenueY: yFor(d.revenue), profitY: yFor(d.profit) }));
  const profitPath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.profitY}`).join(" ");
  const barWidth = Math.min(24, Math.max(2, 560 / data.length));
  const labelEvery = Math.max(1, Math.ceil(data.length / 10));
  const displayDate = (value: string) => {
    const date = new Date(`${value}T12:00:00`);
    return granularity === "month" ? date.toLocaleDateString("en-US", {month:"short", year:"2-digit"}) :
      date.toLocaleDateString("en-US", {month:"short", day:"numeric"});
  };

  return <div className="trend-chart-content">
    <div className="trend-controls" aria-label="Revenue trend filters">
      <div className="trend-range-buttons">
        {[ ["30d","30 days"], ["3m","3 months"], ["6m","6 months"], ["12m","12 months"], ["all","All time"], ["custom","Custom"] ].map(([value,label]) =>
          <button key={value} type="button" className={range === value ? "selected" : ""} onClick={() => setRange(value)}>{label}</button>)}
      </div>
      <div className="trend-custom-controls">
        {range === "custom" && <>
          <label>From <input type="date" min={earliestDate} max={latestDate} value={customStart || earliestDate} onChange={e => setCustomStart(e.target.value)} /></label>
          <label>To <input type="date" min={customStart || earliestDate} max={latestDate} value={customEnd || latestDate} onChange={e => setCustomEnd(e.target.value)} /></label>
        </>}
        <label>View by <select value={granularity} onChange={e => setGranularity(e.target.value)}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select></label>
      </div>
    </div>
    <div className="trend-period-caption">Showing {displayDate(data[0].date)} – {displayDate(data[data.length-1].date)} · {data.length} {granularity === "day" ? "days" : granularity === "week" ? "weeks" : "months"} · available history: {displayDate(earliestDate)} – {displayDate(latestDate)}</div>
    <div className="chart-wrap">
      <div className="chart-legend"><span><i className="legend-revenue"/>Revenue</span><span><i className="legend-profit"/>Gross profit</span></div>
      <svg viewBox="0 0 720 270" role="img" aria-label={`Revenue and gross profit from ${rangeStart} to ${rangeEnd}, grouped by ${granularity}`}>
        {[0, 0.25, 0.5, 0.75, 1].map((fraction, i) => {
          const yy = bottom - fraction * (bottom - top);
          return <g key={i}><line x1="65" y1={yy} x2="690" y2={yy} className="grid-line"/><text x="54" y={yy + 4} textAnchor="end" className="axis-label">{formatCompactCurrency(maxValue * fraction)}</text></g>;
        })}
        {points.map((p, i) => <g key={p.date}>
          <title>{`${displayDate(p.date)}\\nRevenue: ${formatUSD(p.revenue)}\\nGross profit: ${formatUSD(p.profit)}`}</title>
          <rect x={p.x - barWidth/2} y={p.revenueY} width={barWidth} height={Math.max(1, bottom - p.revenueY)} rx="3" className="bar"/>
          {i % labelEvery === 0 && <text x={p.x} y="249" textAnchor="middle" className="axis-label">{displayDate(p.date)}</text>}
        </g>)}
        <path d={profitPath} className="profit-line"/>
        {points.map(p => <circle key={`profit-${p.date}`} cx={p.x} cy={p.profitY} r={data.length > 90 ? 2 : 4.5} className="profit-point"><title>{`${displayDate(p.date)} · Gross profit: ${formatUSD(p.profit)}`}</title></circle>)}
      </svg>
    </div>
  </div>;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";

type AuthUser = { id: string; email: string; full_name: string; role: string; is_active: boolean };

function LoginScreen({ onLogin }: { onLogin: (token: string, user: AuthUser) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_BASE}/api/v1/auth/login`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Unable to sign in. Check your credentials.");
      onLogin(payload.access_token, payload.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to connect to Retail Nexus.");
    } finally { setBusy(false); }
  }

  return <div className="auth-screen">
    <div className="auth-brand"><span className="auth-brand-mark">✣</span><div><strong>Retail Nexus AI</strong><small>Promotion Intelligence Platform</small></div></div>
    <main className="auth-card">
      <div className="auth-card-mark">✣</div>
      <span className="auth-eyebrow">WELCOME BACK</span>
      <h1>Sign in to your workspace</h1>
      <p className="auth-subtitle">Access your retail intelligence, risks and AI-powered decisions.</p>
      <form onSubmit={submit}>
        <label htmlFor="login-email">Work email</label>
        <input id="login-email" type="email" autoComplete="username" placeholder="name@company.com" value={email} onChange={e => setEmail(e.target.value)} required />
        <label htmlFor="login-password">Password</label>
        <div className="auth-password-wrap"><input id="login-password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)} required /><button type="button" onClick={() => setShowPassword(v => !v)}>{showPassword ? "Hide" : "Show"}</button></div>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"} <span>→</span></button>
      </form>
      <div className="auth-secure-note"><span>♢</span> Secure access · Authorized users only</div>
    </main>
    <footer className="auth-footer">RETAIL NEXUS AI <span>·</span> ENTERPRISE WORKSPACE</footer>
  </div>;
}

export type DashboardOverview = {
  data_environment: string;
  summary: Record<string, any>;
  sales_performance: Record<string, any>[];
  inventory_risks: Record<string, any>[];
  purchase_order_analytics: Record<string, any>[];
  product_performance: Record<string, any>[];
  promotion_performance: Record<string, any>[];
  marketing_campaign_plan: Record<string, any>[];
  store_performance: Record<string, any>[];
  record_counts: Record<string, number>;
  sim_inventory?: Record<string, any>[];
  sim_purchase_orders?: Record<string, any>[];
  marketing_campaign_plan_sim?: Record<string, any>[];
  campaign_risk_analysis?: Record<string, any>[];
  campaign_recommendations?: Record<string, any>[];
  inventory_snapshot_as_of?: string | null;
};

export default function App() {
  const [authToken, setAuthToken] = useState<string | null>(() => sessionStorage.getItem("rn_access_token"));
  const [authUser, setAuthUser] = useState<AuthUser | null>(() => {
    try { const raw = sessionStorage.getItem("rn_user"); return raw ? JSON.parse(raw) as AuthUser : null; } catch { return null; }
  });
  const [profileOpen, setProfileOpen] = useState(false);
  const [activeNav, setActiveNav] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get("page");
    return navItems.some(([label]) => label === requested) ? requested! : "Executive Command Centre";
  });
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("ALL");
  const [selectedRisk, setSelectedRisk] = useState<Risk | null>(null);
  const [investigationRisk, setInvestigationRisk] = useState<any>(() => {
    try {
      const saved = sessionStorage.getItem("rn_selected_investigation");
      const parsed = saved ? JSON.parse(saved) : null;
      const requestedId = new URLSearchParams(window.location.search).get("riskId");
      return parsed && (!requestedId || String(parsed.id) === requestedId) ? parsed : null;
    } catch { return null; }
  });
  const [simulatorRecommendation, setSimulatorRecommendation] = useState<any>(() => {
    try { return JSON.parse(sessionStorage.getItem("rn_simulator_recommendation") || "null"); } catch { return null; }
  });
  const [notice, setNotice] = useState("");
  const [activeKpi, setActiveKpi] = useState<string | null>(null);

  const [dashboardData, setDashboardData] = useState<DashboardOverview | null>(null);
const [dashboardLoading, setDashboardLoading] = useState(false);
const [dashboardError, setDashboardError] = useState("");
const [workspaceReady, setWorkspaceReady] = useState(false);

useEffect(() => {
  if (!authToken) return;

  const controller = new AbortController();

  const loadDashboard = async (forceRefresh = true) => {
    setWorkspaceReady(false);
    setDashboardLoading(true);
    setDashboardError("");

    try {
      const response = await fetch(
        `${API_BASE}/api/v1/dashboard/overview?refresh=${forceRefresh ? "true" : "false"}`,
        {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${authToken}` },
        }
      );

      if (!response.ok) {
        throw new Error(`Dashboard API failed: HTTP ${response.status}`);
      }

      const data: DashboardOverview = await response.json();

      setDashboardData(data);

      // Warm the smaller page-specific datasets immediately after login so
      // opening Agent Control Room or Promotion Planner does not start a cold load.
      const authHeaders = { Authorization: `Bearer ${authToken}` };
      const preload = async (key: string, url: string) => {
        try {
          const cached = sessionStorage.getItem(`rn_workspace_cache:${key}`);
          if (!forceRefresh && cached) {
            const parsed = JSON.parse(cached);
            if (parsed?.savedAt && Date.now() - parsed.savedAt < 2 * 60 * 60 * 1000) return;
          }
          const result = await fetch(`${API_BASE}${url}`, { headers: authHeaders });
          if (result.ok) {
            const payload = await result.json();
            sessionStorage.setItem(`rn_workspace_cache:${key}`, JSON.stringify({ savedAt: Date.now(), data: payload }));
          }
        } catch { /* Preloading is best-effort; the page can still retry if needed. */ }
      };
      await Promise.all([
        preload("agents", "/api/v1/agents/analyze?limit=100"),
        preload("recommendations", "/api/v1/recommendations"),
        preload("approvals", "/api/v1/approvals?limit=100"),
        preload("promotion-options-us-locations-v1", "/api/v1/promotion-planner/options"),
      ]);
      // Mount every workspace module only after the shared login-time data warm-up
      // has finished. Hidden modules stay mounted, so navigation does not refetch.
      setWorkspaceReady(true);
          } catch (error) {
      if (!controller.signal.aborted) {
        setDashboardError(
          error instanceof Error ? error.message : "Dashboard connection failed"
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setDashboardLoading(false);
        setWorkspaceReady(true);
      }
    }
  };

  loadDashboard();
  const refreshId = window.setInterval(() => { void loadDashboard(false); }, 2 * 60 * 60 * 1000);
  const handleDashboardRefresh = () => { void loadDashboard(true); };
  window.addEventListener("retail-nexus-dashboard-refresh", handleDashboardRefresh);

  return () => {
    window.clearInterval(refreshId);
    window.removeEventListener("retail-nexus-dashboard-refresh", handleDashboardRefresh);
    controller.abort();
  };
}, [authToken]);

  useEffect(() => {
    const expireSession = () => {
      sessionStorage.removeItem("rn_access_token");
      sessionStorage.removeItem("rn_user");
      setAuthToken(null); setAuthUser(null); setCopilotOpen(false);
    };
    window.addEventListener("retail-nexus-auth-expired", expireSession);
    const openCopilotFromContext = () => setCopilotOpen(true);
    window.addEventListener("retail-nexus-copilot-open", openCopilotFromContext);
    return () => {
      window.removeEventListener("retail-nexus-auth-expired", expireSession);
      window.removeEventListener("retail-nexus-copilot-open", openCopilotFromContext);
    };
  }, []);

  const handleLogin = (token: string, user: AuthUser) => {
    sessionStorage.setItem("rn_access_token", token);
    sessionStorage.setItem("rn_user", JSON.stringify(user));
    setAuthToken(token); setAuthUser(user);
  };

  const handleLogout = async () => {
    try {
      if (authToken) await fetch(`${API_BASE}/api/v1/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${authToken}` } });
    } catch { /* Clear the local session even if the API is unreachable. */ }
    sessionStorage.removeItem("rn_access_token");
    sessionStorage.removeItem("rn_user");
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("rn_workspace_cache:")) sessionStorage.removeItem(key);
    }
    setAuthToken(null); setAuthUser(null); setProfileOpen(false);
    setCopilotOpen(false); setActiveNav("Executive Command Centre");
    sessionStorage.removeItem("rn_simulator_recommendation");
    sessionStorage.removeItem("rn_selected_investigation");
    for (const key of Object.keys(sessionStorage)) if (key.startsWith("rn_ai_investigation_v3:")) sessionStorage.removeItem(key);
    setInvestigationRisk(null); setSimulatorRecommendation(null); setWorkspaceReady(false);
  };

  // Keep all hooks above conditional rendering. A hook-order change here
  // prevented React from switching screens immediately after login/logout.
  const simInventoryRows: any[] = dashboardData?.sim_inventory ?? [];
  const simPORows: any[] = dashboardData?.sim_purchase_orders ?? [];
  const campaignRiskRows: any[] = dashboardData?.campaign_risk_analysis ?? [];
  const campaignRecommendationRows: any[] = dashboardData?.campaign_recommendations ?? [];
  const campaignPlanRows: any[] = dashboardData?.marketing_campaign_plan_sim ?? [];
  const originalCampaignRows: any[] = dashboardData?.marketing_campaign_plan ?? [];
  // Shared portfolio and lifecycle logic: the same 84 unique campaign IDs and
  // the same demo as-of date are used by the Executive KPI and Campaign Calendar.
  const campaignPortfolioRows = buildCampaignPortfolio(originalCampaignRows, campaignPlanRows);
  const campaignStatusCounts = getCampaignStatusCounts(campaignPortfolioRows);

  const skuStoreKey = (sku: unknown, store: unknown) =>
    `${String(sku ?? "").trim().toLowerCase()}::${String(store ?? "").trim().toLowerCase()}`;

  // Build lookup indexes once. The previous implementation scanned 15,000
  // inventory rows for every campaign and 5,000 POs for every inventory row.
  const inventoryBySkuStore = new Map<string, any>();
  for (const row of simInventoryRows) {
    inventoryBySkuStore.set(skuStoreKey(row.product_id, row.store_id), row);
  }

  const delayedPOUnitsBySkuStore = new Map<string, number>();
  for (const po of simPORows) {
    if (String(po.order_status ?? "").toUpperCase() !== "DELAYED") continue;
    const key = skuStoreKey(po.product_id, po.store_id);
    delayedPOUnitsBySkuStore.set(
      key,
      (delayedPOUnitsBySkuStore.get(key) ?? 0) + Number(po.outstanding_quantity ?? 0)
    );
  }

  const campaignRisks: Risk[] = campaignRiskRows.map((r:any) => {
    const sku=String(r.product_id??"—"), store=String(r.store_id??"—");
    const inv=inventoryBySkuStore.get(skuStoreKey(sku, store)) ?? {};
    const rawSeverity=String(r.campaign_risk_level??"LOW").toUpperCase();
    const sev:Risk["severity"]=(["CRITICAL","HIGH","MEDIUM","LOW"].includes(rawSeverity)?rawSeverity:"LOW") as Risk["severity"];
    const factor=sev==="CRITICAL"?0.75:sev==="HIGH"?0.50:sev==="MEDIUM"?0.25:0.10;
    const planned=Number(r.planned_quantity??0), price=Number(inv.selling_price??r.selling_price??0);
    return {id:String(r.campaign_id??`CMP-${sku}-${store}`),sku,title:String(r.campaign_name??`${sku} campaign risk`),severity:sev,exposure:Math.round(planned*factor*price),detail:`Planned ${planned} units · stock ${Number(r.stock_quantity??0)} · projected stock ${Number(r.projected_stock_with_campaign??0)} · overdue PO ${Number(r.overdue_quantity??0)} units`,campaign:store};
  });
  const inventoryRisks: Risk[] = simInventoryRows.map((r:any) => {
    const sku=String(r.product_id??"—"), store=String(r.store_id??"—");
    const overdue=delayedPOUnitsBySkuStore.get(skuStoreKey(sku, store)) ?? 0;
    const stock=Number(r.stock_quantity??0), reorder=Number(r.reorder_level??0), coverage=Number(r.coverage_days??0), daily=Number(r.avg_daily_units_28d??0), price=Number(r.selling_price??0);
    const sev:Risk["severity"]=coverage<=3||(overdue>0&&stock<=reorder)?"CRITICAL":coverage<=7?"HIGH":coverage<=14||overdue>0?"MEDIUM":"LOW";
    const units=Math.max(Math.max(0,reorder-stock),Math.min(overdue,daily*30));
    return {id:`SIM-${sku}-${store}`,sku,title:`${r.product_name??sku} · store inventory risk`,severity:sev,exposure:Math.round(units*price),detail:`Stock ${stock} · overdue PO ${overdue} units · coverage ${coverage.toFixed(1)} days`,campaign:store};
  });
  const liveRisks: Risk[] = [...campaignRisks,...inventoryRisks]
    .sort((a,b)=>["CRITICAL","HIGH","MEDIUM","LOW"].indexOf(a.severity)-["CRITICAL","HIGH","MEDIUM","LOW"].indexOf(b.severity));
  const filteredRisks = liveRisks.filter(r => (severity==="ALL" || r.severity===severity) && `${r.id} ${r.sku} ${r.title} ${r.campaign}`.toLowerCase().includes(query.toLowerCase()));
  const filteredCampaignRisks = campaignRisks.filter(r =>
    (severity === "ALL" || r.severity === severity) &&
    `${r.id} ${r.sku} ${r.title} ${r.campaign}`.toLowerCase().includes(query.toLowerCase())
  );
  const severityCounts = ["CRITICAL","HIGH","MEDIUM","LOW"].map(level=>({
    level,
    count:campaignRisks.filter(r=>r.severity===level).length,
    exposure:campaignRisks.filter(r=>r.severity===level).reduce((sum,r)=>sum+r.exposure,0)
  }));
  const campaignsRequiringAttention = campaignRisks.filter(r => r.severity === "CRITICAL" || r.severity === "HIGH" || r.severity === "MEDIUM").length;
  const delayedPOLines = simPORows.filter((po:any) =>
    String(po.order_status ?? "").toUpperCase() === "DELAYED" && Number(po.outstanding_quantity ?? 0) > 0
  ).length;
  const priorityCampaignRisks = [...campaignRisks]
    .filter(r => r.severity !== "LOW")
    .sort((a,b) => b.exposure - a.exposure)
    .slice(0,4);

  if (!authToken || !authUser) return <LoginScreen onLogin={handleLogin} />;

  const selectInvestigationRisk = (risk: any) => {
    setInvestigationRisk(risk);
    try { sessionStorage.setItem("rn_selected_investigation", JSON.stringify(risk)); } catch { /* best-effort session persistence */ }
  };

  const go = (label: string) => {
    setNotice("");
    if (label === "AI Copilot") {
      setCopilotOpen(true);
      return;
    }
    setActiveNav(label);
    const url = new URL(window.location.href);
    url.searchParams.set("page", label);
    let activeRisk = investigationRisk;
    if (!activeRisk) {
      try { activeRisk = JSON.parse(sessionStorage.getItem("rn_selected_investigation") || "null"); } catch { activeRisk = null; }
    }
    if (activeRisk && (label === "AI Investigations" || label === "Recommendation Simulator")) {
      url.searchParams.set("riskId", String(activeRisk.id ?? ""));
      url.searchParams.set("sku", String(activeRisk.sku ?? ""));
    } else {
      // Keep the selected investigation context while navigating between modules.
      // It is cleared only when the user selects a different risk or signs out.
      url.searchParams.delete("riskId");
      url.searchParams.delete("sku");
    }
    window.history.replaceState({}, "", url.toString());
  };

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark"><span>✣</span></div>
        <div><strong>Retail Nexus AI</strong><small>Promotion Intelligence</small></div>
      </div>
      <nav className="side-nav" aria-label="Main navigation">
        {navItems.map(([label, icon]) => <button key={label} onClick={() => go(label)} className={`nav-item ${activeNav === label ? "active" : ""}`}>
          <Icon>{icon}</Icon><span>{label}</span>{label === "Promotion Risk Centre" && <b className="nav-count">{liveRisks.filter(r => r.severity === "HIGH" || r.severity === "CRITICAL").length}</b>}
        </button>)}
      </nav>
      <div className="sidebar-foot">
        <div className="agent-status"><strong>Retail Data Workspace</strong><span><i/> {dashboardLoading ? "Connecting…" : dashboardError ? "Connection error" : "Data connected"}</span></div>
      </div>
    </aside>

    <div className="main-area">
      <header className="topbar">
        <div className="search-box"><span>⌕</span><input aria-label="Search SKUs, campaigns, or risk IDs" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search SKUs, campaigns, or risk IDs..."/>{query && <button onClick={() => setQuery("")}>×</button>}</div>
        <div className="top-actions">
          <div className="profile-menu-wrap">
            <button className="profile profile-trigger" type="button" aria-expanded={profileOpen} onClick={() => setProfileOpen(v => !v)}>
              <span>{(authUser.full_name || authUser.email).split(/\s+/).map(part => part[0]).slice(0,2).join("").toUpperCase()}</span>
              <div><strong>{authUser.full_name}</strong><small>{authUser.role}</small></div><b className="profile-chevron">⌄</b>
            </button>
            {profileOpen && <div className="profile-dropdown">
              <div className="profile-dropdown-user"><strong>{authUser.full_name}</strong><small>{authUser.email}</small></div>
              <button type="button" onClick={handleLogout}><span>↪</span> Sign out</button>
            </div>}
          </div>
        </div>
      </header>

      <main className="content">
        {!workspaceReady ? <section className="panel empty-state">Loading Retail Nexus workspace and connected data…</section> : <>
        <Suspense fallback={<section className="panel empty-state">Loading workspace module…</section>}>
        <div className="workspace-page" style={{ display: activeNav === "Promotion Planner" ? "block" : "none" }}>
          <PromotionPlanner onNavigate={go} dashboardData={dashboardData} authToken={authToken}/>
        </div>
        <div className="workspace-page" style={{ display: activeNav === "Promotion Risk Centre" ? "block" : "none" }}>
          <PromotionRiskCentre query={query} onNavigate={go} dashboardData={dashboardData} onSelectRisk={selectInvestigationRisk}/>
        </div>
        <div className="workspace-page" style={{ display: activeNav === "AI Investigations" ? "block" : "none" }}>
          <AIInvestigation onNavigate={go} onSimulate={(payload) => { setSimulatorRecommendation(payload); try { sessionStorage.setItem("rn_simulator_recommendation", JSON.stringify(payload)); } catch { /* best effort */ } go("Recommendation Simulator"); }} risk={investigationRisk} authToken={authToken}/>
        </div>
        <div className="workspace-page" style={{ display: activeNav === "Recommendation Simulator" ? "block" : "none" }}>
          <RecommendationSimulator onNavigate={go} dashboardData={dashboardData} selectedSku={investigationRisk?.sku} riskContext={investigationRisk} recommendation={simulatorRecommendation} authToken={authToken}/>
        </div>
        <div className="workspace-page" style={{ display: activeNav === "Campaign Calendar" ? "block" : "none" }}>
          <CampaignCalendar onNavigate={go} dashboardData={dashboardData}/>
        </div>
        <div className="workspace-page" style={{ display: activeNav === "Agent Control Room" ? "block" : "none" }}>
          <AgentWorkspace authToken={authToken}/>
        </div>
        <div className="workspace-page" style={{ display: activeNav === "Executive Command Centre" ? "block" : "none" }}>
          <>
          <div className="page-heading">
            <div><div className="title-line"><h1>Executive Command Centre</h1><span className="illustrative-tag">RETAIL BUSINESS OVERVIEW</span></div>
              <p>One view of campaign performance, sales, inventory health and supplier operations.</p></div>
            <div className="heading-actions"><button className="secondary-button" onClick={() => {setSeverity("ALL");setNotice("Showing all 8 active risks in the register.");}}>Review Live Risks</button><button className="primary-button" onClick={() => go("Promotion Planner")}>＋ Plan New Promotion</button></div>
          </div>

          {notice && <div className="notice"><span>ⓘ</span>{notice}<button onClick={() => setNotice("")}>×</button></div>}

          <section className="metrics-grid">
  <Metric label="TOTAL REVENUE" value={dashboardLoading ? "Loading..." : formatCompactCurrency(Number(dashboardData?.summary?.total_revenue ?? 0) / DEMO_AGGREGATE_NORMALIZER)} note="Sales value in selected data" icon="▣" tone="teal" onDoubleClick={() => setActiveKpi("revenue")} />
  <Metric label="GROSS PROFIT" value={formatCompactCurrency(Number(dashboardData?.summary?.gross_profit ?? 0) / DEMO_AGGREGATE_NORMALIZER)} note={`${Number(dashboardData?.summary?.gross_margin_percent ?? 0).toFixed(2)}% gross margin`} icon="↗" tone="teal" onDoubleClick={() => setActiveKpi("profit")} />
  <Metric label="TOTAL UNITS SOLD" value={formatCompactNumber(Number(dashboardData?.summary?.total_units_sold ?? 0) / DEMO_AGGREGATE_NORMALIZER)} note="Units recorded as sold" icon="▤" tone="blue" onDoubleClick={() => setActiveKpi("units")} />
  <Metric label="SALES RECORDS" value={formatCompactNumber(dashboardData?.summary?.sales_records)} note="Rows in sales performance data" icon="▥" tone="blue" onDoubleClick={() => setActiveKpi("sales-records")} />
  <Metric label="PURCHASE ORDERS" value={formatCompactNumber(dashboardData?.summary?.total_purchase_orders)} note="Purchase orders in connected data" icon="▧" tone="blue" onDoubleClick={() => setActiveKpi("purchase-orders")} />
  <Metric label="HIGH-RISK PURCHASE ORDERS" value={formatCompactNumber(dashboardData?.summary?.high_risk_purchase_orders)} note="Orders requiring procurement review" icon="!" tone="red" onDoubleClick={() => setActiveKpi("high-risk-po")} />
  <Metric label="CAMPAIGNS IN PORTFOLIO" value={formatCompactNumber(campaignPortfolioRows.length)} note="Unique campaign plans by campaign ID" icon="⚑" tone="teal" onDoubleClick={() => setActiveKpi("promotions")} />
  <Metric label="TOTAL PRODUCTS" value={formatCompactNumber(dashboardData?.summary?.total_products)} note="Products in connected catalogue" icon="▣" tone="blue" onDoubleClick={() => setActiveKpi("products")} />
</section>

          <section className="analytics-grid">
            <article className="panel trend-panel">
              <div className="panel-heading"><div><h2>Revenue & Gross Profit Trend</h2><p>Choose a time period and view daily, weekly or monthly performance</p></div></div>
              <RevenueChart rows={dashboardData?.sales_performance ?? []}/>
            </article>
            <div className="right-stack">
              <article className="panel severity-panel">
                <div className="panel-heading"><div><h2>Campaign Risk Distribution</h2><p>Unique campaign risk assessments by severity</p></div><button className="text-link" onClick={() => go("Promotion Risk Centre")}>Open Register</button></div>
                <div className="severity-grid">
                  {severityCounts.map(({level,count,exposure})=><button key={level} className={`severity-box ${level.toLowerCase()}`} onClick={()=>{setSeverity(level);setSelectedRisk(null);go("Promotion Risk Centre");}}><small>{level}</small><strong>{count}</strong><span>{formatCompactCurrency(exposure)}</span></button>)}
                </div>
              </article>
              <article className="panel roi-panel">
                <div className="panel-heading"><div><h2>Priority Campaign Risks</h2><p>Highest estimated revenue exposure</p></div><span className="panel-caption">Top 4</span></div>
                {priorityCampaignRisks.map(r => <div className="roi-row" key={r.id}><div><span>{r.title}</span><strong className={r.severity==="HIGH"||r.severity==="CRITICAL"?"risk":"good"}>{r.severity} · Est. {compactMoney(r.exposure)}</strong></div><div className="roi-track"><i className={r.severity==="HIGH"||r.severity==="CRITICAL"?"risk":"good"} style={{width:`${Math.max(12,100-["CRITICAL","HIGH","MEDIUM","LOW"].indexOf(r.severity)*22)}%`}}/></div></div>)}
                {!priorityCampaignRisks.length && <div className="empty-state">No elevated campaign risks are currently available.</div>}
                <small className="panel-caption">Exposure is an estimate based on planned units, selling price and risk severity; it is not realised ROI.</small>
              </article>
            </div>
          </section>

          <section className="lower-grid">
            <article className="panel risk-panel">
              <div className="panel-heading"><div><h2>Highest-Priority Campaign Risks</h2><p>{filteredCampaignRisks.length} campaign assessments · select a risk to investigate</p></div><button className="text-link" onClick={() => go("Promotion Risk Centre")}>View risk register</button></div>
              <div className="risk-list">
                {[...filteredCampaignRisks].sort((a,b)=>b.exposure-a.exposure).slice(0,4).map(r => <button className="risk-row" key={r.id} onClick={() => setSelectedRisk(r)}>
                  <div className="risk-row-top"><span className={`risk-pill ${r.severity.toLowerCase()}`}>{r.severity}</span><span className="sku">{r.sku}</span><strong>{compactMoney(r.exposure)}</strong></div>
                  <b>{r.title}</b><small>{r.detail}</small>
                </button>)}
                {filteredCampaignRisks.length === 0 && <div className="empty-state">No matching campaign risks. Try another search or severity.</div>}
              </div>
              {selectedRisk && <div className="risk-detail"><button className="close-detail" onClick={() => setSelectedRisk(null)}>×</button><span className={`risk-pill ${selectedRisk.severity.toLowerCase()}`}>{selectedRisk.severity} · {selectedRisk.id}</span><h3>{selectedRisk.title}</h3><p>{selectedRisk.detail}</p><div><span>Campaign</span><strong>{selectedRisk.campaign}</strong><span>Exposure</span><strong>{compactMoney(selectedRisk.exposure)}</strong></div><button className="primary-button" onClick={() => go("AI Investigations")}>Investigate risk →</button></div>}
            </article>

            <article className="panel recommendations-panel">
              <div className="panel-heading"><h2>AI Recommendations</h2><button className="text-link" onClick={() => go("Recommendation Simulator")}>Simulate</button></div>
              {campaignRecommendationRows.slice(0,3).map((r:any,i:number)=><button className="recommendation" key={r.campaign_id??i} onClick={()=>go("Campaign Calendar")}><div><b>{r.campaign_name??r.campaign_id} · {r.product_id}</b><strong>{r.recommended_action??"REVIEW"}</strong></div><p>{r.recommendation_reason??`Risk ${r.campaign_risk_level??"—"} · Store ${r.store_id??"—"}. Review the campaign recommendation.`}</p></button>)}

            </article>

            <article className="panel calendar-panel">
              <div className="panel-heading"><h2>Calendar</h2><button className="text-link" onClick={() => go("Campaign Calendar")}>Full View</button></div>
              {campaignPlanRows.slice(0,4).map((p:any,i:number)=><button className="calendar-event medium" key={p.campaign_id??i} onClick={()=>go("Campaign Calendar")}><span><b>{p.planned_start_date??"Date unavailable"} – {p.planned_end_date??"—"}</b><small>{p.campaign_name??p.campaign_id??"Campaign"} · {campaignRiskRows.find((r:any)=>String(r.campaign_id)===String(p.campaign_id))?.campaign_risk_level??"PENDING ASSESSMENT"}</small></span><i/></button>)}
            </article>
          </section>
          <footer className="footer"><span>RETAIL NEXUS AI</span><span>{dashboardError || "Connected retail analytics · Recommendations are decision support and are not applied automatically."}</span></footer>
          </>
        </div>
        </Suspense>
        </>}
      </main>
    </div>
    {activeKpi && <div className="kpi-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setActiveKpi(null); }}>
      <section className="kpi-modal" role="dialog" aria-modal="true" aria-labelledby="kpi-modal-title">
        <header className="kpi-modal-header">
          <div><span className="kpi-modal-eyebrow">RETAIL MANAGER VIEW · KPI EXPLAINED</span>
            <h2 id="kpi-modal-title">{{"revenue":"Total Revenue","profit":"Gross Profit","units":"Total Units Sold","sales-records":"Sales Records","purchase-orders":"Purchase Orders","high-risk-po":"High-Risk Purchase Orders","promotions":"Campaigns in Portfolio","products":"Total Products"}[activeKpi] ?? "KPI Details"}</h2>
            <p>Double-clicked KPI · definition, calculation, business meaning and supporting records.</p>
          </div>
          <button className="kpi-modal-close" onClick={() => setActiveKpi(null)} aria-label="Close details">×</button>
        </header>

        {activeKpi === "revenue" && <>
          <div className="kpi-explainer"><b>What it means</b><p>Total sales value recorded in the connected sales data for the current dashboard dataset. It is historical recorded revenue, not forecast revenue or revenue saved by Retail Nexus.</p><b>How it is calculated</b><p>Sum of sales transaction revenue (units sold × realised selling price), using the backend summary and its documented demo normalisation.</p><b>Why a retail manager checks it</b><p>To understand the sales base, compare periods and identify which products, stores and campaigns contribute most to sales.</p><b>Promotion decision</b><p>Before approving a promotion, compare expected campaign sales with the historical baseline. Do not treat all historical revenue as campaign revenue.</p></div>
          <KpiEvidenceTable title="Sales evidence" rows={dashboardData?.sales_performance ?? []} columns={["sale_date","period","product_id","store_id","units_sold","total_revenue","revenue"]} />
        </>}
        {activeKpi === "profit" && <>
          <div className="kpi-explainer"><b>What it means</b><p>Revenue remaining after product cost, before any additional expenses not represented in the connected dataset. Gross margin is gross profit divided by revenue.</p><b>How it is calculated</b><p>Gross profit = sales revenue − cost of goods sold. Gross margin % = gross profit ÷ sales revenue × 100.</p><b>Why it matters</b><p>A promotion can increase sales while reducing profit if the discount is too deep. Managers should protect margin, not chase revenue alone.</p><b>Promotion approval check</b><ul><li>Confirm unit cost and current selling price.</li><li>Calculate the discounted selling price.</li><li>Check expected gross profit per unit and total campaign gross profit.</li><li>Reject or revise discounts that breach the retailer's margin floor.</li></ul></div>
          <KpiEvidenceTable title="Product performance evidence" rows={dashboardData?.product_performance ?? []} columns={["product_id","product_name","units_sold","total_revenue","gross_profit","gross_margin_percent"]} />
        </>}
        {activeKpi === "units" && <>
          <div className="kpi-explainer"><b>What it means</b><p>Total quantity of units recorded as sold. This is a volume measure, not a count of unique customers or transactions.</p><b>Why it matters</b><p>Sales velocity helps estimate how much stock a store may need during a promotion. High unit sales can create stockout risk when inventory and replenishment are insufficient.</p><b>Promotion readiness</b><ul><li>Review recent daily/weekly unit sales for the exact SKU and store.</li><li>Compare planned campaign quantity with available stock.</li><li>Include expected demand uplift only when supported by historical campaign evidence.</li></ul></div>
          <KpiEvidenceTable title="Sales volume evidence" rows={dashboardData?.sales_performance ?? []} columns={["sale_date","product_id","store_id","units_sold","total_revenue"]} />
        </>}
        {activeKpi === "sales-records" && <>
          <div className="kpi-explainer"><b>What it means</b><p>Number of sales-performance records included in the summary. One row may represent an aggregated product/store/date record; it should not automatically be described as one customer transaction.</p><b>Why it matters</b><p>It indicates the breadth of sales history available for analysis. More records do not automatically mean more sales or better performance.</p><b>Manager action</b><p>Check date coverage, missing days, product/store coverage and whether the selected reporting period matches the promotion period.</p></div>
          <KpiEvidenceTable title="Recent sales records" rows={(dashboardData?.sales_performance ?? []).slice(0,100)} columns={["sale_date","period","product_id","store_id","units_sold","total_revenue","gross_profit"]} />
        </>}
        {activeKpi === "purchase-orders" && <>
          <div className="kpi-explainer"><b>What it means</b><p>Count of purchase orders represented in the connected purchase-order data. A purchase order can contain multiple product/store lines.</p><b>Why it matters to promotions</b><p>Supplier replenishment is part of campaign readiness. Do not count outstanding PO quantities as on-hand stock until the goods are received.</p><b>What a manager should verify</b><ul><li>Expected delivery date is before campaign launch.</li><li>Outstanding quantity covers the replenishment requirement.</li><li>Supplier and store allocation are correct.</li><li>Late or partially received orders have an agreed recovery action.</li></ul></div>
          <KpiEvidenceTable title="Purchase-order evidence" rows={simPORows.length ? simPORows : (dashboardData?.purchase_order_analytics ?? [])} columns={["po_id","po_line_id","supplier_name","supplier_id","product_id","store_id","expected_delivery_date","order_quantity","received_quantity","outstanding_quantity","order_status","delay_days"]} />
        </>}
        {activeKpi === "high-risk-po" && <>
          <div className="kpi-explainer"><b>What it means</b><p>Purchase orders or PO lines classified as high risk by the connected procurement risk data. Confirm whether the backend counts distinct PO IDs or individual lines before comparing this number with total purchase orders.</p><b>Why it matters</b><p>Late or short supply can leave stores without enough inventory during a promotion and create avoidable lost-sales exposure.</p><b>Manager action</b><ul><li>Prioritise suppliers with overdue outstanding quantities.</li><li>Confirm revised delivery dates.</li><li>Check affected campaigns and stores.</li><li>Move stock, reduce planned quantity or postpone a risky campaign where needed.</li></ul></div>
          <KpiEvidenceTable title="Purchase-order risk evidence" rows={(dashboardData?.purchase_order_analytics ?? []).filter((r:any)=>/HIGH|CRITICAL|DELAY/i.test(String(r.risk_level??r.risk_status??r.order_status??"")))} columns={["po_id","supplier_name","product_id","store_id","expected_delivery_date","outstanding_quantity","delay_days","risk_level","risk_status"]} />
        </>}
        {activeKpi === "promotions" && <>
          <div className="kpi-explainer"><b>What it means</b><p>Number of unique campaign plans after de-duplicating by campaign ID across the original and simulation-aligned campaign plan tables. A campaign is not the same as a promotion event or an individual store/product placement; use the campaign ID to avoid double-counting.</p><b>Why a retail manager needs it</b><p>This is the workload that needs commercial and operational approval. Each campaign must be checked for product/store availability, demand, replenishment, supplier timing and margin before launch.</p><b>Promotion approval checklist</b><ul><li>Product, store, dates, campaign quantity and discount are confirmed.</li><li>Available stock plus confirmed replenishment can cover demand.</li><li>Demand forecast is based on sales history and seasonality where available.</li><li>Supplier delivery dates are reliable and overdue PO quantities are excluded from available stock.</li><li>Discounted selling price meets the margin floor.</li><li>Store operations, marketing assets and campaign calendar are ready.</li><li>Risky plans are investigated and simulated before approval.</li></ul></div>
          <div className="kpi-detail-stats"><span><b>{campaignStatusCounts.PLANNED}</b> Planned</span><span><b>{campaignStatusCounts.IN_PROGRESS}</b> In progress</span><span><b>{campaignStatusCounts.COMPLETED}</b> Completed</span></div>
          <KpiEvidenceTable title="Campaign plan evidence" rows={campaignPortfolioRows} columns={["campaign_id","campaign_name","product_id","sku_id","store_id","planned_start_date","planned_end_date","planned_quantity","planned_discount_pct","campaign_status"]} />
        </>}
        {activeKpi === "products" && <>
          <div className="kpi-explainer"><b>What it means</b><p>Number of products represented in the connected product catalogue summary. This is not the number of SKUs available in every store.</p><b>Why it matters</b><p>Managers need to know which products are eligible for promotion and whether each product has complete pricing, cost, inventory and supplier information.</p><b>Promotion readiness</b><ul><li>Product has a valid SKU and category.</li><li>Selling price and unit cost are available.</li><li>Store-level stock and sales history exist.</li><li>Supplier and replenishment information are available where relevant.</li></ul></div>
          <KpiEvidenceTable title="Product performance evidence" rows={dashboardData?.product_performance ?? []} columns={["product_id","product_name","category","units_sold","total_revenue","gross_profit"]} />
        </>}
        <footer className="kpi-modal-footer"><span>Source: connected Retail Nexus data. Values describe the available dataset, not guaranteed future outcomes.</span><button className="primary-button" onClick={() => { const destination = activeKpi === "promotions" ? "Campaign Calendar" : activeKpi === "purchase-orders" || activeKpi === "high-risk-po" ? "Promotion Risk Centre" : "Promotion Planner"; setActiveKpi(null); go(destination); }}>Open relevant workspace →</button></footer>
      </section>
    </div>}
    {copilotOpen && <Suspense fallback={null}><CopilotPanel open={copilotOpen} onClose={() => setCopilotOpen(false)} onOpen={() => setCopilotOpen(true)} /></Suspense>}
  </div>;
}
