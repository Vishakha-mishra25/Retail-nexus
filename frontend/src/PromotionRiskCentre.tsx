import { useMemo, useState } from "react";
import { formatUSD } from "./currency";

type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
type RiskRecord = {
  id: string; title: string; sku: string; product: string; campaign: string; category: string;
  severity: Severity; confidence: number | null; exposure: number; cause: string; next: string; status: string;
  source: "Inventory" | "Purchase Order" | "Campaign"; raw: Record<string, any>;
};
type Props = { query: string; onNavigate: (page: string) => void; dashboardData?: any; onSelectRisk?: (risk: RiskRecord) => void };
const severities: ("ALL"|Severity)[] = ["ALL","CRITICAL","HIGH","MEDIUM","LOW"];
const val = (r:Record<string,any>, keys:string[], fallback:string|number="—") => {
  for (const k of keys) if (r?.[k] !== undefined && r?.[k] !== null && r[k] !== "") return r[k];
  return fallback;
};
const num = (v:any) => Number.isFinite(Number(v)) ? Number(v) : 0;
const fmt = (n:number) => formatUSD(n);
const severity = (v:any):Severity => {
  const s=String(v??"LOW").toUpperCase();
  return (["CRITICAL","HIGH","MEDIUM","LOW"].includes(s)?s:"LOW") as Severity;
};
function makeRecords(data:any):RiskRecord[] {
  // Prefer the SKU/store-level simulation evidence. Legacy demo_gold risk
  // tables use a different ID namespace and cannot be searched by sim stores.
  const simInventory = data?.sim_inventory ?? [];
  const simPOs = data?.sim_purchase_orders ?? [];
  if (simInventory.length) {
    const poByPair = new Map<string, any[]>();
    for (const po of simPOs) {
      const key = `${String(po.product_id ?? "").toLowerCase()}|${String(po.store_id ?? "").toLowerCase()}`;
      poByPair.set(key, [...(poByPair.get(key) ?? []), po]);
    }
    const rows: RiskRecord[] = simInventory.map((r:any,i:number) => {
      const sku=String(val(r,["product_id","sku_id","sku"]));
      const store=String(val(r,["store_id","store_code"]));
      const key=`${sku.toLowerCase()}|${store.toLowerCase()}`;
      const pos=poByPair.get(key) ?? [];
      const overdue=pos.reduce((sum:number,po:any)=>sum + (String(po.order_status??"").toUpperCase()==="DELAYED" ? num(po.outstanding_quantity) : 0),0);
      const coverage=num(r.coverage_days);
      const stock=num(r.stock_quantity);
      const reorder=num(r.reorder_level);
      const daily=num(r.avg_daily_units_28d);
      const sev:Severity = coverage<=3 || (overdue>0 && stock<=reorder) ? "CRITICAL" : coverage<=7 ? "HIGH" : coverage<=14 || overdue>0 ? "MEDIUM" : "LOW";
      const shortage=Math.max(0,reorder-stock);
      const price=num(r.selling_price);
      // Inventory exposure includes delayed replenishment value, not only
      // reorder-point shortage (which is commonly zero while stock remains).
      const delayedUnits=Math.min(overdue, Math.max(0, daily*30));
      const exposureUnits=Math.max(shortage, delayedUnits);
      const exposure=exposureUnits*price;
      const delayedPO=pos.find((po:any)=>String(po.order_status??"").toUpperCase()==="DELAYED");
      const cause=`Store: ${store}; on-hand stock: ${stock}; reorder level: ${reorder}; coverage: ${coverage.toFixed(1)} days; avg daily demand: ${daily.toFixed(2)} units; overdue PO quantity: ${overdue}; estimated exposure values up to 30 days of delayed replenishment at selling price.`;
      const next=overdue>0 ? "Confirm delayed supplier ETA and protect store allocation; review replenishment quantity." : shortage>0 ? "Raise replenishment or transfer stock before coverage is exhausted." : "Monitor SKU/store coverage and validate the next replenishment cycle.";
      return {id:`SIM-${sku}-${store}`,title:`${String(val(r,["product_name"],sku))} · store inventory risk`,sku,product:String(val(r,["product_name"],sku)),campaign:store,category:"Inventory / Store Risk",severity:sev,confidence:null,exposure,cause,next,status:"Open",source:"Inventory",raw:{...r,overdue_quantity:overdue,related_purchase_orders:pos,delayed_po:delayedPO}};
    });
    // Delayed PO lines are also independently inspectable risk records.
    for (let i=0;i<simPOs.length;i++) {
      const r=simPOs[i];
      const delayed=String(r.order_status??"").toUpperCase()==="DELAYED" || num(r.delay_days)>0;
      if (!delayed) continue;
      const sku=String(val(r,["product_id","sku_id"]));
      const store=String(val(r,["store_id"]));
      rows.push({id:String(val(r,["po_id","po_line_id"],`SIM-PO-${i+1}`)),title:`${sku} · supplier delivery delay`,sku,product:String(val(r,["product_name","product_id"],sku)),campaign:store,category:"Purchase Order / Supply Chain",severity:num(r.delay_days)>=14?"HIGH":"MEDIUM",confidence:null,exposure:0,cause:`Store: ${store}; supplier: ${val(r,["supplier_name","supplier_id"])}; status: ${val(r,["order_status"])}; delay: ${num(r.delay_days)} days; outstanding: ${num(r.outstanding_quantity)} units; expected: ${val(r,["expected_delivery_date"])}`,next:"Confirm supplier ETA, quantify the outstanding quantity and assess alternate replenishment.",status:String(val(r,["order_status"],"Open")),source:"Purchase Order",raw:r});
    }
    // Campaign risk is a distinct business risk, not an inventory row.
    // Estimate exposed sales using planned campaign units × selling price ×
    // a visible severity-weight assumption; never report a silent $0 merely
    // because on-hand stock is above the reorder point.
    const campaignPlans = data?.marketing_campaign_plan_sim ?? [];
    const campaignRisk = data?.campaign_risk_analysis ?? [];
    const campaignRecs = data?.campaign_recommendations ?? [];
    const inventoryByPair = new Map<string, any>();
    for (const inv of simInventory) {
      inventoryByPair.set(`${String(inv.product_id??"").toLowerCase()}|${String(inv.store_id??"").toLowerCase()}`, inv);
    }
    const recById = new Map<string, any>(campaignRecs.map((x:any)=>[String(x.campaign_id),x]));
    for (const r of campaignRisk) {
      const id=String(r.campaign_id??"");
      const sku=String(r.product_id??"");
      const store=String(r.store_id??"");
      const inv=inventoryByPair.get(`${sku.toLowerCase()}|${store.toLowerCase()}`) ?? {};
      const sev=severity(r.campaign_risk_level);
      const planned=num(r.planned_quantity);
      const price=num(inv.selling_price ?? r.selling_price);
      const riskFactor=sev==="CRITICAL"?0.75:sev==="HIGH"?0.50:sev==="MEDIUM"?0.25:0.10;
      const exposedUnits=Math.max(0,planned*riskFactor);
      const exposure=Math.round(exposedUnits*price);
      const rec=recById.get(id) ?? {};
      const plan=campaignPlans.find((x:any)=>String(x.campaign_id)===id) ?? {};
      const relatedPOs=simPOs.filter((po:any)=>
        String(po.product_id??"").toLowerCase()===sku.toLowerCase() &&
        String(po.store_id??"").toLowerCase()===store.toLowerCase()
      );
      const preferredPO=relatedPOs.find((po:any)=>String(po.order_status??"").toUpperCase()==="OPEN") ?? relatedPOs[0] ?? {};
      rows.push({
        id, title:String(r.campaign_name??plan.campaign_name??`${sku} campaign risk`),
        sku, product:String(inv.product_name??sku), campaign:store,
        category:"Promotion / Campaign Risk", severity:sev, confidence:null,
        exposure, cause:`Campaign: ${r.campaign_name??id}; planned units: ${planned}; on-hand stock: ${num(r.stock_quantity)}; projected stock after campaign: ${num(r.projected_stock_with_campaign)}; overdue PO units: ${num(r.overdue_quantity)}. Estimated revenue exposure uses planned units × selling price × ${Math.round(riskFactor*100)}% severity assumption.`,
        next:String(rec.recommended_action??"Review campaign quantity, stock cover and supplier replenishment before approval."),
        status:String(rec.approval_status??"PENDING_REVIEW"), source:"Campaign",
        raw:{...r,...rec,...plan,...preferredPO,
          po_id:preferredPO.po_id??r.po_id,
          expected_delivery_date:preferredPO.expected_delivery_date??r.next_expected_delivery,
          supplier_id:r.supplier_id??preferredPO.supplier_id,
          supplier_name:r.supplier_name??preferredPO.supplier_name,
          supplier_region:r.supplier_region??preferredPO.supplier_region,
          po_status:preferredPO.order_status??r.po_status??"No open PO",
          selling_price:price,estimated_exposed_units:exposedUnits,risk_factor:riskFactor,
          related_purchase_orders:relatedPOs}
      });
    }
    return rows.sort((a,b)=>["CRITICAL","HIGH","MEDIUM","LOW"].indexOf(a.severity)-["CRITICAL","HIGH","MEDIUM","LOW"].indexOf(b.severity));
  }
  const inventory=(data?.inventory_risks??[]).map((r:any,i:number)=>{
    const sev=severity(val(r,["inventory_risk_level","risk_level","severity"],"LOW"));
    const sku=String(val(r,["sku","product_id"]));
    const store=String(val(r,["store_id","store_code"],""));
    const product=String(val(r,["product_name","product_id","sku"],"Inventory item"));
    const stock=val(r,["stock_quantity","available_stock","on_hand_quantity"]);
    const shortage=val(r,["shortage_quantity","stockout_quantity"],"0");
    const cover=val(r,["stock_coverage_percent","stock_cover_days","days_of_cover"]);
    return {id:String(val(r,["inventory_id","risk_id","id"],`INV-${i+1}`)),title:`${product} inventory risk`,sku,product,campaign:store||String(val(r,["promotion_name","campaign_name"])),category:"Inventory / Stock Risk",severity:sev,confidence:r.model_confidence==null?null:num(r.model_confidence),exposure:num(val(r,["revenue_exposure","estimated_loss","shortage_value"],0)),cause:`Store: ${store||"not supplied"}; on-hand stock: ${stock}; shortage: ${shortage}; coverage: ${cover}`,next:"Review stock position, replenishment and store allocation.",status:String(val(r,["risk_status","status"],"Open")),source:"Inventory" as const,raw:r};
  });
  const pos=(data?.purchase_order_analytics??[]).map((r:any,i:number)=>{
    const sev=severity(val(r,["po_risk_level","delivery_risk","risk_level","severity"],"LOW"));
    const sku=String(val(r,["sku","product_id"]));
    const store=String(val(r,["store_id","destination_store"],""));
    const product=String(val(r,["product_name","product_id","sku"],"Purchase order"));
    const po=String(val(r,["po_id","purchase_order_id"],`PO-${i+1}`));
    return {id:po,title:`${product} · supplier delivery risk`,sku,product,campaign:store,category:"Purchase Order / Supply Chain",severity:sev,confidence:r.model_confidence==null?null:num(r.model_confidence),exposure:num(val(r,["order_value","revenue_exposure"],0)),cause:`Store: ${store||"not supplied"}; supplier: ${val(r,["supplier_name","supplier_id"])}; status: ${val(r,["po_status","status"])}; delay: ${val(r,["delivery_delay_days","delay_days"],0)} days; expected: ${val(r,["expected_delivery_date","expected_date"])}`,next:"Validate supplier ETA and assess replenishment alternatives.",status:String(val(r,["po_status","status"],"Open")),source:"Purchase Order" as const,raw:r};
  });
  return [...inventory,...pos].sort((a,b)=>["CRITICAL","HIGH","MEDIUM","LOW"].indexOf(a.severity)-["CRITICAL","HIGH","MEDIUM","LOW"].indexOf(b.severity));
}
export default function PromotionRiskCentre({ query, onNavigate, dashboardData, onSelectRisk }: Props) {
  const [filter,setFilter]=useState<(typeof severities)[number]>("ALL");
  const [selected,setSelected]=useState<RiskRecord|null>(null);
  const records=useMemo(()=>makeRecords(dashboardData),[dashboardData]);
  const filtered=useMemo(()=>records.filter(r=>(filter==="ALL"||r.severity===filter)&&`${r.id} ${r.title} ${r.sku} ${r.product} ${r.campaign} ${r.category} ${r.status} ${r.raw?.store_id ?? ""} ${r.raw?.supplier_id ?? ""} ${r.raw?.po_id ?? ""}`.toLowerCase().includes(query.toLowerCase())),[records,filter,query]);
  const open=(r:RiskRecord)=>{setSelected(r);onSelectRisk?.(r);};
  return <div className="risk-centre-page">
    <div className="risk-centre-heading"><div><div className="risk-title-line"><h1>Promotion Risk Centre</h1><span>Live · {dashboardData?.data_environment??"Databricks Demo Gold"}</span></div><p>SKU/store inventory and supplier-delay risks derived from connected Databricks records. Select a row to inspect its evidence.</p></div>
      <label className="risk-filter-label"><span className="sr-only">Filter risks by severity</span><select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}>{severities.map(s=><option key={s} value={s}>{s==="ALL"?`All Severities (${records.length})`:s}</option>)}</select></label>
    </div>
    <div className="risk-table-wrap"><table className="risk-register"><thead><tr><th>Risk Title</th><th>Product / SKU</th><th>Campaign / Store</th><th>Risk Category</th><th>Severity</th><th>Confidence</th><th>Rev. Exposure</th><th>Root Cause Summary</th><th>Recommended Next Step</th><th>Status</th></tr></thead>
      <tbody>{filtered.map(r=><tr key={`${r.source}-${r.id}`} onClick={()=>open(r)} tabIndex={0} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open(r);}}} aria-label={`Open risk details for ${r.title}`}>
        <td><strong>{r.title}</strong><small>{r.id}</small></td><td><code>{r.sku}</code><span>{r.product}</span></td><td>{r.campaign}</td><td>{r.category}</td><td><span className={`risk-pill ${r.severity.toLowerCase()}`}>{r.severity}</span></td><td>{r.confidence===null?"—":`${r.confidence}%`}</td><td className={`exposure ${r.severity.toLowerCase()}`}>{fmt(r.exposure)}</td><td>{r.cause}</td><td className="next-step">{r.next}</td><td><span className={`risk-status ${r.status.toLowerCase().replaceAll(" ","-")}`}>{r.status}</span></td>
      </tr>)}</tbody></table>
      {filtered.length===0&&<div className="risk-empty">{dashboardData?"No connected risks match your search and severity filter.":"Waiting for connected Demo Gold risk data."}</div>}
    </div>
    {selected&&<div className="risk-drawer-backdrop" onClick={()=>setSelected(null)}><section className="risk-drawer" onClick={e=>e.stopPropagation()} aria-label="Risk details">
      <button className="risk-drawer-close" onClick={()=>setSelected(null)} aria-label="Close details">×</button><span className={`risk-pill ${selected.severity.toLowerCase()}`}>{selected.severity} · {selected.id}</span><h2>{selected.title}</h2><p className="drawer-subtitle">{selected.sku} · {selected.product} · {selected.campaign}</p>
      <div className="drawer-stats"><div><small>Revenue / order exposure</small><strong>{fmt(selected.exposure)}</strong></div><div><small>Model confidence</small><strong>{selected.confidence===null?"Not supplied":`${selected.confidence}%`}</strong></div></div>
      <h3>Root cause summary</h3><p>{selected.cause}</p><h3>Recommended next step</h3><p>{selected.next}</p><div className="drawer-note">Evidence is mapped from the connected Databricks {selected.source==="Campaign"?"campaign-risk and recommendation":selected.source==="Inventory"?"inventory-risk":"purchase-order"} record. Revenue exposure is an estimate based on available units, selling price and the displayed severity assumption. Agent-level analysis is available in AI Investigations.</div>
      <button className="primary-button" onClick={()=>{onSelectRisk?.(selected);onNavigate("AI Investigations");}}>Open 7-Agent Investigation →</button>
    </section></div>}
  </div>;
}
