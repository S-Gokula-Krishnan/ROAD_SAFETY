import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Camera,
  Plus,
  RotateCcw,
  Play,
  Pause,
  CheckCircle2,
  XCircle,
  Crosshair,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Siren,
  Activity,
} from 'lucide-react';
import {
  AmbulanceUnit,
  CameraPreset,
  HospitalDispatchStatus,
  HospitalRecord,
  Incident,
  SeverityLevel,
} from '../types';
import { fmtNum, getPolylineMidpoint } from '../utils/geoOsrm';

interface CommandMapTabProps {
  incidents: Incident[];
  compactMode?: boolean;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
  ambulances: AmbulanceUnit[];
  hospitals: HospitalRecord[];
  cameras: CameraPreset[];
  selectedCamera: CameraPreset['id'];
  onChangeCamera: (id: CameraPreset['id']) => void;
  selectedSeverity: SeverityLevel;
  onChangeSeverity: (sev: SeverityLevel) => void;
  onSimulateCrash: () => void;
  onOpenCitizenModal: () => void;
  onReset: () => void;
  onReviewIncident: (id: string, status: 'CONFIRMED' | 'DISMISSED') => void;
  onHospitalAction: (
    incidentId: string,
    hospitalId: string,
    nextStatus: HospitalDispatchStatus
  ) => void;
  focusCoords: { lat: number; lon: number; zoom?: number; ts: number } | null;
  simBusy: boolean;
}

// Crisp inline SVG marker icons (zero raw emoji)
function buildAmbulanceSvg(color = '#38bdf8'): string {
  return `<div style="width:30px;height:30px;border-radius:9px;background:#0c1321;border:2px solid ${color};display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,.6)">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M10 10H6"/><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
      <path d="M19 18h2a1 1 0 0 0 1-1v-3.28a1 1 0 0 0-.684-.948l-1.923-.641a1 1 0 0 1-.578-.502l-1.539-3.076A1 1 0 0 0 16.382 8H14"/>
      <path d="M8 8v4"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>
    </svg>
  </div>`;
}

function buildHospitalSvg(color = '#10b981', size = 26): string {
  return `<div style="width:${size}px;height:${size}px;border-radius:8px;background:#0c1321;border:2px solid ${color};display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,.55)">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 6v12"/><path d="M6 12h12"/>
    </svg>
  </div>`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char] || char);
}

function motionPath(points: [number, number][], samples = 44): [number, number][] {
  if (points.length <= 1) return points;
  const result: [number, number][] = [];
  for (let step = 0; step <= samples; step += 1) {
    const position = (step / samples) * (points.length - 1);
    const index = Math.min(points.length - 2, Math.floor(position));
    const fraction = position - index;
    const a = points[index];
    const b = points[index + 1];
    result.push([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]);
  }
  return result;
}

