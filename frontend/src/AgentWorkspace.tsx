import { useCallback, useEffect, useMemo, useState } from "react";
import "./agent-control-room.css";
import { formatUSD } from "./currency";
import { readWorkspaceCache, writeWorkspaceCache } from "./workspaceDataCache";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";

type Finding = {
  agent_id: string;
  decision_id: string;
  priority: string;
  title: string;
  root_cause: string;
  business_risk: string;
  recommended_action: string;
  lifecycle: string;
  is_actionable: boolean;
  evidence: Record<string, unknown>;
  requires_human_approval: boolean;
};
type Agent = { agent_id: string; agent_name: string; findings_count: number; findings: Finding[] };
type Recommendation = {
  recommendation_id: string; category: string; priority: string; title: string;
  product_id: string; store_id: string; root_cause: string; business_risk: string;
  recommended_action: string; evidence: string[]; requires_human_approval: boolean;
  estimated_financial_impact: number | null; impact_note: string;
};
type Approval = Record<string, unknown>;
type AgentResult = { status: string; records_analyzed: number; total_findings: number; agents: Agent[] };

const AGENT_DEFINITIONS = [
  { key: "inventory", name: "Inventory Intelligence Agent", role: "Monitors store and distribution-centre stockouts, excess inventory and safety-stock coverage.", task: "Stock cover & replenishment analysis", icon: "▦" },
  { key: "supply", name: "Supply Chain Exception Agent", role: "Detects supplier delays, delivery failures, inbound risks and purchase-order conflicts.", task: "Supplier and purchase-order exception tracking", icon: "⇄" },
  { key: "revenue", name: "Revenue & Margin Recovery Agent", role: "Quantifies margin erosion, revenue leakage and lost-sales opportunities.", task: "Revenue exposure and margin analysis", icon: "↗" },
  { key: "pricing", name: "Pricing & Markdown Agent", role: "Evaluates discount depth and pricing actions using available price, demand and margin signals.", task: "Price and markdown evaluation", icon: "%" },
  { key: "root", name: "Root-Cause Analysis Agent", role: "Connects operational signals to explain the drivers behind a retail risk.", task: "Cross-signal root-cause investigation", icon: "⌕" },
  { key: "decision", name: "Decision & Orchestration Agent", role: "Prioritizes findings and coordinates recommendations for simulation and review.", task: "Decision prioritization and coordination", icon: "⇢" },
  { key: "learning", name: "Verification & Learning Agent", role: "Checks recommendations against available outcomes and historical benchmarks.", task: "Recommendation verification and learning", icon: "✓" },
];

const text = (v: unknown, fallback = "—") => v == null || v === "" ? fallback : String(v);
const priorityClass = (v: string) => ["CRITICAL", "HIGH"].includes(v.toUpperCase()) ? "critical" : v.toUpperCase() === "MEDIUM" ? "medium" : "low";
const agentKey = (name: string) => {
  const n = name.toLowerCase();
  if (n.includes("inventory")) return "inventory";
  if (n.includes("supply")) return "supply";
  if (n.includes("revenue") || n.includes("margin")) return "revenue";
  if (n.includes("pricing") || n.includes("markdown")) return "pricing";
  if (n.includes("root")) return "root";
  if (n.includes("decision") || n.includes("orches")) return "decision";
  if (n.includes("verification") || n.includes("learning")) return "learning";
  return "";
};
const money = (v: number | null) => v == null ? "Not quantified" : formatUSD(v);

