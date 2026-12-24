import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Ambulance, Camera, Cpu, MapPin, Search, Settings, ShieldAlert, Siren } from 'lucide-react';
import { AmbulanceUnit, CameraPreset, HospitalDispatchStatus, HospitalRecord, Incident, SeverityLevel, TabId } from '../types';
import { CommandMapTab } from './CommandMapTab';
import ResponseJourney from './animations/ResponseJourney';
import RadarScanner from './animations/RadarScanner';
import SensorVisualizer from './animations/SensorVisualizer';
import HospitalResponseAnimation, { HState } from './animations/HospitalResponseAnimation';
import { normalizeHospitalReplyState } from '../utils/hospitalState';

type Props = {
 tab: TabId; incidents: Incident[]; selectedIncidentId: string|null; ambulances: AmbulanceUnit[];
 hospitals: HospitalRecord[]; cameras: CameraPreset[]; apiBaseUrl:string;
 onApiBaseUrl:(url:string)=>void; onSelectIncident:(id:string)=>void; onOpenMap:()=>void;
 selectedCamera:CameraPreset['id']; onChangeCamera:(id:CameraPreset['id'])=>void;
 selectedSeverity:SeverityLevel; onChangeSeverity:(sev:SeverityLevel)=>void;
 onSimulateCrash:()=>void; onOpenCitizenModal:()=>void; onReset:()=>void;
 onReviewIncident:(id:string,status:'CONFIRMED'|'DISMISSED')=>void;
 onHospitalAction:(incidentId:string,hospitalId:string,nextStatus:HospitalDispatchStatus)=>void;
 focusCoords:{lat:number;lon:number;zoom?:number;ts:number}|null; simBusy:boolean;
};
const Card: React.FC<{title?:string; icon?:React.ReactNode; children:React.ReactNode; className?:string}> = ({title,icon,children,className=''}) => <section className={`rg-card rounded-2xl p-4 lg:p-5 ${className}`}>{title&&<h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">{icon}<span>{title}</span></h2>}{children}</section>;
const Badge: React.FC<{children:React.ReactNode; tone?:'green'|'amber'|'red'|'slate'}> = ({children,tone='slate'}) => <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tone==='green'?'border-emerald-500/30 bg-emerald-500/10 text-emerald-300':tone==='amber'?'border-amber-500/30 bg-amber-500/10 text-amber-300':tone==='red'?'border-red-500/30 bg-red-500/10 text-red-300':'border-slate-600/40 bg-slate-800/60 text-slate-300'}`}>{children}</span>;
const metric = (label:string, value:string|number, note:string, tone:string) => <div className="rg-card rounded-xl px-4 py-3.5"><div className="text-[11px] text-[#94a3b8]">{label}</div><div className={`mt-1 font-[\'Space_Grotesk\'] text-[28px] font-semibold leading-tight ${tone}`}>{value}</div><div className="mt-1 text-[11px] text-[#8b9bb2]">{note}</div></div>;

export const OperationsViews: React.FC<Props> = ({
 tab,incidents,selectedIncidentId,ambulances,hospitals,cameras,apiBaseUrl,onApiBaseUrl,
 onSelectIncident,onOpenMap,selectedCamera,onChangeCamera,selectedSeverity,onChangeSeverity,
 onSimulateCrash,onOpenCitizenModal,onReset,onReviewIncident,onHospitalAction,focusCoords,simBusy,
}) => {
 const [query,setQuery]=useState('');
 const [incidentFilter,setIncidentFilter]=useState('All');
 const [demoRunning,setDemoRunning]=useState(false);
 const [demoTick,setDemoTick]=useState(0);
 const [selectedProfile,setSelectedProfile]=useState<string|null>(null);
 const [coverageDemoComplete,setCoverageDemoComplete]=useState(false);
 const [activeRole,setActiveRole]=useState('Operator');
 useEffect(()=>{
  if(!demoRunning)return;
  const timer=window.setInterval(()=>setDemoTick(v=>v+1),500);
  return ()=>window.clearInterval(timer);
 },[demoRunning]);
 const active=incidents.filter(i=>i.reviewStatus!=='DISMISSED'); const pending=active.filter(i=>i.reviewStatus==='PENDING_REVIEW');
 const filtered=useMemo(()=>incidents.filter(i=>{
  const matchesSearch=`${i.id} ${i.source} ${i.vehicles} ${i.cameraId||''}`.toLowerCase().includes(query.toLowerCase());
  if(!matchesSearch)return false;
  if(incidentFilter==='All')return true;
  if(incidentFilter==='Needs review')return i.reviewStatus==='PENDING_REVIEW';
  if(incidentFilter==='Verified')return i.reviewStatus==='CONFIRMED';
  if(incidentFilter==='Assigned')return Boolean(i.assignedAmbulanceId);
  if(incidentFilter==='Hospital coordination')return i.hospitals.some(h=>h.status==='SENT'||h.status==='ACCEPTED'||h.status==='BUSY');
  if(incidentFilter==='Closed')return i.reviewStatus==='DISMISSED';
  if(incidentFilter==='False alarm')return i.reviewStatus==='DISMISSED';
  return true;
 }),[active,query,incidentFilter]);
 const heading:Record<string,string>={overview:'Operations overview',incidents:'Incident management',coverage:'Detection coverage intelligence',sensors:'Vehicle safety & sensor intelligence',fleet:'Ambulance fleet',settings:'Settings'};
 const radarPoints=cameras.map((camera,index)=>({id:camera.id,angle:(index/Math.max(1,cameras.length))*360,radius:28+((index%4)*14),label:camera.id}));
 return <div className="rg-scroll h-full overflow-y-auto p-3 lg:px-7 lg:pb-7 lg:pt-2"><div className="mx-auto w-full max-w-none space-y-5">
  {tab==='overview'&&<>
   <header className="flex items-end justify-between gap-3">
    <div><h1 className="text-2xl font-semibold tracking-tight text-slate-50">Operations overview</h1><p className="mt-1 text-xs text-[#a9b6c9]">Road accident detection and emergency response command centre</p></div>
   </header>
   <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
    {metric('Open incidents',active.length,'Current session','text-sky-300')}
    {metric('Awaiting review',pending.length,'Human decision needed','text-amber-300')}
    {metric('Ambulances available',ambulances.filter(a=>a.available).length,'DEMO units','text-emerald-300')}
    {metric('Hospitals accepted',active.reduce((n,i)=>n+i.hospitals.filter(h=>h.status==='ACCEPTED').length,0),'This session','text-emerald-300')}
    {metric('Vehicle units','—','Not connected','text-[#94a3b8]')}
    {metric('Cameras',cameras.length,'Simulated positions','text-slate-100')}
   </div>
   <div className="grid grid-cols-1 items-stretch gap-4 min-[900px]:grid-cols-[1.4fr_.6fr]">
    <Card className="h-full">
     <ResponseJourney
      current={active.length ? (pending.length ? 1 : 3) : -1}
      demo={active.length > 0}
      steps={[
       {label:"Detected",detail:active.length?"Session data":"No active incident"},
       {label:"Verified by person",detail:pending.length?"Human review waiting":"No review waiting"},
       {label:"Ambulance assigned",detail:active.filter(i=>i.assignedAmbulanceId).length?"Assigned":"Unknown"},
       {label:"Hospital pre-alert",detail:"Backend state"},
       {label:"Hospital accepted",detail:"Unknown"},
      ]}
     />
    </Card>
     <Card title="Detection radar" className="flex h-full items-center justify-center">
      <RadarScanner points={radarPoints} demo size={220}/>
     </Card>
   </div>
   <div className="grid gap-4 xl:grid-cols-[minmax(560px,1.65fr)_minmax(280px,.75fr)]">
    <Card title="Command map" icon={<MapPin className="h-4 w-4 text-sky-300"/>} className="overflow-hidden">
     <div className="mb-3 flex flex-wrap items-center gap-2">
      <span className="rounded-full border border-violet-700/50 px-2.5 py-1 text-[10px] tracking-wide text-violet-300">EXISTING MODULE, SHOWN UNCHANGED</span>
      {active.length>0&&<span className="ml-auto text-xs text-[#94a3b8]">{active[0].id}{active[0].cameraId?' · '+active[0].cameraId:''}</span>}
     </div>
     <div className="relative h-[320px] w-full overflow-hidden rounded-xl border border-[#1c2a44] bg-[#070d1a] sm:h-[460px]" aria-label="Real command map preview">
      <CommandMapTab compactMode incidents={incidents} selectedIncidentId={selectedIncidentId} onSelectIncident={onSelectIncident} ambulances={ambulances} hospitals={hospitals} cameras={cameras} selectedCamera={selectedCamera} onChangeCamera={onChangeCamera} selectedSeverity={selectedSeverity} onChangeSeverity={onChangeSeverity} onSimulateCrash={onSimulateCrash} onOpenCitizenModal={onOpenCitizenModal} onReset={onReset} onReviewIncident={onReviewIncident} onHospitalAction={onHospitalAction} focusCoords={focusCoords} simBusy={simBusy}/>
     </div>
     <button onClick={onOpenMap} className="mt-3 min-h-[44px] rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 text-xs font-semibold text-sky-200 hover:bg-sky-500/20">Open full map</button>
    </Card>
    <div className="flex flex-col gap-4">
     <Card title="Active incidents" icon={<Siren className="h-4 w-4 text-red-300"/>}>
      {active.length?<div className="space-y-2">{active.slice(0,4).map(i=>{
       const status=i.reviewStatus==='PENDING_REVIEW'?'Awaiting review':i.reviewStatus==='CONFIRMED'?'Confirmed':'Dismissed';
       const tone=i.reviewStatus==='PENDING_REVIEW'?'amber':i.reviewStatus==='CONFIRMED'?'green':'slate';
       return <button key={i.id} onClick={()=>{onSelectIncident(i.id);onOpenMap()}} className="w-full rounded-xl border border-[#1c2a44] p-3 text-left hover:border-sky-500/40">
        <div className="flex items-center justify-between gap-2"><span className="tabular-mono text-xs font-semibold">{i.id}</span><Badge tone={tone as 'green'|'amber'|'slate'}>{status}</Badge></div>
        <div className="mt-1 text-[11px] text-[#94a3b8]">{i.cameraId||'Camera unavailable'} · {i.source}</div>
       </button>;
      })}</div>:<p className="rounded-xl border border-dashed border-[#243452] p-5 text-center text-xs text-[#94a3b8]">No active incidents.</p>}
     </Card>
     <Card title="Hospital responses">
      {(() => {
       const counts={accepted:0,busy:0,unknown:0};
       active.forEach(i=>i.hospitals.forEach(h=>{
        if(h.status==='ACCEPTED')counts.accepted++;
        else if(h.status==='BUSY')counts.busy++;
        else counts.unknown++;
       }));
       return <div>{[
        ['Accepted',counts.accepted,'#10b981'],['Busy',counts.busy,'#f59e0b'],['Unknown',counts.unknown,'#94a3b8']
       ].map(([label,count,color])=><div key={String(label)} className="flex items-center justify-between border-t border-[#16233b] py-2.5 text-xs first:border-t-0"><span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{background:color as string}} />{label}</span><span className="tabular-mono">{count}</span></div>)}</div>;
      })()}
     </Card>
    </div>
   </div>
  </>}
  {tab==='incidents'&&(()=>{
    const selected=incidents.find(i=>i.id===selectedIncidentId)||filtered[0]||null;
    return <div className="grid gap-4 xl:grid-cols-[minmax(580px,1.55fr)_minmax(280px,.65fr)]">
      <Card title="Incident register" icon={<ShieldAlert className="h-4 w-4 text-amber-300"/>} className="min-h-[320px]">
        <div className="mb-3 flex flex-wrap gap-2">{['All','Needs review','Verified','Assigned','Hospital coordination','Closed','False alarm'].map(label=><button key={label} onClick={()=>setIncidentFilter(label)} className={`rounded-full border px-2.5 py-1 text-[10px] ${incidentFilter===label?'border-sky-400/50 bg-sky-500/15 text-sky-200':'border-slate-700/60 text-slate-400'}`}>{label}</button>)}</div>
        <div className="relative mb-3 max-w-sm"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#a9b6c9]"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search ID, source, vehicle…" className="w-full rounded-lg border border-slate-700 bg-slate-950/60 py-2 pl-9 pr-3 text-xs outline-none focus:border-sky-400"/></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[740px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wider text-[#a9b6c9]"><tr>{['Incident','Source','Location','Vehicles','Review','Ambulance','Hospital coordination'].map(h=><th key={h} className="border-b border-slate-700/60 p-2">{h}</th>)}</tr></thead><tbody>{filtered.map(i=><tr key={i.id} onClick={()=>onSelectIncident(i.id)} className={`cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/30 ${selected?.id===i.id?'bg-sky-500/[0.06]':''}`}><td className="p-3 font-mono text-sky-200">{i.id}</td><td className="p-3">{i.source}</td><td className="p-3 font-mono text-slate-400">{i.lat.toFixed(4)}, {i.lon.toFixed(4)}</td><td className="p-3">{i.vehicles||'Unknown'}</td><td className="p-3"><Badge tone={i.reviewStatus==='CONFIRMED'?'green':i.reviewStatus==='DISMISSED'?'slate':'amber'}>{i.reviewStatus}</Badge></td><td className="p-3">{i.assignedAmbulanceId||'Not assigned'}</td><td className="p-3">{i.hospitals.some(h=>h.status==='ACCEPTED')?'Accepted':'Not confirmed'}</td></tr>)}</tbody></table>{filtered.length===0&&<p className="p-8 text-center text-xs text-[#a9b6c9]">No matching incidents.</p>}</div>
      </Card>
      <Card title="Incident details">
        {selected?<div className="space-y-3 text-xs">
          <div className="flex items-center justify-between"><span className="tabular-mono font-semibold text-sky-200">{selected.id}</span><div className="flex items-center gap-1"><Badge tone={selected.reviewStatus==='CONFIRMED'?'green':selected.reviewStatus==='DISMISSED'?'slate':'amber'}>{selected.reviewStatus}</Badge><button title="Crash status is heuristic or simulated and requires human review. It must not be treated as verified emergency data." className="grid h-5 w-5 place-items-center rounded-full border border-slate-600 text-[10px] text-slate-300" aria-label="Verification information">i</button></div></div>
          <ResponseJourney
           current={selected.reviewStatus==='CONFIRMED'?3:selected.reviewStatus==='PENDING_REVIEW'?1:-1}
           demo
           steps={[
            {label:"Incident received",detail:selected.source},
            {label:"Human verification",detail:selected.reviewStatus},
            {label:"Ambulance assignment",detail:selected.assignedAmbulanceId||"Unknown"},
            {label:"Hospital response",detail:"Backend state"},
           ]}
          />
          <HospitalResponseAnimation
           demo
           items={selected.hospitals.slice(0,4).map(h=>{
            const hospital=hospitals.find(row=>row.id===h.hospitalId);
            const state:HState = normalizeHospitalReplyState(h.status);
            return {name:hospital?.name||h.hospitalId,state,tier:"PROTOTYPE"};
           })}
          />
          <dl className="grid grid-cols-[1fr_1.4fr] gap-y-2 rounded-xl border border-slate-800 bg-slate-950/40 p-3"><dt className="text-[#a9b6c9]">Source</dt><dd>{selected.source}</dd><dt className="text-[#a9b6c9]">Location</dt><dd className="tabular-mono">{selected.lat.toFixed(5)}, {selected.lon.toFixed(5)}</dd><dt className="text-[#a9b6c9]">Camera</dt><dd>{selected.cameraId||'Unknown'}</dd><dt className="text-[#a9b6c9]">Vehicles</dt><dd>{selected.vehicles||'Unknown'}</dd><dt className="text-[#a9b6c9]">Ambulance</dt><dd>{selected.assignedAmbulanceId||'Not assigned'}</dd><dt className="text-[#a9b6c9]">Severity</dt><dd>{selected.severity}</dd></dl>
          <button onClick={()=>onOpenMap()} className="w-full rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-2 font-semibold text-sky-200 hover:bg-sky-500/20">Open on command map</button>
        </div>:<div className="grid min-h-40 place-items-center rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">Select an incident to view details.</div>}
      </Card>
    </div>;
  })()}
  {tab==='coverage'&&(()=>{
   const lats=cameras.map(c=>c.lat),lons=cameras.map(c=>c.lon),latMin=Math.min(...lats),latMax=Math.max(...lats),lonMin=Math.min(...lons),lonMax=Math.max(...lons);
   const points=cameras.map((c,i)=>{const latSpan=Math.max(.0001,latMax-latMin),lonSpan=Math.max(.0001,lonMax-lonMin);const angle=(i/cameras.length)*360;const radius=22+Math.min(68,((c.lat-latMin)/latSpan+(c.lon-lonMin)/lonSpan)*34);return{id:c.id,angle,radius,label:c.id}});
   return <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
    <Card title="Coverage status" icon={<Camera className="h-4 w-4 text-sky-300"/>}>
     <div className="grid grid-cols-2 gap-2">
      <div className="rounded-lg bg-slate-950/50 p-3"><div className="text-[10px] text-[#a9b6c9]">Configured camera points</div><div className="mt-1 text-lg font-semibold">{cameras.length}</div></div>
      <div className="rounded-lg bg-slate-950/50 p-3"><div className="text-[10px] text-[#a9b6c9]">Verified connections</div><div className="mt-1 text-lg font-semibold">0</div></div>
      {['Vehicle-mounted','Mobile SOS','Roadside IoT','Survey status'].map((x,i)=><div key={x} className="rounded-lg bg-slate-950/50 p-3"><div className="text-[10px] text-[#a9b6c9]">{x}</div><div className="mt-1 text-xs text-slate-300">{i===0?'NOT CONNECTED':i===3?'UNKNOWN':'NOT CONFIGURED'}</div></div>)}
     </div>
     <div className="mt-4 flex justify-center"><RadarScanner points={points} demo size={260}/></div>
     <button onClick={()=>setCoverageDemoComplete(true)} className="mt-3 min-h-[44px] w-full rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 text-xs font-semibold text-sky-200">{coverageDemoComplete?'DEMO PROCESSING · SIMULATED ANALYSIS COMPLETE':'DEMO PROCESSING · Run demo analysis'}</button>
    </Card>
    <Card title="Configured simulated camera points"><div className="overflow-auto"><table className="w-full text-left text-xs"><thead className="text-[10px] uppercase text-[#a9b6c9]"><tr><th className="p-2">ID / name</th><th className="p-2">Coordinates</th><th className="p-2">Coverage claim</th></tr></thead><tbody>{cameras.map(c=><tr key={c.id} className="border-t border-slate-800"><td className="p-2 text-slate-200">{c.id} · {c.label}</td><td className="p-2 font-mono text-slate-400">{c.lat.toFixed(4)}, {c.lon.toFixed(4)}</td><td className="p-2"><Badge tone="amber">SIMULATED POINT · UNKNOWN</Badge></td></tr>)}</tbody></table></div></Card>
   </div>
  })()}
  {tab==='sensors'&&<>
   <Card title="Demo Simulation" icon={<Cpu className="h-4 w-4 text-violet-300"/>}>
    <div className="mb-4 flex flex-wrap items-center gap-2"><Badge tone="amber">SIMULATED DATA · NOT CONNECTED TO PHYSICAL HARDWARE</Badge><button onClick={()=>setDemoRunning(true)} className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">Start</button><button onClick={()=>setDemoRunning(false)} className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">Pause</button><button onClick={()=>{setDemoRunning(false);setDemoTick(0)}} className="rounded-lg border border-slate-600 px-3 py-2 text-xs text-slate-300">Reset</button></div>
    <div className="space-y-4">
     <div><div className="mb-2 text-xs font-semibold">Accelerometer graph</div><SensorVisualizer connected={demoRunning} samples={demoRunning?[0,.08,.02,.12,-.05,.04,-.08,.18,.05,-.04,.08,.02,.1+((demoTick%5)*.02)]:undefined}/></div>
     <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {[
       ['Gyroscope','32.4 °/s',demoRunning?'ACTIVE':'PAUSED'],
       ['GNSS','12.9666, 79.9455','SIMULATED FIX'],
       ['4G','RSSI −78 dBm','SIMULATED'],
       ['Pressure','101.2 kPa',demoRunning?'UPDATING':'PAUSED'],
       ['Battery','87%',demoRunning?'DISCHARGING':'PAUSED'],
      ].map(([name,value,status])=><div key={name} className="rounded-xl border border-slate-700/50 bg-slate-950/40 p-3"><div className="text-[10px] text-[#a9b6c9]">{name}</div><div className="mt-1 text-sm font-semibold">{value}</div><Badge tone={demoRunning?'green':'slate'}>{status}</Badge></div>)}
      <button onClick={()=>setDemoTick(v=>v+1)} className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-left"><div className="text-xs font-semibold text-red-200">SOS demo button</div><div className="mt-2 text-[10px] text-red-300">Trigger illustrative SOS</div></button>
     </div>
    </div>
   </Card>
   <div className="mt-4"><Card title="Vehicle profiles"><div className="grid gap-2 sm:grid-cols-3">{['Two-wheelers','Three-wheelers','Passenger cars','Buses','Trucks','Electric vehicles'].map(v=><button key={v} onClick={()=>setSelectedProfile(v)} className={`rounded-xl border p-3 text-left ${selectedProfile===v?'border-sky-400/50 bg-sky-500/10':'border-slate-700/50'}`}><div className="text-xs text-slate-200">{v}</div><div className="mt-1 text-[10px] text-[#a9b6c9]">{selectedProfile===v?'Illustrative profile selected':'Open illustrative profile'}</div></button>)}</div>{selectedProfile&&<div className="mt-3 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-xs text-sky-100">{selectedProfile}: illustrative sensors, calibration, and alert thresholds. Not a validated physical profile.</div>}</Card></div>
  </>}
  {tab==='fleet'&&(()=>{
   const inc=active[0]??null;const routeA=inc?.routeA??null;const routeB=inc?.routeB??null;const target=hospitals.find(h=>h.id===inc?.targetHospitalId);
   const hospitalState=target&&inc?.hospitals.find(h=>h.hospitalId===target.id)?.status;
   return <div className="grid gap-4 xl:grid-cols-[1.1fr_.9fr]">
    <Card title="Ambulance fleet · demo records" icon={<Ambulance className="h-4 w-4 text-sky-300"/>}><p className="mb-3 text-[11px] text-amber-200">Positions and availability are simulated. No live GPS or heartbeat is connected.</p><div className="overflow-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead className="text-[10px] uppercase text-[#a9b6c9]"><tr>{['Unit','Vehicle type','Availability','Location','Assigned incident','Telemetry'].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{ambulances.map(a=><tr key={a.id} className="border-t border-slate-800"><td className="p-3 font-mono text-sky-200">{a.id}</td><td className="p-3">Ambulance · MOCK</td><td className="p-3"><Badge tone={a.available?'green':'amber'}>{a.available?'Available · MOCK':'Unavailable · MOCK'}</Badge></td><td className="p-3 font-mono text-slate-400">{a.lat.toFixed(4)}, {a.lon.toFixed(4)}</td><td className="p-3">{inc?.assignedAmbulanceId===a.id?(inc.id):'—'}</td><td className="p-3">Not connected</td></tr>)}</tbody></table>{!ambulances.length&&<p className="p-8 text-center text-xs text-[#a9b6c9]">No ambulance records.</p>}</div></Card>
    <Card title="Emergency route state" className="min-h-[360px]">
     <div className="grid gap-3">
      <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-4">
       <div className="flex items-center justify-between"><span className="text-xs font-semibold text-sky-200">Route A</span><Badge tone="slate">STATIC_OSM_ESTIMATE</Badge></div>
       <div className="mt-3 grid grid-cols-2 gap-2 text-xs"><div><span className="text-slate-400">Ambulance</span><div className="tabular-mono mt-1">{inc?.assignedAmbulanceId||'—'}</div></div><div><span className="text-slate-400">Progress</span><div className="mt-1">{routeA?'ACTIVE DEMO':'IDLE'}</div></div><div><span className="text-slate-400">Distance</span><div className="tabular-mono mt-1">{routeA?`${routeA.distanceKm.toFixed(2)} km`:'—'}</div></div><div><span className="text-slate-400">Estimated time</span><div className="tabular-mono mt-1">{routeA?`${routeA.durationMin.toFixed(1)} min`:'—'}</div></div></div>
      </div>
      <div className="relative h-7"><div className="absolute left-4 right-4 top-3 border-t-2 border-dashed border-violet-400/60"/><span className="absolute left-[46%] top-0 animate-pulse rounded-full border border-violet-400/40 bg-violet-500/15 px-2 py-1 text-[9px] text-violet-200">DEMO · SIMULATED</span></div>
      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
       <div className="flex items-center justify-between"><span className="text-xs font-semibold text-emerald-200">Route B</span><Badge tone="slate">STATIC_OSM_ESTIMATE</Badge></div>
       <div className="mt-3 grid grid-cols-2 gap-2 text-xs"><div><span className="text-slate-400">Hospital</span><div className="mt-1">{target?.name||'—'}</div></div><div><span className="text-slate-400">Hospital state</span><div className="mt-1">{hospitalState||'—'}</div></div><div><span className="text-slate-400">Distance</span><div className="tabular-mono mt-1">{routeB?`${routeB.distanceKm.toFixed(2)} km`:'—'}</div></div><div><span className="text-slate-400">Estimated time</span><div className="tabular-mono mt-1">{routeB?`${routeB.durationMin.toFixed(1)} min`:'—'}</div></div></div>
      </div>
     </div>
    </Card>
   </div>
  })()}
  {tab==='settings'&&<div className="grid gap-4 lg:grid-cols-2">
   <Card title="Account" icon={<Settings className="h-4 w-4 text-slate-300"/>}><div className="space-y-3 text-xs"><div className="flex items-center justify-between border-b border-slate-800 py-2"><span className="text-slate-400">Role</span><select value={activeRole} onChange={e=>setActiveRole(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"><option>Operator</option><option>Hospital</option><option>Ambulance</option><option>Auditor</option></select></div><div className="flex justify-between border-b border-slate-800 py-2"><span className="text-slate-400">Signed in as</span><span>{activeRole} · Local demonstration user</span></div><div className="flex justify-between border-b border-slate-800 py-2"><span className="text-slate-400">Authentication</span><Badge>LOCAL DEMO</Badge></div></div></Card>
   <Card title="Roles and permissions"><p className="text-xs text-slate-400">Human review, incident confirmation, and hospital coordination controls are illustrative in preview mode.</p><div className="mt-3 grid grid-cols-2 gap-2"><Badge>Operator</Badge><Badge>Reviewer</Badge></div></Card>
   <Card title="Backend connection"><p className="mb-3 text-xs text-slate-400">Configure the existing frontend API base URL. This does not change Flask settings.</p><label className="mb-1 block text-[10px] uppercase tracking-wider text-[#a9b6c9]">Flask API base URL</label><div className="flex gap-2"><input value={apiBaseUrl} onChange={e=>onApiBaseUrl(e.target.value)} placeholder="Blank uses same-origin" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs outline-none focus:border-sky-400"/><Badge>Current configured in header</Badge></div></Card>
   <Card title="Application mode"><div className="text-xs"><div className="flex items-center justify-between border-b border-slate-800 py-2"><span>Mode</span><Badge tone="amber">SIMULATION</Badge></div><p className="mt-3 text-slate-400">Preview mode uses seeded hospitals, ambulances, cameras, and simulated incident states.</p></div></Card>
   <Card title="Prototype limitations"><p className="text-xs text-amber-100">Hospital capacity, readiness, sensor hardware, live GPS, vehicle telemetry, and emergency-service integrations are not verified.</p></Card>
   <Card title="System information"><dl className="grid grid-cols-2 gap-2 text-xs"><dt className="text-slate-400">Product</dt><dd>ResQBridge</dd><dt className="text-slate-400">Environment</dt><dd>Frontend preview</dd><dt className="text-slate-400">Map routing</dt><dd>STATIC_OSM_ESTIMATE</dd></dl></Card>
  </div>}
 </div></div>;
};
