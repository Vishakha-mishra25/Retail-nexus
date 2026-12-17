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
  const [analysisSource,setAnalysisSource]=useState<string>("");
  const [validatedInventory,setValidatedInventory]=useState<any>(null);
  const [investigationEvidence,setInvestigationEvidence]=useState<any>(null);

  const raw=risk?.raw??{};
  const sku=String(val(risk,["sku"],val(raw,["sku","product_id"],"—")));
  const product=String(val(risk,["product"],val(raw,["product_name"],"Selected retail item")));
  const riskId=String(val(risk,["id"],"Selected risk"));
  const campaignId=String(val(raw,["campaign_id"],val(risk,["campaign_id"],riskId.startsWith("SIM-CAMP-")?riskId:"")));
  const storeId=String(val(raw,["store_id"],val(risk,["store_id"],"")));
  const campaign=String(val(raw,["campaign_name","promotion_name"],val(risk,["campaign"],"—")));
  const severity=String(val(risk,["severity"],"—"));
  const stock=val(raw,["stock_quantity","available_stock","on_hand_quantity"]);
  const campaignScenario=investigationEvidence?.calculated_scenario ?? {};
  const shortage=val(raw,["projected_shortage_units","reorder_gap_units","shortage_quantity","stockout_quantity"],"0");
  // Campaign exposure is the revenue value of the calculated unfulfilled units,
  // not the generic severity-weighted estimate used in the risk register.
  // Source prices are stored in INR; formatUSD converts them using currency.ts.
  const shortageUnits=Number(shortage);
  const sellingPrice=Number(raw?.selling_price);
  const discountPct=Number(raw?.planned_discount_pct);
  const hasCampaignExposure=Number.isFinite(shortageUnits) && shortageUnits>0 &&
    Number.isFinite(sellingPrice) && sellingPrice>0 &&
    Number.isFinite(discountPct) && discountPct>=0 && discountPct<100;
  const exposure=hasCampaignExposure
    ? shortageUnits*sellingPrice*(1-discountPct/100)
    : Number(risk?.exposure??raw?.revenue_exposure??raw?.order_value??0);
  const exposureBasis=hasCampaignExposure
    ? `${shortageUnits.toLocaleString("en-US")} unfulfilled units × ${discountPct}% campaign discount price`
    : "Based on the selected risk record";
  const coverage=val(raw,["coverage_days","stock_cover_days","days_of_cover","stock_coverage_percent"]);
  // Prefer the validated SKU/store PO evidence returned by the investigation API.
  // Before an investigation runs, do not infer "No open PO" from a Gold risk row
  // that may simply omit purchase-order fields.
  const poSummary=investigationEvidence?.purchase_order_summary ?? {};
  const poExamples:any[]=Array.isArray(poSummary.outstanding_po_examples)?poSummary.outstanding_po_examples:[];
  const poIds=[...new Set(poExamples.map((row:any)=>val(row,["po_id","purchase_order_id"],"")).filter(Boolean).map(String))];
  const poSuppliers=[...new Set([...(Array.isArray(poSummary.supplier_names)?poSummary.supplier_names:[]),...poExamples.map((row:any)=>val(row,["supplier","supplier_name","supplier_id"],""))].filter(Boolean).map(String))];
  const outstandingPoCount=Number(poSummary.outstanding_po_count ?? 0);
  const poRowsReturned=Number(poSummary.rows_returned ?? 0);
  const outstandingPoUnits=Number(poSummary.outstanding_units ?? 0);
  const po=poIds.length?poIds.slice(0,2).join(", ")+(poIds.length>2?` +${poIds.length-2} more`:""):
    outstandingPoCount>0?`${outstandingPoCount} outstanding PO${outstandingPoCount===1?"":"s"}`:
    poRowsReturned>0?"No outstanding PO":String(val(raw,["po_id","purchase_order_id"],agentRun?"PO evidence unavailable":"Run investigation to verify"));
  const supplier=poSuppliers.length?poSuppliers.join(", "):outstandingPoCount>0?"Supplier not supplied":
    poRowsReturned>0?"—":String(val(raw,["supplier_name","supplier_id"],agentRun?"Supplier data unavailable":"Awaiting investigation"));
  const exampleEta=val(poExamples[0],["expected_delivery_date","expected_date","delivery_date"],"");
  const eta=String(poSummary.earliest_expected_delivery_date||exampleEta||val(raw,["next_expected_delivery","expected_delivery_date","expected_date"],agentRun?(outstandingPoCount>0?"ETA not supplied":"No pending delivery"):"Run investigation to verify"));
  const poStatus=outstandingPoCount>0?`${outstandingPoUnits.toLocaleString("en-IN")} units outstanding · ${Number(poSummary.delayed_po_count??0)>0?`${Number(poSummary.delayed_po_count)} delayed`:"open PO"}`:
    poRowsReturned>0?"No outstanding PO units":"PO status not yet verified";
  const cause=String(val(risk,["cause"],"The connected source record does not provide a root-cause narrative."));
  const recommendation=String(val(risk,["next"],"Review the source evidence and validate an appropriate operational action."));
  const context=useMemo(()=>({risk_id:riskId,sku,product,campaign,severity,exposure,source_record:raw}),[riskId,sku,product,campaign,severity,exposure,raw]);

  const sessionFingerprint = useMemo(() => {
    let hash = 0;
    for (let i = 0; i < (authToken ?? "").length; i++) {
      hash = ((hash << 5) - hash + (authToken ?? "").charCodeAt(i)) | 0;
    }
    return (hash >>> 0).toString(36);
  }, [authToken]);
  const investigationKey = `rn_ai_investigation_v6:${sessionFingerprint}:${sku}:${storeId}:${campaignId || riskId}`;
  const displayedStock = campaignId
    ? (validatedInventory?.stock_quantity ?? "Re-investigate to refresh")
    : stock;
  const displayedCoverage = campaignId
    ? (validatedInventory?.coverage_days ?? coverage)
    : coverage;

  // Restore a completed run for this exact SKU/store/campaign. Visiting this page
  // again never triggers another agent or LLM request.
  useEffect(()=>{
    setAgentLoading(false);
    setAgentError("");
    setFindings([]);
    setAnalysisResult(null);
    setAnalysisSource("");
    setValidatedInventory(null);
    setInvestigationEvidence(null);
    setAgentRun(false);
    if (!risk || !sku || sku === "—" || !authToken) return;
    try {
      const saved = sessionStorage.getItem(investigationKey);
      if (!saved) return;
      const cached = JSON.parse(saved);
      setFindings(Array.isArray(cached.findings) ? cached.findings : []);
      setAnalysisResult(cached.ai_investigation ?? null);
      setAnalysisSource(cached.analysis_source ?? "Saved investigation");
      setValidatedInventory(cached.validated_inventory ?? null);
      setInvestigationEvidence(cached.investigation_evidence ?? null);
      setAgentRun(true);
    } catch { /* Ignore malformed or expired browser cache. */ }
  },[investigationKey, risk, sku, authToken]);

  async function runInvestigation(){
    if(!risk || !sku || sku === "—" || !authToken || agentLoading) return;
    setAgentLoading(true);setAgentError("");
    try{
      let findingsRows: AgentFinding[] = [];
      let aiResult: any = null;
      let inventoryEvidence: any = null;
      let campaignEvidence: any = null;
      let source = "SKU-scoped seven-agent analysis";
      if(campaignId){
        const response=await fetch(`${API_BASE}/api/v1/agents/campaign-investigation/${encodeURIComponent(campaignId)}`,{
          method:"POST",headers:{Authorization:`Bearer ${authToken}`}
        });
        const data=await response.json();
        if(!response.ok)throw new Error(data.detail??`Campaign investigation API returned ${response.status}`);
        campaignEvidence = data.evidence ?? null;
        inventoryEvidence = data.evidence?.inventory ?? null;
        findingsRows=(data.agent_findings??[]).map((f:any)=>({
          agent_id:f.agent_id,agent_name:f.agent_name,title:f.agent_name,
          observations:Array.isArray(f.observations)?f.observations:[],
          evidence_source:f.evidence_source, evidence:f.evidence??{}
        }));
        aiResult=data.ai_investigation
          ? {...data.ai_investigation, _execution: data.execution ?? {}}
          : null;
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
      const saved={findings:findingsRows,ai_investigation:aiResult,validated_inventory:inventoryEvidence,investigation_evidence:campaignEvidence,analysis_source:source,saved_at:new Date().toISOString(),sku,store_id:storeId,campaign_id:campaignId};
      try{sessionStorage.setItem(investigationKey,JSON.stringify(saved));}catch{/* Cache is best-effort; current page state remains available. */}
      setFindings(findingsRows);setAnalysisResult(aiResult);setAnalysisSource(source);setValidatedInventory(inventoryEvidence);setInvestigationEvidence(campaignEvidence);setAgentRun(true);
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
  const openSimulator=()=>{const chosen=bestFinding;onSimulate({id:chosen?.decision_id??riskId,title:risk?.title??chosen?.title??product,recommended_action:aiRecommendedAction||chosen?.recommended_action||recommendation,priority:analysisResult?.priority??chosen?.priority??severity,agent_name:"Seven-Agent Investigation",evidence:raw,investigation_evidence:investigationEvidence,findings,ai_investigation:analysisResult,remediation_plan:remediationPlan,sku,store_id:storeId,risk_id:riskId,campaign_id:campaignId,root_cause:analysisResult?.root_cause??cause,source_record:raw,source:"AI_INVESTIGATION"});};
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
    <div className="investigation-heading"><div><div className="investigation-title"><span className={`risk-pill ${severity.toLowerCase()}`}>{severity}</span><h1>Risk Investigation: {risk?.title??product}</h1></div><p><strong>{riskId}</strong> · Affected SKU: <b>{sku}</b> · Campaign / Store: <b>{campaign}</b></p></div><div className="investigation-heading-actions"><button className="secondary-button" onClick={()=>void runInvestigation()} disabled={agentLoading || !authToken}>{agentLoading?"Running agents…":agentRun?"↻ Re-investigate":"▶ Run 7-Agent Investigation"}</button><button className="primary-button" onClick={openSimulator} disabled={!agentRun}>⚗ &nbsp; Simulate AI Recommendation</button></div></div>
    <div className="investigation-layout"><div className="investigation-main">
      <section className="panel investigation-summary"><div className="investigation-kpis">
        <div><span>Potential Campaign Revenue at Risk</span><strong className="red-text">{money(exposure)}</strong><small>{exposureBasis}</small></div>
        <div><span>On-Hand Stock</span><strong>{String(displayedStock)}</strong></div>
        <div><span>Shortage / Coverage</span><strong>{String(shortage)} / {String(displayedCoverage)}</strong></div>
        <div><span>Supplier / PO ETA</span><strong className="orange-text">{supplier} · {po} · {eta}</strong><small>{poStatus}</small></div>
      </div><div className="investigation-cause-grid"><div><h3>Root Cause</h3><p>{cause}</p></div><div><h3>Supporting Evidence</h3><p>Values below are read from the selected Databricks Demo Gold source record. Missing fields are explicitly shown as not supplied.</p><button className="text-link" onClick={()=>setShowEvidence(v=>!v)}>{showEvidence?"Hide evidence details":"View evidence details"}</button></div></div>
      {showEvidence&&<div className="evidence-detail"><b>Connected source evidence</b><ul><li>Source: {risk?.source??"Databricks Demo Gold"}</li><li>Product / SKU: {product} · {sku}</li><li>Stock quantity used by investigation: {String(validatedInventory?.stock_quantity ?? stock)}</li><li>Shortage quantity: {String(shortage)}</li><li>Coverage: {String(coverage)}</li><li>Purchase order: {po}</li><li>Supplier: {supplier}</li><li>Expected delivery: {eta}</li><li>Validated inventory source: {validatedInventory ? "bronze.sim_inventory" : "Not refreshed in this session"}</li><li>Source record fields: {Object.keys(raw).join(", ")||"No source record selected"}</li></ul><pre className="evidence-json" style={{marginTop:10,padding:12,maxHeight:280,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere",background:"#fff",border:"1px solid #e2e9ed",borderRadius:8,color:"#334155",fontSize:12,lineHeight:1.55}}>{JSON.stringify({selected_campaign_record:raw,validated_campaign_evidence:investigationEvidence},null,2)}</pre></div>}
      </section>
      <section className="panel agent-investigation-panel">
        <div className="agent-panel-heading">
          <div><h2>Seven-Agent Coordinated Investigation</h2><p>Run or re-run the investigation for the selected SKU and campaign. The latest successful results are saved for this session.</p></div>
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
        {agentRun && <section className="investigation-action-guide">
          <div className="investigation-action-guide-title"><div><span>OPERATIONAL PLAYBOOK</span><h3>Action checklist — who does what next</h3><p>Follow these steps in order. The campaign stays on hold until stock and delivery evidence are verified and an authorized person approves the launch.</p></div><span className="risk-pill high">APPROVAL REQUIRED</span></div>
          <div className="investigation-action-steps">
            <article><span className="action-step-number">01</span><div><b>Store manager · Verify STORE inventory</b><p>Physically count <strong>{sku} at {storeId}</strong> and reconcile it with the validated Bronze snapshot: <strong>{String(validatedInventory?.stock_quantity ?? campaignScenario?.starting_stock_units ?? stock)} units</strong> as of <strong>{String(validatedInventory?.snapshot_date ?? investigationEvidence?.scope_validation?.inventory_snapshot_date ?? "the latest available snapshot")}</strong>. Record the count before making a transfer or campaign decision.</p></div></article>
            <article><span className="action-step-number">02</span><div><b>Procurement · Resolve the supplier PO</b><p>Contact <strong>{supplier}</strong> about <strong>{po}</strong>. The connected investigation evidence reports <strong>{outstandingPoUnits.toLocaleString("en-IN")} outstanding units</strong> across {outstandingPoCount} open PO(s); recorded earliest ETA: <strong>{eta}</strong>. Confirm whether goods have physically arrived and obtain a revised, committed delivery date. Do not count the {outstandingPoUnits.toLocaleString("en-IN")} outstanding supplier units as available stock until goods receipt is posted. {poRowsReturned===0?"PO rows were not returned in this investigation, so verify the SKU/store PO source before assuming there is no open order.":""}</p></div></article>
            {(() => { const transfer=investigationEvidence?.store_transfer_analysis?.best_feasible_candidate; return transfer ? <article><span className="action-step-number">03</span><div><b>Donor store + logistics · Validate the transfer</b><p>Contact <strong>{transfer.store_id}</strong> to physically verify the same-SKU surplus and reserve up to <strong>{transfer.recommended_transfer_units} units</strong>. The recorded transfer ETA is <strong>{transfer.transfer_eta}</strong>. Confirm donor-store demand, actual available quantity, transport cost, dispatch capacity and manager approval. This is a potential transfer only; do not count it at {storeId} until it is received and scanned into inventory.</p></div></article> : <article><span className="action-step-number">03</span><div><b>Store operations · Check alternate-store availability</b><p>No donor store is currently confirmed as feasible from the returned evidence. Do not promise a transfer. Ask store operations to verify same-SKU stock, donor demand, transport lead time and cost at nearby stores, then re-run the investigation with the updated evidence.</p></div></article>; })()}
            <article><span className="action-step-number">04</span><div><b>Campaign manager · Make the launch decision</b><p>Campaign start: <strong>{String(val(investigationEvidence?.campaign,["planned_start_date","start_date"],val(raw,["planned_start_date","start_date"],"not supplied")))}</strong>; planned campaign quantity: <strong>{String(campaignScenario?.planned_campaign_units ?? val(raw,["planned_quantity","planned_units"],"not supplied"))}</strong> units. Baseline demand during the campaign: <strong>{String(campaignScenario?.baseline_demand_units ?? "not supplied")}</strong> units. Keep approval on hold until the supplier receipt or transfer is physically confirmed. Then refresh stock and recalculate. If the stock still cannot cover baseline demand plus the campaign quantity, reduce the campaign quantity to the verified remainder or postpone the launch.</p></div></article>
            <article><span className="action-step-number">05</span><div><b>After action · Reconcile and re-investigate</b><p>Post the goods receipt or transfer receipt, confirm the updated {storeId} stock snapshot, and click <strong>Re-investigate</strong>. Only approve the campaign after the refreshed calculation shows that available stock covers baseline demand plus the approved campaign quantity. Then use <strong>Simulate AI Recommendation</strong> to review the impact; simulation does not execute the transfer or update inventory.</p></div></article>
          </div>
          <div className="investigation-avoid"><b>Do not do these things</b><ul><li>Do not count outstanding supplier PO units as available stock before receipt.</li><li>Do not count a potential donor-store transfer as {storeId} stock before the goods are received and scanned.</li><li>Do not approve the full campaign quantity while the calculated stock gap remains unresolved.</li><li>Do not dispatch stock or commit to a delivery date without physical verification, logistics confirmation and human approval.</li></ul></div>
        </section>}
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
