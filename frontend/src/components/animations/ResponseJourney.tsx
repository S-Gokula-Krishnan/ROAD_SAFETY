import "./animations.css";
export type Step={label:string;detail?:string};
export default function ResponseJourney({steps,current,demo=false}:{steps?:Step[];current:number;demo?:boolean}){
 const items=steps??[{label:"Detected"},{label:"Verified by person"},{label:"Ambulance assigned"},{label:"Hospital pre-alert"},{label:"Hospital accepted"}];
 const pct=current<0?0:Math.min(100,(current/(items.length-1))*100);
 return <section aria-label="Emergency response journey"><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:8,marginBottom:12}}><b style={{fontSize:15}}>Emergency response journey</b>{demo&&<span className="rg-badge">DEMO. SIMULATED</span>}</div>
 <div style={{position:"relative",height:6,borderRadius:99,background:"#1c2a44",margin:"0 18px 14px"}}><div className="journey__bar" style={{width:`${pct}%`,height:"100%",borderRadius:99,background:"linear-gradient(90deg,#22d3ee,#10b981)"}}/></div>
 <ol style={{listStyle:"none",margin:0,padding:0,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(120px,1fr))",gap:8}}>{items.map((s,i)=>{const done=i<current,active=i===current,c=done?"#10b981":active?"#38bdf8":"#475569";return <li key={s.label} className={`journey__step ${active?"journey__live":""}`} style={{border:`1px solid ${c}`,borderRadius:12,padding:"10px 8px",textAlign:"center",background:active?"rgba(56,189,248,.1)":done?"rgba(16,185,129,.08)": "transparent"}}><div style={{fontSize:12,color:c}}>{done?"Done":active?"In progress":"Waiting"}</div><div style={{fontSize:13,color:"#f1f5f9",marginTop:2}}>{s.label}</div>{s.detail&&<div style={{fontSize:11,color:"#a9b6c9"}}>{s.detail}</div>}</li>})}</ol></section>
}
