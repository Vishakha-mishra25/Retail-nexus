import { FormEvent, Suspense, lazy, useEffect, useState } from "react";
import "./styles.css";
import { formatCompactUSD } from "./currency";

const PromotionPlanner = lazy(() => import("./PromotionPlanner"));
const PromotionRiskCentre = lazy(() => import("./PromotionRiskCentre"));
const AIInvestigation = lazy(() => import("./AIInvestigation"));
const RecommendationSimulator = lazy(() => import("./RecommendationSimulator"));
const CampaignCalendar = lazy(() => import("./CampaignCalendar"));
const AgentWorkspace = lazy(() => import("./AgentWorkspace"));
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

function Metric({ label, value, note, icon, tone = "teal", tag }: {
  label: string; value: string; note: string; icon: string; tone?: string; tag?: string;
}) {
  return <article className="metric-card">
    <div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}>{icon}</span></div>
    <div className="metric-bottom"><strong>{value}</strong>{tag && <em>{tag}</em>}</div>
    <div className="metric-note">{note}</div>
  </article>;
}

function RevenueChart({ rows }: { rows: Record<string, any>[] }) {
  const data = [...(rows || [])].filter(r => Number.isFinite(Number(r.total_revenue))).sort((a,b) => String(a.sale_date ?? "").localeCompare(String(b.sale_date ?? ""))).slice(-7);
  if (!data.length) return <div className="empty-state">Sales performance data is not available.</div>;
  const max = Math.max(...data.map(r => Number(r.total_revenue)||0), 1);
  const pts = data.map((r,i) => ({x:75+i*(600/Math.max(data.length-1,1)), revenue:(Number(r.total_revenue)||0)/1000, profit:(Number(r.gross_profit)||0)/1000}));
  const y = (v:number) => 225-(v/max)*175;
  const path = pts.map((p,i)=>`${i===0?"M":"L"} ${p.x} ${y(p.profit)}`).join(" ");
  return <div className="chart-wrap"><div className="chart-legend"><span><i className="legend-revenue"/>Revenue</span><span><i className="legend-profit"/>Gross Profit</span></div>
    <svg viewBox="0 0 720 270" role="img" aria-label="Revenue and gross profit trend from Databricks Demo Gold">
      {[45,90,135,180,225].map((yy,i)=><g key={yy}><line x1="65" y1={yy} x2="690" y2={yy} className="grid-line"/><text x="54" y={yy+4} textAnchor="end" className="axis-label">{formatCompactCurrency(max*(1-i/4))}</text></g>)}
      {pts.map((p,i)=><g key={i}><rect x={p.x-12} y={y(p.revenue)} width="24" height={225-y(p.revenue)} rx="4" className="bar"/><text x={p.x} y="249" textAnchor="middle" className="axis-label">{String(data[i].sale_date??"").slice(5)}</text></g>)}
      <path d={path} className="profit-line"/>{pts.map(p=><circle key={p.x} cx={p.x} cy={y(p.profit)} r="4.5" className="profit-point"/>)}
    </svg></div>;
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
  const [range, setRange] = useState("Nov 15 – Dec 14, 2026");
  const [showRange, setShowRange] = useState(false);
  const [severity, setSeverity] = useState("ALL");
  const [selectedRisk, setSelectedRisk] = useState<Risk | null>(null);
  const [investigationRisk, setInvestigationRisk] = useState<any>(() => {
    try {
      const saved = sessionStorage.getItem("rn_selected_investigation");
      const parsed = saved ? JSON.parse(saved) : null;
      const requestedId = new URLSearchParams(window.location.search).get("riskId");
      return parsed && requestedId && String(parsed.id) === requestedId ? parsed : null;
    } catch { return null; }
  });
  const [simulatorRecommendation, setSimulatorRecommendation] = useState<any>(() => {
    try { return JSON.parse(sessionStorage.getItem("rn_simulator_recommendation") || "null"); } catch { return null; }
  });
  const [notice, setNotice] = useState("");

  const [dashboardData, setDashboardData] = useState<DashboardOverview | null>(null);
const [dashboardLoading, setDashboardLoading] = useState(false);
const [dashboardError, setDashboardError] = useState("");

useEffect(() => {
  if (!authToken) return;

  const controller = new AbortController();

  const loadDashboard = async (forceRefresh = true) => {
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
        preload("promotion-options", "/api/v1/promotion-planner/options"),
      ]);
          } catch (error) {
      if (!controller.signal.aborted) {
        setDashboardError(
          error instanceof Error ? error.message : "Dashboard connection failed"
        );
      }
    } finally {
      if (!controller.signal.aborted) setDashboardLoading(false);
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
    sessionStorage.removeItem("rn_simulator_recommendation"); setSimulatorRecommendation(null);
  };

  // Keep all hooks above conditional rendering. A hook-order change here
  // prevented React from switching screens immediately after login/logout.
  const simInventoryRows: any[] = dashboardData?.sim_inventory ?? [];
  const simPORows: any[] = dashboardData?.sim_purchase_orders ?? [];
  const campaignRiskRows: any[] = dashboardData?.campaign_risk_analysis ?? [];
  const campaignRecommendationRows: any[] = dashboardData?.campaign_recommendations ?? [];
  const campaignPlanRows: any[] = dashboardData?.marketing_campaign_plan_sim ?? [];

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
  const severityCounts = ["CRITICAL","HIGH","MEDIUM","LOW"].map(level=>({level,count:liveRisks.filter(r=>r.severity===level).length,exposure:liveRisks.filter(r=>r.severity===level).reduce((sum,r)=>sum+r.exposure,0)}));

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
      url.searchParams.delete("riskId");
      url.searchParams.delete("sku");
      setInvestigationRisk(null);
      sessionStorage.removeItem("rn_selected_investigation");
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
        <div className="agent-status"><strong>Databricks Demo Gold</strong><span><i/> {dashboardLoading ? "Connecting…" : dashboardError ? "Connection error" : "Live data connected"}</span></div>
      </div>
    </aside>

    <div className="main-area">
      <header className="topbar">
        <div className="search-box"><span>⌕</span><input aria-label="Search SKUs, campaigns, or risk IDs" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search SKUs, campaigns, or risk IDs..."/>{query && <button onClick={() => setQuery("")}>×</button>}</div>
        <div className="top-actions">
          <div className="range-wrap"><button className="date-button" onClick={() => setShowRange(!showRange)}>▦ <span>{range}</span><b>⌄</b></button>
            {showRange && <div className="range-menu">{["Nov 15 – Dec 14, 2026","Last 7 days","Last 30 days","Q4 2026"].map(x => <button key={x} onClick={() => {setRange(x);setShowRange(false);}}>{x}</button>)}</div>}
          </div>
          <button className="notification" aria-label="Notifications" onClick={() => setNotice("You have 8 active business risks requiring review.")}>♧<i/></button>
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
        <Suspense fallback={<section className="panel empty-state">Loading workspace module…</section>}>
        {activeNav === "Promotion Planner" ? <PromotionPlanner onNavigate={go} dashboardData={dashboardData} authToken={authToken}/> : activeNav === "Promotion Risk Centre" ? <PromotionRiskCentre query={query} onNavigate={go} dashboardData={dashboardData} onSelectRisk={selectInvestigationRisk}/> : activeNav === "AI Investigations" ? <AIInvestigation onNavigate={go} onSimulate={(payload) => { setSimulatorRecommendation(payload); try { sessionStorage.setItem("rn_simulator_recommendation", JSON.stringify(payload)); } catch { /* best effort */ } go("Recommendation Simulator"); }} risk={investigationRisk} authToken={authToken}/> : activeNav === "Recommendation Simulator" ? <RecommendationSimulator onNavigate={go} dashboardData={dashboardData} selectedSku={investigationRisk?.sku} riskContext={investigationRisk} recommendation={simulatorRecommendation} authToken={authToken}/> : activeNav === "Campaign Calendar" ? <CampaignCalendar onNavigate={go} dashboardData={dashboardData}/> : activeNav === "Agent Control Room" ? <AgentWorkspace/> : activeNav !== "Executive Command Centre" ? <section className="module-placeholder">
          <span className="eyebrow">RETAIL NEXUS AI · WORKSPACE</span><h1>{activeNav}</h1>
          <p>This module will be implemented next, using the same approved Stitch design system.</p>
          <button className="primary-button" onClick={() => go("Executive Command Centre")}>← Back to Executive Command Centre</button>
        </section> : <>
          <div className="page-heading">
            <div><div className="title-line"><h1>Executive Command Centre</h1><span className="illustrative-tag">{dashboardData?.data_environment ?? "CONNECTING TO DATABRICKS"}</span></div>
              <p>Live retail performance, margin health, inventory and supply-chain signals from the connected Demo Gold layer.</p></div>
            <div className="heading-actions"><button className="secondary-button" onClick={() => {setSeverity("ALL");setNotice("Showing all 8 active risks in the register.");}}>Review Live Risks</button><button className="primary-button" onClick={() => go("Promotion Planner")}>＋ Plan New Promotion</button></div>
          </div>

          {notice && <div className="notice"><span>ⓘ</span>{notice}<button onClick={() => setNotice("")}>×</button></div>}

          <section className="metrics-grid">
  <Metric
    label="TOTAL REVENUE"
    value={dashboardLoading ? "Loading..." : formatCompactCurrency(Number(dashboardData?.summary?.total_revenue ?? 0) / DEMO_AGGREGATE_NORMALIZER)}
    note="Databricks · Demo Gold"
    icon="▣"
    tone="teal"
  />

  <Metric
    label="GROSS PROFIT"
    value={formatCompactCurrency(Number(dashboardData?.summary?.gross_profit ?? 0) / DEMO_AGGREGATE_NORMALIZER)}
    note={`${Number(dashboardData?.summary?.gross_margin_percent ?? 0).toFixed(2)}% gross margin`}
    icon="↗"
    tone="teal"
  />

  <Metric
    label="TOTAL UNITS SOLD"
    value={formatCompactNumber(Number(dashboardData?.summary?.total_units_sold ?? 0) / DEMO_AGGREGATE_NORMALIZER)}
    note="Across all sales records"
    icon="▤"
    tone="blue"
  />

  <Metric
    label="SALES RECORDS"
    value={formatCompactNumber(dashboardData?.summary?.sales_records)}
    note="Recorded transactions"
    icon="▥"
    tone="blue"
  />

  <Metric
    label="PURCHASE ORDERS"
    value={formatCompactNumber(dashboardData?.summary?.total_purchase_orders)}
    note="Total purchase orders"
    icon="▧"
    tone="blue"
  />

  <Metric
    label="HIGH-RISK PURCHASE ORDERS"
    value={formatCompactNumber(dashboardData?.summary?.high_risk_purchase_orders)}
    note="Require attention"
    icon="!"
    tone="red"
  />

  <Metric
    label="TOTAL PROMOTIONS"
    value={formatCompactNumber(dashboardData?.summary?.total_promotions)}
    note="Campaign portfolio"
    icon="⚑"
    tone="teal"
  />

  <Metric
    label="TOTAL PRODUCTS"
    value={formatCompactNumber(dashboardData?.summary?.total_products)}
    note="Product catalogue"
    icon="▣"
    tone="blue"
  />
</section>

          <section className="analytics-grid">
            <article className="panel trend-panel">
              <div className="panel-heading"><div><h2>Revenue & Gross Profit Trend</h2><p>Latest seven sales-performance records · Databricks Demo Gold</p></div></div>
              <RevenueChart rows={dashboardData?.sales_performance ?? []}/>
            </article>
            <div className="right-stack">
              <article className="panel severity-panel">
                <div className="panel-heading"><h2>Risk Distribution by Severity</h2><button className="text-link" onClick={() => go("Promotion Risk Centre")}>Open Register</button></div>
                <div className="severity-grid">
                  {severityCounts.map(({level,count,exposure})=><button key={level} className={`severity-box ${level.toLowerCase()}`} onClick={()=>{setSeverity(level);setSelectedRisk(null);go("Promotion Risk Centre");}}><small>{level}</small><strong>{count}</strong><span>{formatCompactCurrency(exposure)}</span></button>)}
                </div>
              </article>
              <article className="panel roi-panel">
                <div className="panel-heading"><h2>Campaign ROI Lift</h2><span className="panel-caption">Top 4 Active</span></div>
                {campaignRisks.slice(0,4).map(r => <div className="roi-row" key={r.id}><div><span>{r.title}</span><strong className={r.severity==="HIGH"||r.severity==="CRITICAL"?"risk":"good"}>{r.severity} · {compactMoney(r.exposure)}</strong></div><div className="roi-track"><i className={r.severity==="HIGH"||r.severity==="CRITICAL"?"risk":"good"} style={{width:`${Math.max(12,100-["CRITICAL","HIGH","MEDIUM","LOW"].indexOf(r.severity)*22)}%`}}/></div></div>)}
              </article>
            </div>
          </section>

          <section className="lower-grid">
            <article className="panel risk-panel">
              <div className="panel-heading"><div><h2>Highest-Priority Business Risks</h2><p>{filteredRisks.length} live inventory and purchase-order risk records</p></div><button className="text-link" onClick={() => go("Promotion Risk Centre")}>View risk register</button></div>
              <div className="risk-list">
                {filteredRisks.slice(0,4).map(r => <button className="risk-row" key={r.id} onClick={() => setSelectedRisk(r)}>
                  <div className="risk-row-top"><span className={`risk-pill ${r.severity.toLowerCase()}`}>{r.severity}</span><span className="sku">{r.sku}</span><strong>{compactMoney(r.exposure)}</strong></div>
                  <b>{r.title}</b><small>{r.detail}</small>
                </button>)}
                {filteredRisks.length === 0 && <div className="empty-state">No matching risks. Try another search or severity.</div>}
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
          <footer className="footer"><span>RETAIL NEXUS AI</span><span>{dashboardError || "Live Demo Gold analytics · Recommendations are simulated, not executed."}</span></footer>
        </>}
        </Suspense>
      </main>
    </div>
    {copilotOpen && <Suspense fallback={null}><CopilotPanel open={copilotOpen} onClose={() => setCopilotOpen(false)} onOpen={() => setCopilotOpen(true)} /></Suspense>}
  </div>;
}
