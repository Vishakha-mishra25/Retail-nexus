import { useState } from "react";

const API_BASE =
  import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";

type AgentRun = {
  agent_id: string;
  agent_name: string;
  status: string;
  records_found: number;
};

type Stage = {
  stage: string;
  status: string;
  detail: string;
};

type Finding = {
  agent_id: string;
  decision_id: string;
  priority: string;
  title: string;
  root_cause: string;
  recommended_action: string;
  lifecycle: string;
  is_actionable: boolean;
  requires_human_approval: boolean;
};

type OrchestrationResult = {
  run_id: string;
  status: string;
  execution_mode: string;
  records_analyzed: number;
  total_findings: number;
  actionable_findings: number;
  human_approval_required: number;
  priority_summary: Record<string, number>;
  agent_runs: AgentRun[];
  stages: Stage[];
  findings: Finding[];
  limitations: string[];
};

const label = (value: string) =>
  value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

const tone = (status: string) => {
  const value = status.toUpperCase();
  if (value === "COMPLETED" || value === "NO_PENDING_APPROVAL") return "success";
  if (value === "REVIEW_REQUIRED") return "warning";
  if (value === "NOT_EXECUTED") return "neutral";
  return "warning";
};

export default function OrchestrationPanel() {
  const [result, setResult] = useState<OrchestrationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  const runAnalysis = async () => {
    setRunning(true);
    setError("");
    try {
      const response = await fetch(
        `${API_BASE}/api/v1/orchestration/run?limit=100`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.detail ?? `Orchestration failed (${response.status})`);
      }
      setResult(payload as OrchestrationResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to run orchestration");
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="rnx-orchestration">
      <div className="rnx-orch-heading">
        <div>
          <span className="section-kicker">COORDINATED AI EXECUTION</span>
          <h2>Agent Orchestration Centre</h2>
          <p>One shared Gold decision feed is analysed by specialist agents; their findings are consolidated, prioritized and routed to human review.</p>
        </div>
        <button className="primary-button" onClick={() => void runAnalysis()} disabled={running}>
          {running ? "Running agents…" : "▶ Run orchestration"}
        </button>
      </div>

      {error && <div className="inline-error">{error}</div>}

      <div className="rnx-orch-flow" aria-label="Agent orchestration flow">
        <div><b>1</b><strong>Gold decision feed</strong><small>Shared business context</small></div>
        <span>→</span>
        <div><b>2</b><strong>Specialist agents</strong><small>Inventory · Supply chain · Revenue & margin</small></div>
        <span>→</span>
        <div><b>3</b><strong>Finding consolidation</strong><small>Priority & actionability ranking</small></div>
        <span>→</span>
        <div><b>4</b><strong>Human governance</strong><small>Approval Centre</small></div>
      </div>

      {!result && !running && (
        <div className="rnx-orch-empty">
          <strong>Ready to coordinate specialist agents</strong>
          <span>Start a run to retrieve decision records, execute the agents, prioritize findings and identify human-review requirements.</span>
        </div>
      )}

      {running && (
        <div className="rnx-orch-empty">
          <span className="rnx-orch-spinner" />
          <strong>Orchestration in progress</strong>
          <span>Retrieving decision context and coordinating specialist analysis…</span>
        </div>
      )}

      {result && (
        <>
          <div className="rnx-orch-runline">
            <span className="rnx-orch-status">{result.status}</span>
            <span>Run ID: <strong>{result.run_id}</strong></span>
            <span>{result.execution_mode.replaceAll("_", " ")}</span>
          </div>

          <div className="rnx-orch-metrics">
            <article><strong>{result.records_analyzed}</strong><span>Records analyzed</span></article>
            <article><strong>{result.total_findings}</strong><span>Total findings</span></article>
            <article><strong>{result.actionable_findings}</strong><span>Actionable</span></article>
            <article><strong>{result.human_approval_required}</strong><span>Require approval</span></article>
          </div>

          <div className="rnx-orch-columns">
            <div className="rnx-orch-card">
              <h3>Specialist execution</h3>
              <p className="rnx-orch-explain">Each specialist evaluates the same retrieved Gold decision records from its own business perspective. Findings are then combined into one prioritized queue.</p>
              {result.agent_runs.map((agent) => (
                <div className="rnx-orch-agent" key={agent.agent_id}>
                  <div><strong>{agent.agent_name}</strong><small>{agent.agent_id}</small></div>
                  <div><b>{agent.records_found}</b><span> findings</span><i>{agent.status}</i></div>
                </div>
              ))}
            </div>
            <div className="rnx-orch-card">
              <h3>Execution timeline</h3>
              <div className="rnx-orch-timeline">
                {result.stages.map((stage) => (
                  <div className="rnx-orch-stage" key={stage.stage}>
                    <span className={`rnx-orch-dot ${tone(stage.status)}`} />
                    <div>
                      <strong>{label(stage.stage)}</strong>
                      <small>{stage.detail}</small>
                      <em className={`rnx-orch-tag ${tone(stage.status)}`}>{label(stage.status)}</em>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rnx-orch-card rnx-orch-findings">
            <div className="rnx-orch-findings-head">
              <h3>Prioritized findings</h3>
              <span>Showing up to 8 of {result.findings.length}</span>
            </div>
            {result.findings.slice(0, 8).map((finding, index) => (
              <article className="rnx-orch-finding" key={`${finding.decision_id}-${index}`}>
                <div>
                  <strong>{finding.title}</strong>
                  <small>{finding.decision_id} · {label(finding.agent_id)}</small>
                  <p>{finding.root_cause}</p>
                  <p className="rnx-orch-action">Recommended: {finding.recommended_action}</p>
                </div>
                <div className="rnx-orch-finding-meta">
                  <span className={`rnx-orch-tag ${finding.priority === "CRITICAL" || finding.priority === "HIGH" ? "danger" : "warning"}`}>{finding.priority}</span>
                  {finding.requires_human_approval && <span className="rnx-orch-tag warning">Approval required</span>}
                  <small>{label(finding.lifecycle)}</small>
                </div>
              </article>
            ))}
          </div>

          <div className="rnx-orch-note">
            <strong>How the agents work together</strong>
            <p>In this demo, specialists run over a shared decision context and the orchestrator consolidates their outputs. This is coordinated multi-agent analysis, not agents passing messages to one another. The final stage creates a human-review requirement; it does not change inventory, purchase orders or promotions.</p>
            <strong>Execution boundaries</strong>
            <ul>
              {result.limitations.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
