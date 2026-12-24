import "./animations.css";
export type RadarPoint = { id: string; angle: number; radius: number; label?: string };
type Props = { points?: RadarPoint[]; demo?: boolean; size?: number; showLabels?: boolean };

/** Decorative radar. Points are drawn only from the points prop. */
export default function RadarScanner({ points = [], demo = false, size = 260, showLabels = false }: Props) {
  return (
    <figure style={{ margin: 0 }} aria-label="Detection radar">
      <svg viewBox="-100 -100 200 200" width={size} height={size} role="img">
        <defs>
          <radialGradient id="rd-bg"><stop offset="0" stopColor="#0e2a4a" stopOpacity=".9" /><stop offset="1" stopColor="#060b18" stopOpacity=".9" /></radialGradient>
          <linearGradient id="rd-sweep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#22d3ee" stopOpacity="0" /><stop offset="1" stopColor="#22d3ee" stopOpacity=".55" /></linearGradient>
        </defs>
        <circle r="96" fill="url(#rd-bg)" stroke="#22d3ee" strokeOpacity=".5" />
        {[24, 48, 72].map((r) => <circle key={r} r={r} fill="none" stroke="#38bdf8" strokeOpacity=".25" />)}
        <path d="M-96 0H96M0 -96V96" stroke="#38bdf8" strokeOpacity=".2" />
        <g className="radar__sweep"><path d="M0 0 L96 0 A96 96 0 0 0 68 -68 Z" fill="url(#rd-sweep)" /></g>
        {points.map((p) => {
          const a = (p.angle * Math.PI) / 180, x = Math.cos(a) * p.radius, y = Math.sin(a) * p.radius;
          return (
            <g key={p.id}>
              {p.label && <title>{p.label}</title>}
              <circle className="radar__ping" cx={x} cy={y} r="5" fill="none" stroke="#f59e0b" />
              <circle cx={x} cy={y} r="3.2" fill="#f59e0b" />
              {showLabels && p.label && <text x={x + 6} y={y - 5} fontSize="7" fill="#fcd34d">{p.label}</text>}
            </g>
          );
        })}
        <circle r="3" fill="#22d3ee" />
      </svg>
      <figcaption style={{ marginTop: 6 }}>
        {points.length === 0 ? <span style={{ color: "#a9b6c9", fontSize: 12 }}>Scanning. No detections.</span> : null}
        {demo && <span className="rg-badge">DEMO. SIMULATED POINTS</span>}
      </figcaption>
    </figure>
  );
}
