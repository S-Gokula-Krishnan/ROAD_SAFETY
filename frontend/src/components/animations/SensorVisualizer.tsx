import "./animations.css";
export default function SensorVisualizer({connected=false,samples}:{connected?:boolean;samples?:number[]}){
 const live=connected&&Array.isArray(samples)&&samples.length>1;
 const data=live?samples as number[]:[0,.08,.02,.12,-.05,.04,-.08,.18,.05,-.04,.08,.02];
 const w=300,h=80,step=w/(data.length-1),max=Math.max(1,...data.map(Math.abs));
 const d=data.map((v,i)=>`${i?"L":"M"}${(i*step).toFixed(1)} ${(h/2-(v/max)*(h/2-6)).toFixed(1)}`).join(" ");
 return <figure style={{margin:0}} aria-label="Vehicle sensors"><div style={{display:"flex",gap:14,flexWrap:"wrap",alignItems:"center"}}>
 <svg viewBox={`0 0 ${w} ${h}`} width="100%" style={{maxWidth:320,opacity:live?1:.85}} role="img"><line x1="0" y1={h/2} x2={w} y2={h/2} stroke="#243452" strokeDasharray="4 6"/><path d={d} fill="none" stroke="#a78bfa" strokeWidth="2.5" strokeLinejoin="round"/></svg>
 <svg viewBox="-30 -30 60 60" width="64" height="64" aria-label="Gyroscope"><circle r="24" fill="none" stroke="#38bdf8" strokeOpacity=".4"/><g className={live?"sensor__gyro":""}><path d="M0 -22 L5 -4 L-5 -4Z" fill="#38bdf8"/><circle r="3" fill="#22d3ee"/></g></svg>
 <svg viewBox="-30 -30 60 60" width="64" height="64" aria-label="GPS signal"><circle r="4" fill="#10b981"/>{[0,1].map(i=><circle key={i} className={live?"sensor__ring":""} style={{animationDelay:`${i*1.2}s`}} r="12" fill="none" stroke="#10b981" strokeOpacity={live?1:.35}/>)}</svg>
 </div><figcaption style={{marginTop:6}}>{live?<span style={{color:"#6ee7b7",fontSize:12}}>Receiving device readings</span>:<span className="rg-badge">NOT CONNECTED. ILLUSTRATIVE VISUALISATION</span>}</figcaption></figure>
}
