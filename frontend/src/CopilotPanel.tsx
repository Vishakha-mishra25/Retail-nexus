import { FormEvent, useEffect, useState } from "react";
import "./copilot.css";
import MarkdownAnswer from "./MarkdownAnswer";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";

type Evidence = {
  decision_id?: string;
  priority?: string;
  agent_domain?: string;
  title?: string;
  root_cause?: string;
  recommended_action?: string;
};
type ChartPoint = { label: string; value: number };
type Reply = {
  answer: string;
  provider: string;
  model: string;
  is_mock: boolean;
  data_source: string;
  records_retrieved: number;
  retrieved_by_domain?: Record<string, number>;
  dataset_total_records: number;
  evidence: Evidence[];
  charts?: { campaign_status?: ChartPoint[]; decision_priority?: ChartPoint[]; inventory_risk?: ChartPoint[]; purchase_order_status?: ChartPoint[] };
  intent?: string;
  table_record_counts?: Record<string, number>;
  table_read_errors?: Record<string, unknown>;
  guardrails: string[];
};
type ChatMessage = { id: number; role: "user" | "assistant"; text: string; reply?: Reply };

const suggestions = [
  "What should we fix first across the business?",
  "Which inventory risks need immediate action?",
  "What supplier delivery issues should we resolve?",
  "Which promotions could damage our margin?",
];
type Props = { open: boolean; onClose: () => void; onOpen: () => void };

function MiniBarChart({ title, points }: { title: string; points: ChartPoint[] }) {
  if (!points?.length) return null;
  const max = Math.max(1, ...points.map((p) => p.value));
  return <section className="copilot-chart">
    <h4>{title}</h4>
    {points.map((p) => <div className="copilot-bar-row" key={p.label}>
      <span title={p.label}>{p.label}</span>
      <div className="copilot-bar-track"><i style={{ width: `${(p.value / max) * 100}%` }} /></div>
      <b>{p.value}</b>
    </div>)}
  </section>;
}

