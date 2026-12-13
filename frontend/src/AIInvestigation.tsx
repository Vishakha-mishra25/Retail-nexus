import { useEffect, useMemo, useState } from "react";
import { readWorkspaceCache } from "./workspaceDataCache";
import { formatUSD } from "./currency";

type Props = { onNavigate: (label: string) => void; onSimulate: (recommendation: any) => void; risk?: any; authToken: string | null };
type AgentFinding = { decision_id?:string; agent_id?:string; agent_name?:string; title?:string; priority?:string; root_cause?:string; business_risk?:string; recommended_action?:string; evidence?:Record<string,unknown>; lifecycle?:string };
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";
const money = (value:number) => formatUSD(value);
const val=(r:any,keys:string[],fallback="Not supplied")=>{for(const k of keys)if(r?.[k]!==undefined&&r[k]!==null&&r[k]!=="")return r[k];return fallback;};
const agentNames=["Inventory Intelligence Agent","Supply Chain Exception Agent","Revenue & Margin Recovery Agent","Pricing & Markdown Agent","Root-Cause Analysis Agent","Decision & Orchestration Agent","Verification & Learning Agent"];
const priorityRank:Record<string,number>={CRITICAL:0,HIGH:1,MEDIUM:2,LOW:3};
export default function AIInvestigation({ onNavigate, onSimulate, risk, authToken }: Props) {
  const [expanded,setExpanded]=useState<number[]>([]);
  const [question,setQuestion]=useState("");
  const [messages,setMessages]=useState<{role:"user"|"assistant";text:string}[]>([]);
  const [asking,setAsking]=useState(false);
  const [showEvidence,setShowEvidence]=useState(false);
  const [findings,setFindings]=useState<AgentFinding[]>([]);
  const [agentLoading,setAgentLoading]=useState(false);
  const [agentError,setAgentError]=useState("");
  const [agentRun,setAgentRun]=useState(false);
  const [investigationReport,setInvestigationReport]=useState<any>(null);

  const raw=risk?.raw??{};
  const sku=String(val(risk,["sku"],val(raw,["sku","product_id"],"—")));
  const product=String(val(risk,["product"],val(raw,["product_name"],"Selected retail item")));
  const riskId=String(val(risk,["id"],"Selected risk"));
  const campaignId=String(val(raw,["campaign_id"],riskId.startsWith("DEMO-CAMP-")?riskId:""));
  const campaign=String(val(risk,["campaign"],val(raw,["promotion_name","campaign_name"],"—")));
  const severity=String(val(risk,["severity"],"—"));
  const exposure=Number(risk?.exposure??raw?.revenue_exposure??raw?.order_value??0);
  const stock=val(raw,["stock_quantity","available_stock","on_hand_quantity"]);
  const shortage=val(raw,["projected_shortage_units","reorder_gap_units","shortage_quantity","stockout_quantity"],"0");
  const coverage=val(raw,["coverage_days","stock_cover_days","days_of_cover","stock_coverage_percent"]);
  const po=String(val(raw,["po_id","purchase_order_id"],"No open PO"));
  const supplier=String(val(raw,["supplier_name","supplier_id"]));
  const eta=String(val(raw,["next_expected_delivery","expected_delivery_date","expected_date"],"No ETA scheduled"));
  const cause=String(val(risk,["cause"],"The connected source record does not provide a root-cause narrative."));
  const recommendation=String(val(risk,["next"],"Review the source evidence and validate an appropriate operational action."));
  const context=useMemo(()=>({risk_id:riskId,sku,product,campaign,severity,exposure,source_record:raw}),[riskId,sku,product,campaign,severity,exposure,raw]);

  // Persist completed investigations per campaign + SKU. This component unmounts
  // during navigation, so component state alone would discard the report and invite
  // an unnecessary Bedrock rerun when the user returns.
  const investigationCacheKey = `rn_campaign_investigation:${campaignId || riskId}:${sku}`;
  useEffect(() => {
    setAgentLoading(false);
    setAgentError("");
    try {
      const saved = sessionStorage.getItem(investigationCacheKey);
      const cached = saved ? JSON.parse(saved) : null;
      if (cached?.report?.ai_investigation?.recommended_action) {
        setFindings(Array.isArray(cached.findings) ? cached.findings : []);
        setInvestigationReport(cached.report);
        setAgentRun(true);
      } else {
        setFindings([]);
        setInvestigationReport(null);
        setAgentRun(false);
      }
    } catch {
      setFindings([]);
      setInvestigationReport(null);
      setAgentRun(false);
    }
  }, [investigationCacheKey]);

  async function runInvestigation() {
    if (!risk || !sku || sku === "—" || !authToken || agentLoading) return;
    if (!campaignId) {
      setAgentError("Select a campaign-linked risk to run the Claude campaign investigation.");
      return;
    }
    setAgentLoading(true);
    setAgentError("");
    // Keep the previous successful report visible while an explicitly requested
    // refresh runs. A failed refresh must not erase the last good investigation.
    try {
      const response = await fetch(`${API_BASE}/api/v1/agents/campaign/${encodeURIComponent(campaignId)}/investigate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail ?? `Campaign investigation API returned ${response.status}`);
      const report = data.ai_investigation ?? {};
      if (!report.recommended_action || report.parse_warning || report.raw_analysis) {
        throw new Error("Claude did not return a structured final recommendation. Please retry after checking the Bedrock response.");
      }
      const rows = (data.agent_findings ?? []).map((f: any) => ({
        agent_id: f.agent_id,
        agent_name: f.agent_name,
        decision_id: `${campaignId}-${f.agent_id}`,
        title: f.agent_name,
        priority: f.priority ?? report.priority ?? "REVIEW",
        root_cause: (f.observations ?? []).join(" "),
        business_risk: "See Claude's cross-functional investigation.",
        recommended_action: f.agent_id === "DECISION_ORCHESTRATION" ? report.recommended_action : "",
        evidence: { source: f.evidence_source, observations: f.observations }
      }));
      setFindings(rows);
      setInvestigationReport(data);
      setAgentRun(true);
      try {
        sessionStorage.setItem(investigationCacheKey, JSON.stringify({ findings: rows, report: data, savedAt: new Date().toISOString() }));
      } catch { /* session cache is best-effort; current view remains usable */ }
    } catch (e) {
      // Preserve any prior successful result if a manual refresh fails.
      setAgentError(e instanceof Error ? e.message : "Unable to run investigation");
    } finally {
      setAgentLoading(false);
    }
  }
  const grouped=useMemo(()=>agentNames.map(name=>({name,items:findings.filter(f=>String(f.agent_name??f.agent_id??"").toLowerCase().includes(name.split(" ")[0].toLowerCase()))})),[findings]);
  const bestFinding=useMemo(()=>[...findings].filter(f=>Boolean(f.recommended_action?.trim())).sort((a,b)=>(priorityRank[String(a.priority??"MEDIUM").toUpperCase()]??4)-(priorityRank[String(b.priority??"MEDIUM").toUpperCase()]??4))[0],[findings]);
  const remediationPlan=useMemo(()=>{
    const seen=new Set<string>();
    return [...findings]
      .filter(f=>Boolean(f.recommended_action?.trim()))
      .sort((a,b)=>(priorityRank[String(a.priority??"MEDIUM").toUpperCase()]??4)-(priorityRank[String(b.priority??"MEDIUM").toUpperCase()]??4))
      .filter(f=>{const key=String(f.recommended_action).trim().toLowerCase();if(seen.has(key))return false;seen.add(key);return true;})
      .map((f,index)=>({step:index+1,agent_name:f.agent_name??f.agent_id??"Specialist agent",priority:f.priority??"MEDIUM",action:f.recommended_action,why:f.root_cause??f.business_risk??"See linked source evidence",business_risk:f.business_risk??"",evidence:f.evidence??{},requires_human_approval:true}));
  },[findings]);
  const openSimulator=()=>{const chosen=bestFinding;const ai=investigationReport?.ai_investigation??{};onSimulate({id:campaignId||chosen?.decision_id||riskId,title:risk?.title??chosen?.title??product,recommended_action:ai.recommended_action??"",priority:chosen?.priority??severity,agent_name:"Seven-Agent + Claude Campaign Investigation",evidence:investigationReport?.evidence??raw,findings,ai_investigation:ai,remediation_plan:ai.recommended_action ? [
      {step:1,agent_name:"Claude Cross-Functional Investigation",priority:ai.priority??severity,action:ai.recommended_action,why:ai.recommendation_rationale??"Recommended after evaluating the campaign evidence.",requires_human_approval:true},
      ...(Array.isArray(ai.alternative_actions)?ai.alternative_actions.map((item:any,index:number)=>({step:index+2,agent_name:"Claude — alternative considered",priority:"ALTERNATIVE",action:typeof item==="string"?item:(item.action??"Alternative action"),why:typeof item==="string"?"Alternative considered by Claude":(item.trade_off??item.reason??""),requires_human_approval:true})):[])
    ]:[],sku,store_id:val(raw,["store_id"],risk?.store_id??""),risk_id:riskId,campaign_id:campaignId,root_cause:ai.executive_summary??cause,source_record:raw,source:"AI_INVESTIGATION"});};
  const toggleAgent=(i:number)=>setExpanded(current=>current.includes(i)?current.filter(x=>x!==i):[...current,i]);
  const prompt=`Explain the ${severity.toLowerCase()} risk for ${sku} using the connected source evidence.`;
  async function askCopilot(text=question){
    const clean=text.trim();if(!clean||asking)return;
    setMessages(current=>[...current,{role:"user",text:clean}]);setQuestion("");setAsking(true);
    try{const response=await fetch(`${API_BASE}/api/v1/copilot/ask`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${authToken??""}`},body:JSON.stringify({question:clean,context})});if(!response.ok)throw new Error(`Copilot returned ${response.status}`);const data=await response.json();const answer=data.answer??data.response??data.message??"The Copilot returned no answer.";setMessages(current=>[...current,{role:"assistant",text:String(answer)}]);}
    catch(e){setMessages(current=>[...current,{role:"assistant",text:`Copilot service is unavailable: ${e instanceof Error?e.message:"request failed"}. Check the FastAPI service and endpoint.`}]);}
    finally{setAsking(false);}
  }
  if(!risk){
    return <div className="investigation-page">
      <div className="investigation-back"><button onClick={()=>onNavigate("Promotion Risk Centre")}>← Back to Promotion Risk Centre</button></div>
      <section className="panel empty-state">
        <h2>Select a risk to investigate</h2>
        <p>Open Promotion Risk Centre, select a specific inventory or purchase-order risk, then choose “Open 7-Agent Investigation”. The selected SKU and source evidence will be carried into this page.</p>
        <button className="primary-button" onClick={()=>onNavigate("Promotion Risk Centre")}>Open Promotion Risk Centre →</button>
      </section>
    </div>;
  }
  return <div className="investigation-page">
    <div className="investigation-back"><button onClick={()=>onNavigate("Promotion Risk Centre")}>← Back to Promotion Risk Centre</button></div>
    <div className="investigation-heading"><div><div className="investigation-title"><span className={`risk-pill ${severity.toLowerCase()}`}>{severity}</span><h1>Risk Investigation: {risk?.title??product}</h1></div><p><strong>{riskId}</strong> · Affected SKU: <b>{sku}</b> · Campaign / Store: <b>{campaign}</b></p></div><button className="primary-button" onClick={openSimulator}>⚗ &nbsp; Simulate AI Recommendation</button></div>
    <div className="investigation-layout"><div className="investigation-main">
      <section className="panel investigation-summary"><div className="investigation-kpis">
        <div><span>Potential Exposure</span><strong className="red-text">{money(exposure)}</strong></div>
        <div><span>On-Hand Stock</span><strong>{String(stock)}</strong></div>
        <div><span>Shortage / Coverage</span><strong>{String(shortage)} / {String(coverage)}</strong></div>
        <div><span>Supplier / PO ETA</span><strong className="orange-text">{supplier} · {po} · {eta}</strong></div>
      </div><div className="investigation-cause-grid"><div><h3>Initial risk signal</h3><p>{cause}</p><p>Run the AI investigation to receive the cross-functional root-cause analysis and recommended corrective action.</p></div></div>
      </section>
      {agentError && <section className="panel risk-empty"><b>Investigation could not be completed</b><p>{agentError}</p><button className="primary-button" onClick={runInvestigation} disabled={agentLoading}>Retry AI Investigation</button></section>}
      {investigationReport?.ai_investigation && <section className="panel investigation-summary">
        <div className="agent-panel-heading"><div><h2>AI Investigation Findings</h2><p>Claude · {investigationReport.execution?.model ?? "Bedrock model"} · {investigationReport.run_id}</p></div><span className="consensus-tag">CLAUDE ANALYSIS</span></div>
        <div className="investigation-cause-grid">
          <div><h3>Why is this happening?</h3><ul>{(investigationReport.ai_investigation.why_it_is_happening ?? []).map((item:any,i:number)=><li key={i}>{typeof item==="string"?item:item.factor ? <><b>{item.factor}:</b> {item.detail ?? item.explanation ?? JSON.stringify(item)}</> : JSON.stringify(item)}</li>)}</ul></div>
          <div><h3>What happens if we do nothing?</h3><p>{investigationReport.ai_investigation.what_happens_if_no_action ?? "Not established from available evidence."}</p></div>
        </div>
        <h3>Recommended solution</h3><div className="consolidated-recommendation"><div><h2>{investigationReport.ai_investigation.recommended_action}</h2><p>{investigationReport.ai_investigation.recommendation_rationale ?? investigationReport.ai_investigation.why_this_action ?? "Review the action rationale and dependencies below."}</p></div><button className="primary-button" onClick={openSimulator}>Simulate this recommendation →</button></div>
        <h3>Other actions considered</h3><ul>{(investigationReport.ai_investigation.alternative_actions ?? []).map((item:any,i:number)=><li key={i}>{typeof item==="string"?item:item.action ? <><b>{item.action}:</b> {item.trade_off ?? item.reason ?? item.impact ?? ""}</> : JSON.stringify(item)}</li>)}</ul>
        <h3>Prevention steps</h3><ol>{(investigationReport.ai_investigation.prevention_plan ?? []).map((item:any,i:number)=><li key={i}>{typeof item==="string"?item:item.action ? <><b>{item.action}</b> {item.owner ? `— ${item.owner}` : ""} {item.timing ? `(${item.timing})` : ""}</> : JSON.stringify(item)}</li>)}</ol>
        {(investigationReport.ai_investigation.missing_information ?? []).length>0 && <><h3>Checks required before approval</h3><ul>{investigationReport.ai_investigation.missing_information.map((item:any,i:number)=><li key={i}>{typeof item==="string"?item:JSON.stringify(item)}</li>)}</ul></>}
        <p><b>Approval:</b> Human approval is required. No operational changes are executed automatically.</p>
      </section>}
      <section className="panel agent-investigation-panel"><div className="agent-panel-heading"><div><h2>Seven-Agent Coordinated Investigation</h2><p>Specialist checks run only when you explicitly start an investigation.</p></div><span className="consensus-tag">{agentLoading?"Investigating…":agentRun?`${findings.length} specialist findings`:"Not run"}</span></div>
        <button className="primary-button" onClick={runInvestigation} disabled={agentLoading || !campaignId}>{agentLoading?"Claude and specialist agents are investigating…":agentRun?"Run investigation again":"Run AI Investigation"}</button>
        {!campaignId && <p>Select a campaign from Campaign Calendar or Promotion Risk Centre to run a campaign-scoped investigation.</p>}
        {agentError&&<div className="risk-empty">Could not retrieve agent findings: {agentError}</div>}
        <div className="agent-timeline">{agentNames.map((name,index)=>{const items=grouped[index].items;return <article className={`investigation-agent ${expanded.includes(index)?"expanded":""}`} key={name}><span className={`agent-timeline-dot ${index===1?"orange":"teal"}`}/><button className="agent-toggle" onClick={()=>toggleAgent(index)} aria-expanded={expanded.includes(index)}><strong>{index+1}. {name}</strong><span>{items.length?`${items.length} live finding${items.length===1?"":"s"}`:"No matching finding returned"}</span><b>{expanded.includes(index)?"−":"+"}</b></button>{expanded.includes(index)&&<div className="agent-detail">{items.length?items.map((f,i)=><div key={`${f.agent_id}-${f.title}-${i}`}><p><b>Finding:</b> {f.root_cause??f.title??f.business_risk??"Finding details not supplied."}</p><p><b>Recommendation:</b> {f.recommended_action??"No recommended action supplied."}</p>{f.priority&&<p><b>Priority:</b> {f.priority}</p>}</div>):<p>No finding from this specialist was returned by the current API response.</p>}</div>}</article>;})}</div>
        <div className="consolidated-recommendation"><div><span>AI-COORDINATED REMEDIATION PLAN</span><h2>{investigationReport?.ai_investigation?.recommended_action??"Run AI Investigation to receive a recommendation"}</h2><p>{investigationReport?.ai_investigation?.recommendation_rationale ?? (agentRun ? "Review the Claude recommendation and its evidence before simulating." : "No investigation has run yet. Starting the investigation is an explicit action and will call Claude.")}</p></div><button className="primary-button" onClick={openSimulator} disabled={!investigationReport?.ai_investigation?.recommended_action}>Simulate AI Recommendation →</button></div>
        {remediationPlan.length>0&&<div className="remediation-plan-list">{remediationPlan.map(item=><article className="sim-selection-note" key={`${item.step}-${item.agent_name}`}><strong>{item.step}. {item.action}</strong><p><b>Agent:</b> {item.agent_name} · <b>Priority:</b> {item.priority}</p><p><b>Why:</b> {item.why}</p><p><b>Approval:</b> Human validation required before operational execution.</p></article>)}</div>}
      </section>
    </div>
    <aside className="panel investigation-copilot"><div className="copilot-heading"><h2>✦ Contextual AI Copilot</h2><span>{sku}</span></div><div className="copilot-context"><small>INVESTIGATION CONTEXT</small><p>{risk?.category??"Retail risk"} · {campaign} · {riskId}</p></div>
      <div className="copilot-messages">{messages.length===0?<><div className="copilot-suggestion"><small>Suggested question</small><button onClick={()=>askCopilot(prompt)}>{prompt}</button></div><div className="copilot-answer"><b>Selected risk summary</b><p>{cause}</p><small>Context supplied from selected Demo Gold record</small></div></>:messages.map((m,i)=><div className={m.role==="user"?"copilot-user-message":"copilot-answer"} key={i}><b>{m.role==="user"?"You asked":"Retail Nexus Copilot"}</b><p>{m.text}</p></div>)}{asking&&<div className="copilot-answer"><p>Analyzing connected evidence…</p></div>}</div>
      <div className="copilot-followups"><small>Suggested follow-ups</small><button onClick={()=>askCopilot(`What operational action should we take for ${sku}?`)}>→ What action should we take for this SKU?</button><button onClick={()=>askCopilot(`What evidence supports the ${severity.toLowerCase()} classification for ${riskId}?`)}>→ Explain the risk classification</button></div>
      <form className="copilot-input" onSubmit={e=>{e.preventDefault();void askCopilot();}}><input value={question} onChange={e=>setQuestion(e.target.value)} placeholder={`Ask about ${sku} or this risk…`}/><button type="submit" disabled={!question.trim()||asking}>{asking?"…":"Ask"}</button></form><div className="copilot-disclaimer">Copilot responses depend on backend availability and connected data.</div>
    </aside></div>
    <div className="investigation-footnote">Investigation context is sourced from the selected Demo Gold record. Agent findings and Copilot responses are retrieved from their APIs.</div>
  </div>;
}