export const CommandMapTab: React.FC<CommandMapTabProps> = ({
  incidents,
  compactMode = false,
  selectedIncidentId,
  onSelectIncident,
  ambulances,
  hospitals,
  cameras,
  selectedCamera,
  onChangeCamera,
  selectedSeverity,
  onChangeSeverity,
  onSimulateCrash,
  onOpenCitizenModal,
  onReset,
  onReviewIncident,
  onHospitalAction,
  focusCoords,
  simBusy,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showRouteA, setShowRouteA] = useState(true);
  const [showRouteB, setShowRouteB] = useState(true);
  const [showMatchRing, setShowMatchRing] = useState(true);
  const [showAllHospitals, setShowAllHospitals] = useState(false); // OFF by default
  const [darkMap, setDarkMap] = useState(true);
  const [motionPlaying, setMotionPlaying] = useState(false);
  const [motionPhase, setMotionPhase] = useState('Idle');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const allHospitalsLayerRef = useRef<L.LayerGroup | null>(null);
  const motionMarkerRef = useRef<L.Marker | null>(null);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0] ?? null,
    [incidents, selectedIncidentId]
  );

  // Stop simulated motion when switching incident
  useEffect(() => {
    setMotionPlaying(false);
    setMotionPhase('Idle');
  }, [selectedIncident?.id]);

  // Initialize Leaflet 1.9.4 map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [12.93, 79.95],
      zoom: 12,
      zoomControl: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    // STRICT: OSM tile URL, no no-cache headers, attribution included
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    allHospitalsLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(mapContainerRef.current);
    window.setTimeout(() => map.invalidateSize(), 50);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Toggle dark tile filter strictly on the map container (CSS targets .leaflet-tile-pane only)
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;
    if (darkMap) el.classList.add('rg-dark-tiles');
    else el.classList.remove('rg-dark-tiles');
  }, [darkMap]);

  // Handle "View on Map" zoom-15 jump from Hospital Inbox
  useEffect(() => {
    if (!focusCoords || !mapRef.current) return;
    mapRef.current.setView([focusCoords.lat, focusCoords.lon], focusCoords.zoom ?? 15, {
      animate: true,
    });
  }, [focusCoords]);

  const fitActiveBounds = () => {
    const map = mapRef.current;
    if (!map || !selectedIncident) return;

    const pts: [number, number][] = [[selectedIncident.lat, selectedIncident.lon]];
    const amb = ambulances.find((a) => a.id === selectedIncident.assignedAmbulanceId);
    if (amb) pts.push([amb.lat, amb.lon]);

    const hosp = hospitals.find((h) => h.id === selectedIncident.targetHospitalId);
    if (hosp) pts.push([hosp.lat, hosp.lon]);

    selectedIncident.routeA?.coordinates.forEach((c) => pts.push(c));
    selectedIncident.routeB?.coordinates.forEach((c) => pts.push(c));

    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [70, 70], maxZoom: 15 });
    } else {
      map.setView([selectedIncident.lat, selectedIncident.lon], 14);
    }
  };

  // Render active incident overlays, routes, markers, and midpoint pills
  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // Always draw standby fleet markers gently
    ambulances.forEach((amb) => {
      const isAssigned = selectedIncident?.assignedAmbulanceId === amb.id;
      const icon = L.divIcon({
        className: '',
        html: buildAmbulanceSvg(isAssigned ? '#38bdf8' : '#94a3b8'),
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      L.marker([amb.lat, amb.lon], { icon })
        .bindPopup(
          `<div class="text-xs"><strong>${escapeHtml(amb.id)}</strong> (MOCK)<br/>${escapeHtml(amb.name)}<br/><span class="tabular-mono text-slate-400">${fmtNum(amb.lat, 4)}, ${fmtNum(amb.lon, 4)}</span></div>`,
          { className: 'rg-popup' }
        )
        .addTo(group);
    });

    cameras.forEach((camera) => {
      L.circleMarker([camera.lat, camera.lon], {
        radius: 6,
        color: '#7f1d1d',
        weight: 2,
        fillColor: '#ef4444',
        fillOpacity: 0.95,
      })
        .bindPopup(
          `<div class="text-xs"><strong>${escapeHtml(camera.label)}</strong><br/>${fmtNum(camera.lat, 5)}, ${fmtNum(camera.lon, 5)}<br/><span class="text-amber-300">Simulated origin · no live CCTV</span><br/><span>${camera.roadSnapped ? `Nearest-road snap ${fmtNum(camera.snapDistanceM, 0)} m` : 'Approximate point · road snap unavailable'}</span></div>`,
          { className: 'rg-popup' }
        )
        .addTo(group);
    });

    if (!selectedIncident) {
      if (cameras.length > 1) {
        mapRef.current?.fitBounds(L.latLngBounds(cameras.map((camera) => [camera.lat, camera.lon])), {
          padding: [44, 44], maxZoom: 11,
        });
      }
      return;
    }

    // 150m Match Ring
    if (showMatchRing) {
      L.circle([selectedIncident.lat, selectedIncident.lon], {
        radius: 150,
        color: '#ef4444',
        weight: 1.5,
        dashArray: '6 5',
        fillColor: '#ef4444',
        fillOpacity: 0.08,
      }).addTo(group);
    }

    // Pulsing Crash Pin
    const crashIcon = L.divIcon({
      className: '',
      html: `<div class="rg-crash-pin">
        <div class="rg-crash-ring"></div>
        <div class="rg-crash-core">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>
        </div>
      </div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 17],
    });
    L.marker([selectedIncident.lat, selectedIncident.lon], { icon: crashIcon, zIndexOffset: 500 })
      .bindPopup(
        `<div class="text-xs"><strong class="text-red-400">${escapeHtml(selectedIncident.id)}</strong><br/>${escapeHtml(selectedIncident.severity)}<br/>Vehicles: ${escapeHtml(selectedIncident.vehicles)}</div>`,
        { className: 'rg-popup' }
      )
      .addTo(group);

    // Route A: Ambulance -> Crash (#38bdf8)
    if (showRouteA && selectedIncident.routeA) {
      const rA = selectedIncident.routeA;
      rA.alternatives.forEach((alt) => {
        L.polyline(alt, {
          color: '#94a3b8',
          weight: 2.5,
          opacity: 0.5,
          dashArray: '6 6',
        }).addTo(group);
      });

      L.polyline(rA.coordinates, {
        color: '#38bdf8',
        weight: 4.5,
        opacity: 0.92,
        dashArray: rA.engine === 'STRAIGHT_LINE_FALLBACK' ? '7 7' : undefined,
      }).addTo(group);

      const midA = getPolylineMidpoint(rA.coordinates);
      if (midA) {
        const label =
          rA.engine === 'STRAIGHT_LINE_FALLBACK'
            ? `A · straight-line estimate`
            : `A · ${fmtNum(rA.durationMin, 1)} min · ${fmtNum(rA.distanceKm, 1)} km`;
        L.marker(midA, {
          interactive: false,
          icon: L.divIcon({
            className: '',
            html: `<div class="rg-route-pill" style="background:#0c1321;border:1px solid #38bdf8;color:#7dd3fc;">${label}</div>`,
          }),
        }).addTo(group);
      }
    }

    // Target Hospital & Route B: Crash -> Hospital
    const targetHosp = hospitals.find((h) => h.id === selectedIncident.targetHospitalId);
    const targetState = selectedIncident.hospitals.find(
      (h) => h.hospitalId === selectedIncident.targetHospitalId
    );
    const isAccepted =
      targetState &&
      ['ACCEPTED', 'PREPARING', 'READY'].includes(targetState.status);

    if (targetHosp) {
      const hColor = isAccepted ? '#10b981' : '#f59e0b';
      L.marker([targetHosp.lat, targetHosp.lon], {
        icon: L.divIcon({
          className: '',
          html: buildHospitalSvg(hColor, 28),
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      })
        .bindPopup(
          `<div class="text-xs"><strong>${escapeHtml(targetHosp.name)}</strong> (MOCK)<br/>Status: ${escapeHtml(targetState?.status ?? 'STANDBY')} · Beds: ${targetHosp.beds ?? 'unknown'} (MOCK)</div>`,
          { className: 'rg-popup' }
        )
        .addTo(group);
    }

    if (showRouteB && selectedIncident.routeB) {
      const rB = selectedIncident.routeB;
      rB.alternatives.forEach((alt) => {
        L.polyline(alt, {
          color: '#94a3b8',
          weight: 2,
          opacity: 0.45,
          dashArray: '6 6',
        }).addTo(group);
      });

      const routeBColor = isAccepted ? '#10b981' : '#f59e0b';
      const isDashed = !isAccepted || rB.engine === 'STRAIGHT_LINE_FALLBACK';

      L.polyline(rB.coordinates, {
        color: routeBColor,
        weight: 4,
        opacity: 0.9,
        dashArray: isDashed ? '8 6' : undefined,
      }).addTo(group);

      const midB = getPolylineMidpoint(rB.coordinates);
      if (midB) {
        const suffix = isAccepted ? '' : ' (preview)';
        const text =
          rB.engine === 'STRAIGHT_LINE_FALLBACK'
            ? `B · straight-line estimate`
            : `B${suffix} · ${fmtNum(rB.durationMin, 1)} min · ${fmtNum(rB.distanceKm, 1)} km`;
        L.marker(midB, {
          interactive: false,
          icon: L.divIcon({
            className: '',
            html: `<div class="rg-route-pill" style="background:#0c1321;border:1px solid ${routeBColor};color:${routeBColor};">${text}</div>`,
          }),
        }).addTo(group);
      }
    }

    fitActiveBounds();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIncident, showRouteA, showRouteB, showMatchRing, ambulances, hospitals, cameras]);

  // "All Hospitals" optional overlay (OFF by default)
  useEffect(() => {
    const grp = allHospitalsLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!showAllHospitals) return;

    hospitals.forEach((h) => {
      if (h.id === selectedIncident?.targetHospitalId) return;
      L.circleMarker([h.lat, h.lon], {
        radius: 5,
        color: '#f59e0b',
        weight: 1.5,
        fillColor: '#f59e0b',
        fillOpacity: 0.5,
      })
        .bindPopup(
          `<div class="text-xs"><strong>${escapeHtml(h.name)}</strong> (MOCK)<br/>Trauma: ${h.trauma === null ? 'unknown' : h.trauma ? 'Yes' : 'No'} (MOCK) · Beds: ${h.beds ?? 'unknown'} (MOCK)</div>`,
          { className: 'rg-popup' }
        )
        .addTo(grp);
    });
  }, [showAllHospitals, hospitals, selectedIncident?.targetHospitalId]);

  // Show the full simulated transport: ambulance -> crash -> accepted hospital.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!motionPlaying || !selectedIncident?.routeA?.coordinates.length) {
      if (motionMarkerRef.current) {
        motionMarkerRef.current.remove();
        motionMarkerRef.current = null;
      }
      setMotionPhase((phase) => phase === 'Arrived' || phase === 'At scene' ? phase : 'Idle');
      return;
    }

    const routeA = motionPath(selectedIncident.routeA.coordinates);
    const targetState = selectedIncident.hospitals.find(
      (hospital) => hospital.hospitalId === selectedIncident.targetHospitalId
    )?.status;
    const accepted = ['ACCEPTED', 'PREPARING', 'READY'].includes(targetState || '');
    const routeB = accepted && selectedIncident.routeB?.coordinates.length
      ? motionPath(selectedIncident.routeB.coordinates)
      : null;
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const marker = L.marker(routeA[0], {
      zIndexOffset: 900,
      icon: L.divIcon({
        className: '',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%)">
          ${buildAmbulanceSvg('#a78bfa')}
          <span id="rg-motion-phase" style="margin-top:2px;background:#0c1321;border:1px solid #a78bfa;color:#ddd6fe;font-size:9px;padding:1px 5px;border-radius:9999px;font-family:JetBrains Mono,monospace;">SIMULATED</span>
        </div>`,
      }),
    }).addTo(map);
    motionMarkerRef.current = marker;

    const animate = (points: [number, number][], phase: string, complete: () => void) => {
      let index = 0;
      setMotionPhase(phase);
      const tick = () => {
        if (cancelled) return;
        marker.setLatLng(points[index]);
        const phaseTag = marker.getElement()?.querySelector('#rg-motion-phase');
        if (phaseTag) phaseTag.textContent = `SIMULATED · ${phase}`;
        if (index >= points.length - 1) {
          complete();
          return;
        }
        index += 1;
        timeout = setTimeout(tick, 85);
      };
      tick();
    };
    animate(routeA, 'En route to crash', () => {
      setMotionPhase('At scene');
      if (!routeB) {
        setMotionPlaying(false);
        return;
      }
      timeout = setTimeout(() => animate(routeB, 'Transporting', () => {
        setMotionPhase('Arrived');
        setMotionPlaying(false);
      }), 700);
    });

    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
      marker.remove();
      motionMarkerRef.current = null;
    };
  }, [motionPlaying, selectedIncident]);

  const topFourHospitals = useMemo(() => {
    if (!selectedIncident) return [];
    return selectedIncident.hospitals.slice(0, 4);
  }, [selectedIncident]);

  return (
    <div className={`relative flex h-full w-full overflow-hidden ${compactMode ? 'rounded-xl' : ''}`}>
      {/* Mobile toggle button when sidebar collapsed */}
      {!compactMode && !sidebarOpen && (
        <button
          onClick={() => setSidebarOpen(true)}
          className="rg-panel absolute left-3 top-3 z-[450] flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-200 shadow-xl"
        >
          <PanelLeftOpen className="h-4 w-4 text-sky-400" />
          <span>Dispatch Panel</span>
        </button>
      )}

      {/* LEFT SIDEBAR (385px desktop, drawer on mobile) */}
      {!compactMode && <aside
        className={`rg-panel rg-scroll z-[440] flex h-full shrink-0 flex-col border-r transition-all duration-200 ${
          sidebarOpen
            ? 'w-full sm:w-[385px] absolute sm:relative inset-y-0 left-0'
            : 'w-0 overflow-hidden border-r-0'
        }`}
      >
        {/* Dispatch Simulation Controls */}
        <div className="border-b border-slate-700/35 p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Camera className="h-3.5 w-3.5 text-sky-400" />
              <span>Dispatch Simulation</span>
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-2">
            <select
              value={selectedCamera}
              onChange={(e) => onChangeCamera(e.target.value as CameraPreset['id'])}
              className="w-full rounded-lg border border-slate-700/60 bg-[#060a13] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-400"
            >
              {cameras.map((cam) => (
                <option key={cam.id} value={cam.id}>
                  {cam.label}
                </option>
              ))}
            </select>

            <select
              value={selectedSeverity}
              onChange={(e) => onChangeSeverity(e.target.value as SeverityLevel)}
              className="tabular-mono w-full rounded-lg border border-slate-700/60 bg-[#060a13] px-2.5 py-1.5 text-[11px] text-slate-200 outline-none focus:border-sky-400"
            >
              <option value="HIGH_CONFIDENCE_CRASH_CANDIDATE">
                HIGH_CONFIDENCE_CRASH_CANDIDATE
              </option>
              <option value="SUSPECTED_CRASH">SUSPECTED_CRASH</option>
            </select>

            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                onClick={onSimulateCrash}
                disabled={simBusy}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg shadow-red-600/20 hover:bg-red-500 disabled:opacity-60"
              >
                <Siren className="h-3.5 w-3.5" />
                <span>{simBusy ? 'Routing...' : 'Simulate Crash'}</span>
              </button>
              <button
                onClick={onOpenCitizenModal}
                className="flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/25"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Citizen Report</span>
              </button>
              <button
                onClick={onReset}
                title="Reset session"
                className="rounded-lg border border-slate-700/60 bg-slate-800/60 p-1.5 text-slate-300 hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Active Incidents List */}
        <div className="rg-scroll flex-1 space-y-2.5 overflow-y-auto p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Active Incidents ({incidents.length})</span>
            <span className="text-[10px] font-normal text-[#a9b6c9]">Select to inspect</span>
          </div>

          {incidents.length === 0 && (
            <div className="rg-card rounded-xl p-4 text-center text-xs text-slate-400">
              No active incidents. Trigger <strong className="text-slate-200">Simulate Crash</strong>{' '}
              or submit a <strong className="text-sky-300">Citizen Report</strong>.
            </div>
          )}

          {incidents.map((inc) => {
            const isSelected = selectedIncident?.id === inc.id;
            const isRouted = inc.hospitals.some((h) =>
              ['ACCEPTED', 'PREPARING', 'READY'].includes(h.status)
            );
            const isHigh = inc.severity === 'HIGH_CONFIDENCE_CRASH_CANDIDATE';

            return (
              <div
                key={inc.id}
                onClick={() => onSelectIncident(inc.id)}
                className={`rg-card cursor-pointer rounded-xl p-3 transition-all ${
                  isSelected
                    ? 'border-sky-400/60 ring-1 ring-sky-400/30'
                    : 'hover:border-slate-500/40'
                }`}
              >
                {/* Badges Header */}
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                  <span className="tabular-mono text-xs font-bold text-slate-100">
                    {inc.id}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        isHigh
                          ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {isHigh ? 'HIGH' : 'SUSPECTED'}
                    </span>
                    <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                      {inc.source}
                    </span>
                    {isRouted && (
                      <span className="rounded bg-emerald-500/20 border border-emerald-500/35 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        ROUTED
                      </span>
                    )}
                  </div>
                </div>

                {/* Metadata */}
                <div className="tabular-mono text-[11px] text-slate-400">
                  {fmtNum(inc.lat, 4)}, {fmtNum(inc.lon, 4)} ·{' '}
                  <span className="text-slate-200 font-sans">{inc.vehicles}</span>
                </div>
                {inc.preAlertLevel && (
                  <div className="mt-1 text-[10px] font-semibold text-red-300">
                    {inc.preAlertLevel}
                  </div>
                )}

                {/* Pending Human Review Controls */}
                {inc.reviewStatus === 'PENDING_REVIEW' && (
                  <div
                    className="mt-2 flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => onReviewIncident(inc.id, 'CONFIRMED')}
                      className="flex flex-1 items-center justify-center gap-1 rounded-md bg-emerald-600/25 border border-emerald-500/40 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-600/40"
                    >
                      <CheckCircle2 className="h-3 w-3" /> Confirm Crash
                    </button>
                    <button
                      onClick={() => onReviewIncident(inc.id, 'DISMISSED')}
                      className="flex flex-1 items-center justify-center gap-1 rounded-md bg-slate-800 border border-slate-700 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700"
                    >
                      <XCircle className="h-3 w-3" /> Dismiss
                    </button>
                  </div>
                )}

                {/* Selected Incident: Top 4 Nearby Hospitals + Dispatch Motion */}
                {isSelected && (
                  <div
                    className="mt-3 border-t border-slate-700/40 pt-2.5 space-y-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                        Top 4 Nearby Hospitals (MOCK)
                      </span>
                      <button
                        onClick={() => setMotionPlaying((p) => !p)}
                        disabled={!inc.routeA?.coordinates.length}
                        className="flex items-center gap-1 rounded-md border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
                      >
                        {motionPlaying ? (
                          <>
                            <Pause className="h-2.5 w-2.5" /> Pause Motion
                          </>
                        ) : (
                          <>
                            <Play className="h-2.5 w-2.5" /> Preview Full Dispatch
                          </>
                        )}
                      </button>
                    </div>
                    {motionPhase !== 'Idle' && (
                      <div className="text-[10px] text-violet-200" aria-live="polite">
                        Dispatch phase: <span className="font-semibold">{motionPhase}</span>
                        {!['ACCEPTED', 'PREPARING', 'READY'].includes(
                          inc.hospitals.find((hospital) => hospital.hospitalId === inc.targetHospitalId)?.status || ''
                        ) && motionPhase === 'At scene' ? ' · waiting for hospital acceptance' : ''}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {topFourHospitals.map((hs) => {
                        const meta = hospitals.find((h) => h.id === hs.hospitalId);
                        const isTarget = inc.targetHospitalId === hs.hospitalId;
                        return (
                          <div
                            key={hs.hospitalId}
                            className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                              isTarget
                                ? 'border-emerald-500/40 bg-emerald-950/20'
                                : 'border-slate-700/45 bg-[#060a13]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-slate-100 truncate">
                                {meta?.name ?? hs.hospitalId}
                              </span>
                              <span className="tabular-mono shrink-0 text-[10px] text-slate-400">
                                {fmtNum(hs.straightDistKm, 2)} km
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center justify-between gap-1">
                              <span
                                className={`tabular-mono text-[10px] font-semibold ${
                                  hs.status === 'BUSY'
                                    ? 'text-red-400'
                                    : hs.status === 'READY' || hs.status === 'ACCEPTED'
                                    ? 'text-emerald-300'
                                    : 'text-amber-300'
                                }`}
                              >
                                {hs.status}
                              </span>

                              <div className="flex items-center gap-1">
                                {(hs.status === 'STANDBY' || hs.status === 'SENT') && (
                                  <>
                                    <button
                                      onClick={() =>
                                        onHospitalAction(inc.id, hs.hospitalId, 'ACCEPTED')
                                      }
                                      className="rounded bg-emerald-600/80 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                                    >
                                      Accept
                                    </button>
                                    <button
                                      onClick={() =>
                                        onHospitalAction(inc.id, hs.hospitalId, 'BUSY')
                                      }
                                      className="rounded bg-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-red-600/70"
                                    >
                                      Busy
                                    </button>
                                  </>
                                )}
                                {hs.status === 'ACCEPTED' && (
                                  <button
                                    onClick={() =>
                                      onHospitalAction(inc.id, hs.hospitalId, 'PREPARING')
                                    }
                                    className="rounded bg-sky-600/80 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-sky-500"
                                  >
                                    Preparing
                                  </button>
                                )}
                                {hs.status === 'PREPARING' && (
                                  <button
                                    onClick={() =>
                                      onHospitalAction(inc.id, hs.hospitalId, 'READY')
                                    }
                                    className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                                  >
                                    Ready
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>}

      {/* RIGHT MAP STAGE */}
      <main className="relative flex-1 h-full bg-[#060a13]">
        <div ref={mapContainerRef} className="h-full w-full" />

        {/* Floating Map Toggle Chips */}
        <div className="pointer-events-none absolute left-3 right-14 top-3 z-[400] flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setShowRouteA((v) => !v)}
            className={`pointer-events-auto rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
              showRouteA
                ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                : 'border-slate-700/60 bg-[#0c1321]/85 text-slate-400'
            }`}
          >
            Route A: Amb → Crash
          </button>
          <button
            onClick={() => setShowRouteB((v) => !v)}
            className={`pointer-events-auto rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
              showRouteB
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : 'border-slate-700/60 bg-[#0c1321]/85 text-slate-400'
            }`}
          >
            Route B: Crash → Hosp
          </button>
          <button
            onClick={() => setShowMatchRing((v) => !v)}
            className={`pointer-events-auto rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
              showMatchRing
                ? 'border-red-400/50 bg-red-500/20 text-red-200'
                : 'border-slate-700/60 bg-[#0c1321]/85 text-slate-400'
            }`}
          >
            150m Match Ring
          </button>
          <button
            onClick={() => setShowAllHospitals((v) => !v)}
            className={`pointer-events-auto rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
              showAllHospitals
                ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                : 'border-slate-700/60 bg-[#0c1321]/85 text-slate-400'
            }`}
          >
            All Hospitals ({hospitals.length})
          </button>
          <button
            onClick={fitActiveBounds}
            className="pointer-events-auto flex items-center gap-1 rounded-full border border-slate-700/60 bg-[#0c1321]/85 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-400/50"
          >
            <Crosshair className="h-3 w-3 text-sky-400" />
            <span>Fit Route</span>
          </button>
          <button
            onClick={() => setDarkMap((v) => !v)}
            className="pointer-events-auto flex items-center gap-1 rounded-full border border-slate-700/60 bg-[#0c1321]/85 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500"
          >
            {darkMap ? (
              <>
                <Sun className="h-3 w-3 text-amber-300" />
                <span>Light Map</span>
              </>
            ) : (
              <>
                <Moon className="h-3 w-3 text-sky-300" />
                <span>Dark Map</span>
              </>
            )}
          </button>
        </div>

        {/* Bottom 3-Card Translucent Telemetry Dock */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[400] space-y-1.5">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            {/* Route A Telemetry */}
            <div className="rg-panel pointer-events-auto rounded-xl border px-3 py-2.5">
              <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-sky-300">
                <span>Route A · Amb → Crash</span>
                <span className="tabular-mono rounded bg-sky-500/15 px-1.5 py-0.5 text-[9.5px]">
                  {selectedIncident?.routeA?.engine ?? 'IDLE'}
                </span>
              </div>
              <div className="tabular-mono mt-1 flex items-baseline gap-2 text-base font-bold text-slate-100">
                <span>
                  {selectedIncident?.routeA
                    ? `${fmtNum(selectedIncident.routeA.durationMin, 1)} min`
                    : '-- min'}
                </span>
                <span className="text-xs font-normal text-slate-400">
                  {selectedIncident?.routeA
                    ? `${fmtNum(selectedIncident.routeA.distanceKm, 2)} km`
                    : '-- km'}
                </span>
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-400 truncate">
                Unit: {selectedIncident?.assignedAmbulanceId ?? 'Unassigned'}
              </div>
            </div>

            {/* Route B Telemetry */}
            <div className="rg-panel pointer-events-auto rounded-xl border px-3 py-2.5">
              <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300">
                <span>Route B · Crash → Hosp</span>
                <span className="tabular-mono rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px]">
                  {selectedIncident?.routeB?.engine ?? 'IDLE'}
                </span>
              </div>
              <div className="tabular-mono mt-1 flex items-baseline gap-2 text-base font-bold text-slate-100">
                <span>
                  {selectedIncident?.routeB
                    ? `${fmtNum(selectedIncident.routeB.durationMin, 1)} min`
                    : '-- min'}
                </span>
                <span className="text-xs font-normal text-slate-400">
                  {selectedIncident?.routeB
                    ? `${fmtNum(selectedIncident.routeB.distanceKm, 2)} km`
                    : '-- km'}
                </span>
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-400 truncate">
                Target:{' '}
                {hospitals.find((h) => h.id === selectedIncident?.targetHospitalId)
                  ?.name ?? 'Pending'}
              </div>
            </div>

            {/* Software Timing Strip */}
            <div className="rg-panel pointer-events-auto rounded-xl border px-3 py-2.5">
              <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-violet-300">
                <span className="flex items-center gap-1">
                  <Activity className="h-3 w-3" /> Software Timing
                </span>
                <span className="tabular-mono rounded bg-violet-500/20 px-1.5 py-0.5 text-[9.5px] text-violet-200">
                  STATIC_OSM_ESTIMATE
                </span>
              </div>
              <div className="tabular-mono mt-1.5 grid grid-cols-4 gap-1 text-center text-[11px]">
                <div className="rounded bg-[#060a13]/70 py-1">
                  <div className="text-[9px] text-slate-400">intake</div>
                  <div className="font-semibold text-violet-200">
                    {selectedIncident?.timing.intake ?? 0}ms
                  </div>
                </div>
                <div className="rounded bg-[#060a13]/70 py-1">
                  <div className="text-[9px] text-slate-400">corr</div>
                  <div className="font-semibold text-violet-200">
                    {selectedIncident?.timing.corr ?? 0}ms
                  </div>
                </div>
                <div className="rounded bg-[#060a13]/70 py-1">
                  <div className="text-[9px] text-slate-400">route</div>
                  <div className="font-semibold text-violet-200">
                    {selectedIncident?.timing.route ?? 0}ms
                  </div>
                </div>
                <div className="rounded bg-[#060a13]/70 py-1">
                  <div className="text-[9px] text-slate-400">alert</div>
                  <div className="font-semibold text-violet-200">
                    {selectedIncident?.timing.alert ?? 0}ms
                  </div>
                </div>
              </div>
              <div className="mt-1 text-[10px] text-slate-400 truncate">
                No live traffic · Public OSRM demo · Human review tracked separately
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