export default function CopilotPanel({ open, onClose, onOpen }: Props) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [messageId, setMessageId] = useState(0);
  const [error, setError] = useState("");
  const [selectedContext, setSelectedContext] = useState<Record<string, unknown>>({});

  // Agent Control Room can hand a focused investigation question to the
  // global Copilot without duplicating the chat implementation.
  useEffect(() => {
    const handleContextQuestion = (event: Event) => {
      const custom = event as CustomEvent<{ question?: string; context?: string; selectedEvidence?: Record<string, unknown> }>;
      const incoming = custom.detail?.question?.trim();
      if (incoming) {
        setQuestion(incoming);
        setError("");
        setSelectedContext(custom.detail?.selectedEvidence ?? {});
      }
    };
    window.addEventListener("retail-nexus-copilot-open", handleContextQuestion);
    return () => window.removeEventListener("retail-nexus-copilot-open", handleContextQuestion);
  }, []);

  async function ask(value = question) {
    const prompt = value.trim();
    if (!prompt || busy) return;
    const priorConversation = messages.slice(-8).map(({ role, text }) => ({ role, text }));
    const nextId = messageId + 1;
    setMessages((current) => [...current, { id: nextId, role: "user", text: prompt }]);
    setMessageId(nextId);
    setQuestion("");
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${API_BASE}/api/v1/copilot/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: prompt, conversation: priorConversation, context: selectedContext }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail ?? `Copilot returned ${response.status}`);
      const result = payload as Reply;
      setMessages((current) => [...current, {
        id: nextId + 1, role: "assistant", text: result.answer, reply: result,
      }]);
      setMessageId(nextId + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reach Copilot.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) { event.preventDefault(); void ask(); }

  if (!open) return <button className="copilot-launcher" type="button" onClick={onOpen} aria-label="Open Retail AI Copilot" title="Ask Retail AI">
    <span aria-hidden="true">✦</span>
    <span className="copilot-launcher-pulse" aria-hidden="true" />
  </button>;

  return <aside className="copilot-dock" id="retail-copilot" aria-label="Retail AI Copilot">
    <div className="copilot-heading">
      <div><span className="section-kicker">RETAIL NEXUS INTELLIGENCE</span>
        <h2><span className="copilot-spark">✦</span> Retail AI Copilot</h2>
        <p>Ask about risks, decisions and next steps.</p></div>
      <div className="copilot-heading-actions"><span className="copilot-status"><i /> RETAIL WORKSPACE</span>
        <button className="copilot-close" type="button" onClick={onClose} aria-label="Minimize Copilot">−</button></div>
    </div>

    {messages.length === 0 && <div className="copilot-suggestions">
      <span className="copilot-suggestion-label">TRY ASKING</span>
      {suggestions.map((item) => <button type="button" key={item} disabled={busy} onClick={() => void ask(item)}>{item}</button>)}
    </div>}

    <div className="copilot-chat" aria-live="polite">
      {messages.length === 0 && <div className="copilot-welcome">
        <div className="copilot-welcome-mark">✦</div>
        <strong>Your retail decision assistant</strong>
        <p>Ask a question to explore business risks, understand supporting evidence, or decide what to investigate next.</p>
        <span>Answers are grounded in the data returned by your connected services.</span>
      </div>}
      {messages.map((message) => <div className={`copilot-chat-message ${message.role}`} key={message.id}>
        <span className="copilot-message-role">{message.role === "user" ? "YOU" : "RETAIL NEXUS AI"}</span>
        <div className="copilot-message-bubble">
          <div className="copilot-answer"><MarkdownAnswer content={message.text} /></div>
          {message.reply && <>
            <div className="copilot-model-meta">{message.reply.provider} · {message.reply.model}</div>
            {message.reply.charts && <div className="copilot-charts">
              <MiniBarChart title="Campaign status distribution" points={message.reply.charts.campaign_status ?? []} />
              <MiniBarChart title="Decision priority distribution" points={message.reply.charts.decision_priority ?? []} />
              <MiniBarChart title="Inventory risk distribution" points={message.reply.charts.inventory_risk ?? []} />
              <MiniBarChart title="Purchase order status" points={message.reply.charts.purchase_order_status ?? []} />
            </div>}
            <div className="copilot-context-meta">
              <span>{message.reply.records_retrieved} source rows retrieved</span>
              <span>{message.reply.provider} · {message.reply.model}</span>
            </div>
            {message.reply.table_record_counts && <details className="copilot-evidence">
              <summary>Data sources used</summary>
              <div className="copilot-evidence-grid">{Object.entries(message.reply.table_record_counts).map(([name, count]) =>
                <article key={name}><strong>{name.replaceAll("_", " ")}</strong><p>{count} rows retrieved</p></article>)}</div>
              {message.reply.table_read_errors && Object.keys(message.reply.table_read_errors).length > 0 &&
                <p className="copilot-error">Some sources could not be read: {Object.keys(message.reply.table_read_errors).join(", ")}</p>}
            </details>}
            {message.reply.evidence.length > 0 && <details className="copilot-evidence">
              <summary>View {message.reply.evidence.length} supporting decisions</summary>
              <div className="copilot-evidence-grid">{message.reply.evidence.map((item) => <article key={item.decision_id}>
                <div><b>{item.decision_id}</b><span className={`copilot-priority ${(item.priority ?? "").toLowerCase()}`}>{item.priority}</span></div>
                <strong>{item.title}</strong><p>{item.root_cause}</p>
                {item.recommended_action && <small>Suggested: {item.recommended_action}</small>}
              </article>)}</div>
            </details>}
            <div className="copilot-disclaimer"><strong>Decision support.</strong> Recommendations are not executed actions; human approval is required.</div>
          </>}
        </div>
      </div>)}
      {busy && <div className="copilot-thinking">Retail Nexus is retrieving business evidence and analysing your question…</div>}
      <div id="copilot-chat-end" />
    </div>

    <form className="copilot-input-row" onSubmit={submit}>
      <input value={question} onChange={(event) => setQuestion(event.target.value)}
        placeholder="Ask a question or a follow-up..." maxLength={1000} aria-label="Ask Retail Nexus Copilot" />
      <button type="submit" disabled={busy || !question.trim()}>{busy ? "Analysing..." : "Ask Copilot"}<span>→</span></button>
    </form>
    {error && <div className="copilot-error">{error}</div>}
  </aside>;
}
