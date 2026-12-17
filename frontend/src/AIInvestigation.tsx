import { useEffect, useMemo, useState } from "react";
import { formatUSD } from "./currency";

type Props = { onNavigate: (label: string) => void; onSimulate: (recommendation: any) => void; risk?: any; authToken: string | null };
type AgentFinding = { decision_id?:string; agent_id?:string; agent_name?:string; title?:string; priority?:string; root_cause?:string; business_risk?:string; recommended_action?:string; evidence?:Record<string,unknown>; lifecycle?:string; observations?:string[]; evidence_source?:string };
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
  const [analysisResult,setAnalysisResult]=useState<any>(null);
  const [analysisEvidence,setAnalysisEvidence]=useState<any>(null);
  const [analysisSource,setAnalysisSource]=useState<string>("");

  const raw=risk?.raw??{};
  const sku=String(val(risk,["sku"],val(raw,["sku","product_id"],"—")));
  const product=String(val(risk,["product"],val(raw,["product_name"],"Selected retail item")));
  const riskId=String(val(risk,["id"],"Selected risk"));
  const campaignId=String(val(raw,["campaign_id"],val(risk,["campaign_id"],riskId.startsWith("SIM-CAMP-")?riskId:"")));
  const storeId=String(val(raw,["store_id"],val(risk,["store_id"],"")));
  const campaign=String(val(raw,["campaign_name","promotion_name"],val(risk,["campaign"],"—")));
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
  const scenario=analysisEvidence?.calculated_scenario ?? null;
  const poEvidence=analysisEvidence?.purchase_order_summary ?? null;
  const reconciliation=analysisEvidence?.calculation_reconciliation ?? null;
  const displayStock=analysisEvidence ? scenario?.starting_stock_units : stock;
  const displayShortage=analysisEvidence ? scenario?.stock_shortfall_units : shortage;
  const displayExposure=analysisEvidence ? scenario?.campaign_revenue_at_risk_estimate : exposure;
  const displayCoverage=analysisEvidence
    ? (scenario?.starting_stock_units !== null && scenario?.starting_stock_units !== undefined && scenario?.average_daily_demand_units > 0
        ? Number(scenario.starting_stock_units) / Number(scenario.average_daily_demand_units)
        : null)
    : coverage;
  const canSimulate=Boolean(agentRun) && (
    !campaignId || (
      reconciliation?.status !== "MISMATCH"
      && scenario?.starting_stock_units !== null
      && scenario?.starting_stock_units !== undefined
    )
  );

  const investigationKey = `rn_ai_investigation_v3:${sku}:${storeId}:${campaignId || riskId}`;

  // Restore a completed run for this exact SKU/store/campaign. Visiting this page
  // again never triggers another agent or LLM request.
  useEffect(()=>{
    setAgentLoading(false);
    setAgentError("");
    setFindings([]);
    setAnalysisResult(null);
    setAnalysisEvidence(null);
    setAnalysisSource("");
    setAgentRun(false);
    if (!risk || !sku || sku === "—") return;
    try {
      const saved = sessionStorage.getItem(investigationKey);
      if (!saved) return;
      const cached = JSON.parse(saved);
      setFindings(Array.isArray(cached.findings) ? cached.findings : []);
      setAnalysisResult(cached.ai_investigation ?? null);
      setAnalysisEvidence(cached.evidence ?? null);
      setAnalysisSource(cached.analysis_source ?? "Saved investigation");
      setAgentRun(true);
    } catch { /* Ignore malformed or expired browser cache. */ }
  },[investigationKey, risk, sku]);

  async function runInvestigation(){
    if(!risk || !sku || sku === "—" || !authToken || agentLoading) return;
    setAgentLoading(true);setAgentError("");
    try{
      let findingsRows: AgentFinding[] = [];
      let aiResult: any = null;
      let evidenceResult: any = null;
      let source = "SKU-scoped seven-agent analysis";
      if(campaignId){
        const response=await fetch(`${API_BASE}/api/v1/agents/campaign-investigation/${encodeURIComponent(campaignId)}`,{
          method:"POST",headers:{Authorization:`Bearer ${authToken}`}
        });
        const data=await response.json();
        if(!response.ok)throw new Error(data.detail??`Campaign investigation API returned ${response.status}`);
        findingsRows=(data.agent_findings??[]).map((f:any)=>({
          agent_id:f.agent_id,agent_name:f.agent_name,title:f.agent_name,
          observations:Array.isArray(f.observations)?f.observations:[],
          evidence_source:f.evidence_source, evidence:f.evidence??{}
        }));
        aiResult=data.ai_investigation
          ? {...data.ai_investigation, _execution: data.execution ?? {}}
          : null;
        evidenceResult=data.evidence ? {...data.evidence, evidence_status:data.evidence_status ?? "NOT_REPORTED"} : null;
        source=data.execution?.synthesis_status === "FALLBACK_USED"
          ? "Campaign investigation · specialist evidence with rule-based fallback"
          : `Campaign investigation · ${data.execution?.reasoning_provider??"specialist analysis"}`;
      }else{
        const params=new URLSearchParams({limit:"100",sku});
        if(storeId)params.set("store_id",storeId);
        const response=await fetch(`${API_BASE}/api/v1/agents/analyze?${params.toString()}`,{
          headers:{Authorization:`Bearer ${authToken}`}
        });
        const data=await response.json();
        if(!response.ok)throw new Error(data.detail??`Agent analysis API returned ${response.status}`);
        findingsRows=(data?.agents??[]).flatMap((a:any)=>(a.findings??[]).map((f:any)=>({...f,agent_name:a.agent_name})))
          .filter((f:any)=>String(f.sku??f.product_id??f.evidence?.source_record?.sku??f.evidence?.source_record?.product_id??f.evidence?.sku??"").toLowerCase()===sku.toLowerCase());
        source="SKU-scoped deterministic specialist analysis";
      }
      const saved={findings:findingsRows,ai_investigation:aiResult,evidence:evidenceResult,analysis_source:source,saved_at:new Date().toISOString(),sku,store_id:storeId,campaign_id:campaignId};
      try{sessionStorage.setItem(investigationKey,JSON.stringify(saved));}catch{/* Cache is best-effort; current page state remains available. */}
      setFindings(findingsRows);setAnalysisResult(aiResult);setAnalysisEvidence(evidenceResult);setAnalysisSource(source);setAgentRun(true);
    }catch(e){setAgentError(e instanceof Error?e.message:"Unable to complete the investigation");}
    finally{setAgentLoading(false);}
  }
  const grouped=useMemo(()=>agentNames.map(name=>({name,items:findings.filter(f=>String(f.agent_name??f.agent_id??"").toLowerCase().includes(name.split(" ")[0].toLowerCase()))})),[findings]);
  const bestFinding=useMemo(()=>[...findings].filter(f=>Boolean(f.recommended_action?.trim())).sort((a,b)=>(priorityRank[String(a.priority??"MEDIUM").toUpperCase()]??4)-(priorityRank[String(b.priority??"MEDIUM").toUpperCase()]??4))[0],[findings]);
  const aiRecommendedAction=String(analysisResult?.recommended_action??analysisResult?.final_recommendation??"").trim();
  const remediationPlan=useMemo(()=>{
    if(aiRecommendedAction) return [{step:1,agent_name:"Decision & Orchestration Agent · Claude synthesis",priority:String(analysisResult?.priority??severity),action:aiRecommendedAction,why:String(analysisResult?.root_cause??analysisResult?.reason??cause),business_risk:String(analysisResult?.business_impact??""),evidence:analysisResult??{},requires_human_approval:true}];
    const seen=new Set<string>();
    return [...findings]
      .filter(f=>Boolean(f.recommended_action?.trim()))
      .sort((a,b)=>(priorityRank[String(a.priority??"MEDIUM").toUpperCase()]??4)-(priorityRank[String(b.priority??"MEDIUM").toUpperCase()]??4))
      .filter(f=>{const key=String(f.recommended_action).trim().toLowerCase();if(seen.has(key))return false;seen.add(key);return true;})
      .map((f,index)=>({step:index+1,agent_name:f.agent_name??f.agent_id??"Specialist agent",priority:f.priority??"MEDIUM",action:f.recommended_action,why:f.root_cause??f.business_risk??"See linked source evidence",business_risk:f.business_risk??"",evidence:f.evidence??{},requires_human_approval:true}));
  },[findings,aiRecommendedAction,analysisResult,severity,cause]);
  const openSimulator=()=>{const chosen=bestFinding;onSimulate({id:chosen?.decision_id??riskId,title:risk?.title??chosen?.title??product,recommended_action:aiRecommendedAction||chosen?.recommended_action||recommendation,priority:analysisResult?.priority??chosen?.priority??severity,agent_name:"Seven-Agent Investigation",evidence:raw,findings,ai_investigation:analysisResult,remediation_plan:remediationPlan,sku,store_id:storeId,risk_id:riskId,campaign_id:campaignId,root_cause:analysisResult?.root_cause??cause,source_record:raw,source:"AI_INVESTIGATION"});};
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
    <div className="investigation-heading"><div><div className="investigation-title"><span className={`risk-pill ${severity.toLowerCase()}`}>{severity}</span><h1>Risk Investigation: {risk?.title??product}</h1></div><p><strong>{riskId}</strong> · Affected SKU: <b>{sku}</b> · Campaign / Store: <b>{campaign}</b></p></div><div className="investigation-heading-actions"><button className="secondary-button" onClick={()=>void runInvestigation()} disabled={agentLoading}>{agentLoading?"Running agents…":agentRun?"↻ Re-investigate":"▶ Run 7-Agent Investigation"}</button><button className="primary-button" onClick={openSimulator} disabled={!canSimulate} title={!canSimulate ? "Resolve evidence reconciliation and verify inventory before simulation." : "Open recommendation simulator"}>⚗ &nbsp; Simulate AI Recommendation</button></div></div>
    <div className="investigation-layout"><div className="investigation-main">
      <section className="panel investigation-summary"><div className="investigation-kpis">
        <div><span>{scenario ? "Estimated Campaign Revenue at Risk" : "Source-Record Exposure"}</span><strong className="red-text">{displayExposure === null || displayExposure === undefined ? "Not calculable" : money(Number(displayExposure))}</strong></div>
        <div><span>Validated On-Hand Stock</span><strong>{displayStock === null || displayStock === undefined ? "Not verified" : String(displayStock)}</strong></div>
        <div><span>Calculated Shortfall / Coverage</span><strong>{displayShortage === null || displayShortage === undefined ? "Not calculable" : String(displayShortage)} / {displayCoverage === null || displayCoverage === undefined ? "Not calculable" : String(displayCoverage)}</strong></div>
        <div><span>SKU/Store PO Position</span><strong className="orange-text">{poEvidence ? `${poEvidence.delayed_po_count} delayed POs · ${poEvidence.delayed_outstanding_units} delayed units` : `${supplier} · ${po} · ${eta}`}</strong></div>
      </div><div className="investigation-cause-grid"><div><h3>Root Cause</h3><p>{analysisResult?.root_cause ?? cause}</p></div><div><h3>Supporting Evidence</h3><p>{analysisEvidence ? "Values below use validated SKU/store operational evidence and are reconciled against the campaign-risk source. Missing or conflicting fields are explicitly identified." : "Values below are read from the selected Databricks Demo Gold source record. Missing fields are explicitly shown as not supplied."}</p><button className="text-link" onClick={()=>setShowEvidence(v=>!v)}>{showEvidence?"Hide evidence details":"View evidence details"}</button></div></div>
      {showEvidence&&<div className="evidence-detail"><b>Connected source evidence</b><ul><li>Source: {risk?.source??"Databricks Demo Gold"}</li><li>Product / SKU: {product} · {sku}</li><li>Stock quantity: {String(stock)}</li><li>Shortage quantity: {String(shortage)}</li><li>Coverage: {String(coverage)}</li><li>Purchase order: {po}</li><li>Supplier: {supplier}</li><li>Expected delivery: {eta}</li><li>Source record fields: {Object.keys(raw).join(", ")||"No source record selected"}</li></ul><pre className="evidence-json" style={{marginTop:10,padding:12,maxHeight:280,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere",background:"#fff",border:"1px solid #e2e9ed",borderRadius:8,color:"#334155",fontSize:12,lineHeight:1.55}}>{JSON.stringify(raw,null,2)}</pre></div>}
      </section>
      {analysisEvidence && <section className="panel evidence-reconciliation-panel">
        <div className="agent-panel-heading">
          <div><h2>Evidence & Calculation Reconciliation</h2><p>Validated against the selected campaign SKU and store before AI synthesis.</p></div>
          <span className="consensus-tag">{analysisEvidence.scope_validation?.status === "PASSED" ? "SKU/store scope passed" : "Validation unavailable"}</span>
        </div>
        <div className="investigation-kpis">
          <div><span>Starting Stock</span><strong>{scenario?.starting_stock_units ?? "Not supplied"}</strong></div>
          <div><span>Baseline Demand</span><strong>{scenario?.baseline_demand_units ?? "Not calculable"}</strong></div>
          <div><span>Campaign Units</span><strong>{scenario?.planned_campaign_units ?? "Not supplied"}</strong></div>
          <div><span>Required Stock</span><strong>{scenario?.required_stock_units ?? "Not calculable"}</strong></div>
        </div>
        <div className="investigation-kpis">
          <div><span>Recalculated Projected Stock</span><strong>{scenario?.projected_stock_after_baseline_and_campaign ?? "Not calculable"}</strong></div>
          <div><span>Stock Shortfall</span><strong>{scenario?.stock_shortfall_units ?? "Not calculable"}</strong></div>
          <div><span>Inventory Snapshot</span><strong>{analysisEvidence.scope_validation?.inventory_snapshot_date ?? "Date not supplied"}</strong></div>
          <div><span>Validated Source Rows</span><strong>{`${analysisEvidence.scope_validation?.inventory_rows_validated ?? 0} inv · ${analysisEvidence.scope_validation?.sales_rows_validated ?? 0} sales · ${analysisEvidence.scope_validation?.purchase_order_rows_validated ?? 0} PO`}</strong></div>
        </div>
        {reconciliation?.status === "MISMATCH" && <div className="risk-empty"><b>Source reconciliation required ({(reconciliation.mismatch_fields ?? []).join(", ")}):</b> Gold projected stock {reconciliation.reported_projected_stock_units ?? "not supplied"} vs recalculated {reconciliation.recalculated_projected_stock_units ?? "not calculable"} units; Gold delayed POs {reconciliation.reported_delayed_po_count ?? "not supplied"} vs validated {reconciliation.validated_delayed_po_count ?? "not available"}; Gold delayed units {reconciliation.reported_delayed_po_units ?? "not supplied"} vs validated {reconciliation.validated_delayed_po_units ?? "not available"}. Campaign approval and Simulator handoff remain on hold until reconciled.</div>}
        {scenario && (scenario.starting_stock_units === null || scenario.starting_stock_units === undefined) && <div className="risk-empty"><b>Inventory unavailable:</b> a validated on-hand quantity was not returned for this SKU/store. Simulator handoff remains disabled until inventory is verified.</div>}
        {poEvidence && <p><b>Purchase orders:</b> {poEvidence.rows_returned} records reviewed; {poEvidence.outstanding_po_count} open POs with {poEvidence.outstanding_units} outstanding units; {poEvidence.delayed_po_count} delayed POs with {poEvidence.delayed_outstanding_units} delayed units. Earliest expected delivery: {poEvidence.earliest_expected_delivery_date ?? "Not supplied"}. Open PO quantities are not counted as on-hand stock.</p>}
        <p className="muted">Campaign revenue at risk is an estimate, capped at planned campaign units. Campaign revenue and gross profit assume all planned units sell at the planned discounted price. No demand uplift is assumed.</p>
      </section>}
      <section className="panel agent-investigation-panel">
        <div className="agent-panel-heading">
          <div><h2>Seven-Agent Coordinated Investigation</h2><p>Run once for the selected SKU and campaign. Results are saved for this session and reused when you return.</p></div>
          <span className="consensus-tag">{agentLoading ? "Running agents…" : agentRun ? `${findings.length} agent results saved` : "Investigation not run"}</span>
        </div>
        {agentError && <div className="risk-empty">Could not retrieve agent findings: {agentError}</div>}
        <div className="agent-timeline">
          {agentNames.map((name,index) => {
            const items = grouped[index].items;
            return <article className={`investigation-agent ${expanded.includes(index) ? "expanded" : ""}`} key={name}>
              <span className={`agent-timeline-dot ${index===1 ? "orange" : "teal"}`}/>
              <button className="agent-toggle" onClick={() => toggleAgent(index)} aria-expanded={expanded.includes(index)}>
                <strong>{index+1}. {name}</strong>
                <span>{items.length ? `${items.length} finding${items.length===1 ? "" : "s"}` : agentRun ? "No matching evidence" : "Awaiting investigation"}</span>
                <b>{expanded.includes(index) ? "−" : "+"}</b>
              </button>
              {expanded.includes(index) && <div className="agent-detail">
                {items.length ? items.map((f,i) => <div key={`${f.agent_id}-${f.title}-${i}`}>
                  {f.observations?.length ? <>
                    <b>Evidence reviewed</b>
                    <ul>{f.observations.map((observation,j) => <li key={j}>{observation}</li>)}</ul>
                    {f.evidence_source && <small>Source: {f.evidence_source}</small>}
                  </> : <>
                    <p><b>Finding:</b> {f.root_cause ?? f.title ?? f.business_risk ?? "Finding details not supplied."}</p>
                    <p><b>Recommendation:</b> {f.recommended_action ?? "See the consolidated recommendation."}</p>
                    {f.priority && <p><b>Priority:</b> {f.priority}</p>}
                  </>}
                </div>) : <p>{agentRun ? "No matching evidence was returned by this specialist for the selected SKU." : "Not run yet. Select Run 7-Agent Investigation to analyse the connected evidence."}</p>}
              </div>}
            </article>;
          })}
        </div>
        <div className="consolidated-recommendation">
          <div><span>AI-COORDINATED REMEDIATION PLAN</span>
            <h2>{aiRecommendedAction || bestFinding?.recommended_action || (agentRun ? "No actionable recommendation returned" : "Investigation has not been run")}</h2>
            <p>{analysisResult?.root_cause ?? analysisResult?.business_impact ?? (remediationPlan.length ? `${remediationPlan.length} action(s) consolidated from specialist findings. Human approval is required before execution.` : agentRun ? "No actionable specialist finding was returned. The simulator will not invent a recommendation." : "Run the investigation to generate evidence-based findings and a consolidated recommendation.")}</p>
          </div>
          <button className="primary-button" onClick={openSimulator} disabled={!agentRun}>Simulate AI Recommendation →</button>
        </div>
        {analysisResult?._execution?.synthesis_status === "FALLBACK_USED" && <div className="sim-selection-note">
          <strong>Claude synthesis was incomplete; evidence-based fallback shown</strong>
          <p>{analysisResult?._execution?.synthesis_note ?? analysisResult?.synthesis_note ?? "The specialist evidence is preserved. The recommendation is based on the recorded inventory, demand and purchase-order evidence."}</p>
        </div>}
        {analysisResult && <div className="sim-selection-note">
          <strong>Cross-functional AI assessment</strong>
          {analysisResult.what_happens_if_no_action && <p><b>If no action is taken:</b> {analysisResult.what_happens_if_no_action}</p>}
          {analysisResult.prevention_plan && <p><b>Prevention:</b> {Array.isArray(analysisResult.prevention_plan) ? analysisResult.prevention_plan.join(" · ") : String(analysisResult.prevention_plan)}</p>}
          {analysisResult.alternatives && <p><b>Alternatives considered:</b> {Array.isArray(analysisResult.alternatives) ? analysisResult.alternatives.map((a:any) => typeof a === "string" ? a : (a.action ?? a.name ?? JSON.stringify(a))).join(" · ") : String(analysisResult.alternatives)}</p>}
        </div>}
        {remediationPlan.length > 0 && <div className="remediation-plan-list">{remediationPlan.map(item => <article className="sim-selection-note" key={`${item.step}-${item.agent_name}`}><strong>{item.step}. {item.action}</strong><p><b>Agent:</b> {item.agent_name} · <b>Priority:</b> {item.priority}</p><p><b>Why:</b> {item.why}</p><p><b>Approval:</b> Human validation required before operational execution.</p></article>)}</div>}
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