export default function AgentWorkspace({ authToken }: { authToken: string | null }) {
  const [agentData, setAgentData] = useState<AgentResult | null>(null);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [selected, setSelected] = useState<Finding | null>(null);
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewerId, setReviewerId] = useState("retail.manager");
  const [comment, setComment] = useState("");
  const [threadQuestion, setThreadQuestion] = useState("");
  const [threadTarget, setThreadTarget] = useState("All Agents");

  const loadWorkspace = useCallback(async (forceRefresh = false) => {
    const cachedAgents = !forceRefresh ? readWorkspaceCache<AgentResult>("agents") : null;
    const cachedRecommendations = !forceRefresh ? readWorkspaceCache<{ recommendations?: Recommendation[] }>("recommendations") : null;
    const cachedApprovals = !forceRefresh ? readWorkspaceCache<Approval[]>("approvals") : null;
    if (cachedAgents) {
      setAgentData(cachedAgents);
      setRecommendations(cachedRecommendations?.recommendations ?? []);
      setApprovals(cachedApprovals ?? []);
      setLoading(false);
      return;
    }
    setLoading(true); setError("");
    try {
      const [a, r, p] = await Promise.all([
        fetch(`${API_BASE}/api/v1/agents/analyze?limit=100`, { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} }),
        fetch(`${API_BASE}/api/v1/recommendations`, { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} }),
        fetch(`${API_BASE}/api/v1/approvals?limit=100`, { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} }),
      ]);
      // Agent findings are the primary workspace dataset. A secondary
      // recommendations/approvals outage should not blank the whole page.
      if (!a.ok) throw new Error(`Agent API returned ${a.status}`);
      const ad = await a.json();
      const rd = r.ok ? await r.json() : { recommendations: [] };
      const pd = p.ok ? await p.json() : [];
      setAgentData(ad);
      setRecommendations(Array.isArray(rd.recommendations) ? rd.recommendations : []);
      setApprovals(Array.isArray(pd) ? pd : []);
      writeWorkspaceCache("agents", ad);
      writeWorkspaceCache("recommendations", rd);
      writeWorkspaceCache("approvals", pd);
      if (!r.ok || !p.ok) {
        setError([
          !r.ok ? `Recommendations API returned ${r.status}` : "",
          !p.ok ? `Approvals API returned ${p.status}` : "",
        ].filter(Boolean).join(" · "));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load agent workspace");
    } finally { setLoading(false); }
  }, [authToken]);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);

  const findings = useMemo(() => agentData?.agents.flatMap(a => a.findings ?? []) ?? [], [agentData]);
  const connected = useMemo(() => new Set<string>((agentData?.agents ?? []).map(a => agentKey(a.agent_name))), [agentData]);
  const highCount = findings.filter(f => ["CRITICAL", "HIGH"].includes(f.priority.toUpperCase())).length;
  const pendingCount = approvals.filter(a => text(a.status).toUpperCase() === "PENDING").length;
  const visibleFindings = findings.filter(f => filter === "ALL" || f.priority.toUpperCase() === filter);

  const openCopilot = (question?: string, finding?: Finding) => {
    const q = question ?? threadQuestion;
    if (!q.trim()) { setNotice("Enter a question to add it to the shared investigation context."); return; }
    const selectedEvidence = finding ? {
      source: "Agent Control Room selected finding",
      decision_id: finding.decision_id,
      agent_id: finding.agent_id,
      priority: finding.priority,
      title: finding.title,
      root_cause: finding.root_cause,
      business_risk: finding.business_risk,
      recommended_action: finding.recommended_action,
      evidence: finding.evidence,
    } : {};
    window.dispatchEvent(new CustomEvent("retail-nexus-copilot-open", {
      detail: { question: q, context: "Agent Control Room", selectedEvidence },
    }));
    setNotice("Opened Global Copilot with the selected finding context.");
  };

  const requestApproval = async (finding: Finding) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${API_BASE}/api/v1/approvals/${encodeURIComponent(finding.decision_id)}/request`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail ?? "Unable to request approval");
      setNotice(`Approval request submitted for ${finding.decision_id}.`);
      await loadWorkspace(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Approval request failed"); }
    finally { setBusy(false); }
  };

  const reviewApproval = async (id: string, status: "APPROVED" | "REJECTED") => {
    if (!reviewerId.trim()) { setError("Enter a reviewer ID before submitting a review."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${API_BASE}/api/v1/approvals/${encodeURIComponent(id)}/review`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewer_id: reviewerId.trim(), status, comment: comment.trim() || null }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail ?? "Unable to submit review");
      setNotice(`${id} marked ${status}.`); setComment(""); await loadWorkspace(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Review failed"); }
    finally { setBusy(false); }
  };

  return <section className="agent-workspace" id="ai-agents">
    <header className="acr-pagehead">
      <div>
        <div className="acr-breadcrumb">Workspace <span>/</span> Agent Control Room</div>
        <div className="acr-titleline"><h1>Multi-Agent Command Centre</h1><span className="acr-dataset-tag">LIVE API · DATA-DRIVEN</span></div>
        <p>Coordinate specialist agents around shared retail investigations, promotion risks and business decisions.</p>
      </div>
      <div className="acr-head-actions">
        <button className="acr-btn acr-btn-light" onClick={() => openCopilot("Summarize the current agent findings and identify the highest-priority next action.")}>✧ <span>Global Copilot</span></button>
        <button className="acr-btn acr-btn-primary" onClick={() => document.getElementById("acr-collaboration")?.scrollIntoView({ behavior: "smooth" })}>↗ <span>Open Collaboration</span></button>
        <button className="acr-icon-btn" aria-label="Refresh intelligence" onClick={() => void loadWorkspace(true)}>↻</button>
      </div>
    </header>

    {(error || notice) && <div className={error ? "acr-alert acr-alert-error" : "acr-alert"}>{error || notice}<button onClick={() => { setError(""); setNotice(""); }}>×</button></div>}

    <div className="acr-kpi-grid">
      <article className="acr-kpi"><span>SPECIALIST AGENTS</span><div><strong>7</strong><em>{connected.size}/7 connected</em></div><small>Defined agent roles</small></article>
      <article className="acr-kpi"><span>ACTIVE FINDINGS</span><div><strong>{loading ? "—" : findings.length}</strong><em>From agent API</em></div><small>Current analysis response</small></article>
      <article className="acr-kpi"><span>HIGH-PRIORITY FINDINGS</span><div><strong className="acr-red">{loading ? "—" : highCount}</strong><em>Critical + high</em></div><small>Requires attention</small></article>
      <article className="acr-kpi"><span>RECORDS ANALYSED</span><div><strong>{loading ? "—" : agentData?.records_analyzed ?? 0}</strong><em>Agent analysis</em></div><small>Returned by current API</small></article>
      <article className="acr-kpi"><span>RECOMMENDATIONS</span><div><strong>{loading ? "—" : recommendations.length}</strong><em>{pendingCount} pending approvals</em></div><small>Returned by recommendations API</small></article>
    </div>

    <div className="acr-availability">
      <strong>AGENT AVAILABILITY</strong>
      {AGENT_DEFINITIONS.map(a => <span key={a.key} className={connected.has(a.key) ? "is-connected" : "is-planned"}><i/>{a.name.replace(" Agent", "")} <small>{connected.has(a.key) ? "Connected" : "Planned"}</small></span>)}
    </div>

    <section className="acr-section">
      <div className="acr-section-head"><div><h2>Seven Specialist AI Agents</h2><p>Specialists share business context through a coordinated investigation.</p></div><div className="acr-legend"><span>Connected API</span><span>Planned integration</span><span>Evidence-led</span></div></div>
      <div className="acr-agent-grid">
        {AGENT_DEFINITIONS.map(a => {
          const liveAgent = (agentData?.agents ?? []).find(x => agentKey(x.agent_name) === a.key);
          const count = liveAgent?.findings_count ?? 0;
          const status = connected.has(a.key) ? "Connected to API" : "Integration planned";
          const latest = liveAgent?.findings?.[0];
          return <article className="acr-agent-card" key={a.key}>
            <div className="acr-agent-card-top"><span className="acr-agent-icon">{a.icon}</span><span className={connected.has(a.key) ? "acr-status live" : "acr-status planned"}>{status}</span></div>
            <h3>{a.name}</h3>
            <p><b>Responsibility:</b> {a.role}</p>
            <div className="acr-taskbox"><div><small>Current task</small><strong>{a.task}</strong></div><div><small>Findings returned</small><strong>{count}</strong></div></div>
            {latest ? <div className="acr-latest"><span className="acr-evidence-label">LATEST API FINDING</span><strong>{latest.title}</strong><small>{latest.decision_id} · {latest.priority}</small></div> : <div className="acr-agent-empty">{connected.has(a.key) ? "Connected. No findings returned in the current response." : "Agent role is defined. Its specialist service is not yet connected."}</div>}
            <div className="acr-card-footer"><button onClick={() => latest ? setSelected(latest) : setNotice(`${a.name}: ${status}.`)}>View details</button><button className="acr-chat-link" onClick={() => openCopilot(`Explain the responsibilities and current findings for ${a.name}.`)}>✉ Chat with Agent</button></div>
          </article>;
        })}
      </div>
    </section>

    <section className="acr-collab" id="acr-collaboration">
      <div className="acr-collab-head"><div><h2>▣ Agent Collaboration Workspace</h2><p>Unified investigation context. Ask the Global Copilot about selected findings or the coordinated agent group.</p></div><span className="acr-context-chip">{selected?.decision_id ?? "Shared workspace context"}</span></div>
      <div className="acr-agent-tabs">
        {["All Agents", ...AGENT_DEFINITIONS.map(a => a.name.replace(" Agent", ""))].map(name => <button key={name} className={threadTarget === name ? "active" : ""} onClick={() => setThreadTarget(name)}>{name}</button>)}
      </div>
      {selected ? <div className="acr-selected-finding">
        <div><span className={`acr-priority ${priorityClass(selected.priority)}`}>{selected.priority}</span><strong>{selected.title}</strong><small>{selected.decision_id} · {selected.agent_id}</small></div>
        <p><b>Root cause:</b> {selected.root_cause}</p><p><b>Business risk:</b> {selected.business_risk}</p><p><b>Recommended action:</b> {selected.recommended_action}</p>
        <button className="acr-btn acr-btn-primary" onClick={() => openCopilot(`Investigate ${selected.decision_id}: ${selected.title}. Explain root cause, evidence, business risk and recommended next step.`, selected)}>Discuss this finding in Copilot</button>
      </div> : <div className="acr-thread-empty"><span>✧</span><div><strong>Start with a shared business question</strong><p>Select a finding below or ask Copilot to summarize the latest agent analysis. Only API-returned findings are shown here.</p></div></div>}
      <div className="acr-question-row">
        <span>To: {threadTarget}</span>
        <input value={threadQuestion} onChange={e => setThreadQuestion(e.target.value)} onKeyDown={e => { if (e.key === "Enter") openCopilot(); }} placeholder="Ask about the selected finding or current retail risks…"/>
        <button className="acr-btn acr-btn-primary" onClick={() => openCopilot()}>Ask Copilot →</button>
      </div>
      <small className="acr-helper">Questions are handed to the Global Copilot; agent-specific chat execution requires a connected conversation endpoint.</small>
    </section>

    <section className="acr-section acr-investigations">
      <div className="acr-section-head"><div><h2>Recent Coordinated Investigations</h2><p>Live findings returned by the current agent analysis API.</p></div><div className="acr-filter-wrap"><label htmlFor="acr-priority">Priority</label><select id="acr-priority" value={filter} onChange={e => setFilter(e.target.value)}><option value="ALL">All priorities</option><option value="CRITICAL">Critical</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option></select></div></div>
      <div className="acr-table-wrap"><table className="acr-table"><thead><tr><th>DECISION / INVESTIGATION</th><th>AGENT</th><th>PRIORITY</th><th>FINDING</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>
        {visibleFindings.map(f => <tr key={f.decision_id} className={selected?.decision_id === f.decision_id ? "selected" : ""}><td><strong>{f.decision_id}</strong></td><td>{text(f.agent_id)}</td><td><span className={`acr-priority ${priorityClass(f.priority)}`}>{f.priority}</span></td><td><strong>{f.title}</strong><small>{f.business_risk}</small></td><td>{text(f.lifecycle).replaceAll("_", " ")}</td><td><button onClick={() => { setSelected(f); document.getElementById("acr-collaboration")?.scrollIntoView({ behavior: "smooth" }); }}>Open investigation →</button></td></tr>)}
        {!loading && visibleFindings.length === 0 && <tr><td colSpan={6} className="acr-empty-cell">No live findings match this filter. The table will populate when the agent API returns findings.</td></tr>}
      </tbody></table></div>
    </section>

    {selected?.requires_human_approval && <section className="acr-approval-inline"><div><h3>Human review required</h3><p>{selected.decision_id} is marked as requiring human approval.</p></div><button className="acr-btn acr-btn-primary" disabled={busy || !selected.is_actionable} onClick={() => void requestApproval(selected)}>{busy ? "Submitting…" : "Request approval"}</button></section>}

    <section className="acr-section acr-approval-section" id="approval-centre">
      <div className="acr-section-head"><div><h2>Approval Centre</h2><p>Human-in-the-loop governance for decisions that require review.</p></div><span className="acr-context-chip">{pendingCount} pending</span></div>
      <div className="acr-review-controls"><label>Reviewer ID<input value={reviewerId} onChange={e => setReviewerId(e.target.value)}/></label><label>Review comment<input value={comment} onChange={e => setComment(e.target.value)} placeholder="Optional review note"/></label></div>
      <div className="acr-table-wrap"><table className="acr-table"><thead><tr><th>DECISION ID</th><th>STATUS</th><th>REVIEWER</th><th>ACTION</th></tr></thead><tbody>
        {approvals.map((a, i) => { const id = text(a.decision_id); const status = text(a.status).toUpperCase(); return <tr key={`${id}-${i}`}><td><strong>{id}</strong></td><td>{status}</td><td>{text(a.reviewer_id, "Not reviewed")}</td><td>{status === "PENDING" ? <div className="acr-review-actions"><button disabled={busy} onClick={() => void reviewApproval(id, "APPROVED")}>Approve</button><button disabled={busy} onClick={() => void reviewApproval(id, "REJECTED")}>Reject</button></div> : "Completed"}</td></tr>; })}
        {approvals.length === 0 && <tr><td colSpan={4} className="acr-empty-cell">No approval requests found.</td></tr>}
      </tbody></table></div>
    </section>
    <footer className="acr-footnote">Retail Nexus AI · Agent availability reflects backend API integration, not planned capabilities. No live findings or metrics are fabricated.</footer>
  </section>;
}
