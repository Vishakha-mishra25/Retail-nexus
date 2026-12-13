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
  const [expanded,setExpanded]=useState<number[]>([0,1,5]);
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

  useEffect(()=>{
    let cancelled=false;
    const load=async()=>{
      if(!risk || !sku || sku==="—" || !authToken){
        setFindings([]);setAgentRun(false);setAgentError("");setAgentLoading(false);setInvestigationReport(null);
        return;
      }
      setAgentLoading(true);setAgentError("");setInvestigationReport(null);
      try{
        if(campaignId){
          // Campaign investigations are always fresh and campaign-scoped; never use the workspace cache.
          const response=await fetch(`${API_BASE}/api/v1/agents/campaign/${encodeURIComponent(campaignId)}/investigate`,{
            method:"POST",headers:{Authorization:`Bearer ${authToken}`}
          });
          if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.detail??`Campaign investigation API returned ${response.status}`);}
          const data=await response.json();
          const report=data.ai_investigation??{};
          const rows=(data.agent_findings??[]).map((f:any)=>({
            agent_id:f.agent_id,agent_name:f.agent_name,decision_id:`${campaignId}-${f.agent_id}`,
            title:f.agent_name,priority:"MEDIUM",root_cause:(f.observations??[]).join(" "),
            business_risk:"See Claude's cross-functional campaign investigation.",
            recommended_action:f.agent_id==="DECISION_ORCHESTRATION"?(report.recommended_action??""):"",
            evidence:{source:f.evidence_source,observations:f.observations}
          }));
          if(!cancelled){setFindings(rows);setInvestigationReport(data);setAgentRun(true);}
        }else{
          const params=new URLSearchParams({limit:"100",sku});
          const response=await fetch(`${API_BASE}/api/v1/agents/analyze?${params.toString()}`,{headers:{Authorization:`Bearer ${authToken}`}});
          if(!response.ok)throw new Error(`Agent analysis API returned ${response.status}`);
          const data=await response.json();
          const rows=(data?.agents??[]).flatMap((a:any)=>(a.findings??[]).map((f:any)=>({...f,agent_name:a.agent_name})))
            .filter((f:any)=>String(f.product_id??f.sku??f.evidence?.product_id??f.evidence?.sku??"").toLowerCase()===sku.toLowerCase());
          if(!cancelled){setFindings(rows);setAgentRun(true);}
        }
      }catch(e){if(!cancelled){setFindings([]);setAgentError(e instanceof Error?e.message:"Unable to run investigation");}}
      finally{if(!cancelled)setAgentLoading(false);}
    };
    void load();
    return()=>{cancelled=true;};
  },[riskId,sku,campaignId,authToken]);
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
  const openSimulator=()=>{const chosen=bestFinding;const ai=investigationReport?.ai_investigation??{};onSimulate({id:campaignId||chosen?.decision_id||riskId,title:risk?.title??chosen?.title??product,recommended_action:ai.recommended_action??chosen?.recommended_action??recommendation,priority:chosen?.priority??severity,agent_name:"Seven-Agent + Claude Campaign Investigation",evidence:investigationReport?.evidence??raw,findings,ai_investigation:ai,remediation_plan:remediationPlan,sku,store_id:val(raw,["store_id"],risk?.store_id??""),risk_id:riskId,campaign_id:campaignId,root_cause:ai.executive_summary??cause,source_record:raw,source:"AI_INVESTIGATION"});};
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
      </div><div className="investigation-cause-grid"><div><h3>Root Cause</h3><p>{cause}</p></div><div><h3>Supporting Evidence</h3><p>Values below are read from the selected Databricks Demo Gold source record. Missing fields are explicitly shown as not supplied.</p><button className="text-link" onClick={()=>setShowEvidence(v=>!v)}>{showEvidence?"Hide evidence details":"View evidence details"}</button></div></div>
      {showEvidence&&<div className="evidence-detail"><b>Connected source evidence</b><ul><li>Source: {risk?.source??"Databricks Demo Gold"}</li><li>Product / SKU: {product} · {sku}</li><li>Stock quantity: {String(stock)}</li><li>Shortage quantity: {String(shortage)}</li><li>Coverage: {String(coverage)}</li><li>Purchase order: {po}</li><li>Supplier: {supplier}</li><li>Expected delivery: {eta}</li><li>Source record fields: {Object.keys(raw).join(", ")||"No source record selected"}</li></ul><pre className="evidence-json" style={{marginTop:10,padding:12,maxHeight:280,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere",background:"#fff",border:"1px solid #e2e9ed",borderRadius:8,color:"#334155",fontSize:12,lineHeight:1.55}}>{JSON.stringify(raw,null,2)}</pre></div>}
      </section>
      {investigationReport?.ai_investigation&&<section className="panel investigation-summary">
        <div className="agent-panel-heading"><div><h2>Claude's Cross-Functional Investigation</h2><p>Fresh campaign-scoped analysis · {investigationReport.execution?.model??"LLM model"} · {investigationReport.run_id}</p></div><span className="consensus-tag">{investigationReport.execution?.is_mock?"MOCK MODEL":"AI ANALYSIS"}</span></div>
        <h3>Executive summary</h3><p>{investigationReport.ai_investigation.executive_summary??investigationReport.ai_investigation.raw_analysis??"No executive summary returned."}</p>
        <h3>Why this may be happening</h3><ul>{(investigationReport.ai_investigation.why_it_is_happening??[]).map((item:any,i:number)=><li key={i}>{typeof item==="string"?item:JSON.stringify(item)}</li>)}</ul>
        <h3>What happens if no action is taken?</h3><p>{investigationReport.ai_investigation.what_happens_if_no_action??"Not established by the available evidence."}</p>
        <h3>Recommended action</h3><p><b>{investigationReport.ai_investigation.recommended_action??"No action returned"}</b></p>
        <h3>Alternative actions</h3><ul>{(investigationReport.ai_investigation.alternative_actions??[]).map((item:any,i:number)=><li key={i}>{typeof item==="string"?item:JSON.stringify(item)}</li>)}</ul>
        <h3>Prevention plan</h3><ol>{(investigationReport.ai_investigation.prevention_plan??[]).map((item:any,i:number)=><li key={i}>{typeof item==="string"?item:JSON.stringify(item)}</li>)}</ol>
        <h3>Missing information and limitations</h3><ul>{(investigationReport.ai_investigation.missing_information??investigationReport.evidence?.data_limitations??[]).map((item:any,i:number)=><li key={i}>{typeof item==="string"?item:JSON.stringify(item)}</li>)}</ul>
        <p><b>Human approval required:</b> Yes. AI recommendations do not execute operational changes.</p>
      </section>}
      <section className="panel agent-investigation-panel"><div className="agent-panel-heading"><div><h2>Seven-Agent Coordinated Investigation</h2><p>Live findings retrieved from the specialist-agent analysis API for this workspace.</p></div><span className="consensus-tag">{agentLoading?"Loading agents…":agentRun?`${findings.length} findings retrieved`:"Agent service unavailable"}</span></div>
        {agentError&&<div className="risk-empty">Could not retrieve agent findings: {agentError}</div>}
        <div className="agent-timeline">{agentNames.map((name,index)=>{const items=grouped[index].items;return <article className={`investigation-agent ${expanded.includes(index)?"expanded":""}`} key={name}><span className={`agent-timeline-dot ${index===1?"orange":"teal"}`}/><button className="agent-toggle" onClick={()=>toggleAgent(index)} aria-expanded={expanded.includes(index)}><strong>{index+1}. {name}</strong><span>{items.length?`${items.length} live finding${items.length===1?"":"s"}`:"No matching finding returned"}</span><b>{expanded.includes(index)?"−":"+"}</b></button>{expanded.includes(index)&&<div className="agent-detail">{items.length?items.map((f,i)=><div key={`${f.agent_id}-${f.title}-${i}`}><p><b>Finding:</b> {f.root_cause??f.title??f.business_risk??"Finding details not supplied."}</p><p><b>Recommendation:</b> {f.recommended_action??"No recommended action supplied."}</p>{f.priority&&<p><b>Priority:</b> {f.priority}</p>}</div>):<p>No finding from this specialist was returned by the current API response.</p>}</div>}</article>;})}</div>
        <div className="consolidated-recommendation"><div><span>AI-COORDINATED REMEDIATION PLAN</span><h2>{bestFinding?.recommended_action??recommendation}</h2><p>{remediationPlan.length?`${remediationPlan.length} distinct action(s) consolidated from the specialist findings. The first is the highest-priority action; review dependencies and approvals before execution.`:"No actionable specialist finding was returned. The simulator will preserve this limitation rather than inventing a recommendation."}</p></div><button className="primary-button" onClick={openSimulator}>Simulate AI Recommendation →</button></div>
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
