import { memo, useMemo } from "react";
import "../../aurora.css";

const COLORS = ["#22d3ee", "#60a5fa", "#a78bfa", "#2dd4bf", "#e879f9"];
function rand(seed:number){const x=Math.sin(seed*9301+49297)*233280;return x-Math.floor(x)}
function AnimatedAuroraBackground(){
 const dots=useMemo(()=>Array.from({length:22},(_,i)=>({x:`${Math.round(rand(i+1)*100)}%`,s:`${2+Math.round(rand(i+7)*3)}px`,d:`${28+Math.round(rand(i+13)*30)}s`,delay:`-${Math.round(rand(i+19)*40)}s`,dx:`${Math.round((rand(i+29)-.5)*18)}vw`,c:COLORS[i%COLORS.length]})),[]);
 return <div className="aurora" aria-hidden="true">
  <div className="aurora__orb aurora__orb--a"/><div className="aurora__orb aurora__orb--b"/><div className="aurora__orb aurora__orb--c"/><div className="aurora__orb aurora__orb--d"/>
  <div className="aurora__ribbon aurora__ribbon--1"/><div className="aurora__ribbon aurora__ribbon--2"/><div className="aurora__ribbon aurora__ribbon--3"/>
  <div className="aurora__grid"/>
  {dots.map((p,i)=><span key={i} className="aurora__dot" style={{"--x":p.x,"--s":p.s,"--d":p.d,"--delay":p.delay,"--dx":p.dx,"--c":p.c} as React.CSSProperties}/>)}
  <div className="aurora__vignette"/>
 </div>
}
export default memo(AnimatedAuroraBackground);
