import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AuditComparisonRow,
  CameraPreset,
  ConnectionMode,
  HospitalDispatchStatus,
  HospitalRecord,
  Incident,
  IncidentHospitalState,
  SeverityLevel,
  TabId,
  TimelineLogEntry,
} from './types';
import {
  CAMERAS,
  FALLBACK_HOSPITALS,
  SEEDED_AMBULANCES,
} from './data/mockData';
import { fetchOsrmRoute, fmtNum, haversineMeters } from './utils/geoOsrm';
import {
  postFlaskAck,
  postFlaskEvent,
  postFlaskReview,
  probeFlaskBackend,
  getFlaskIncidentRoute,
} from './services/api';
import { TopBar } from './components/TopBar';
import { CommandMapTab } from './components/CommandMapTab';
import { HospitalInboxTab } from './components/HospitalInboxTab';
import { YoloDetectorTab } from './components/YoloDetectorTab';
import { AuditLogsTab } from './components/AuditLogsTab';
import { CitizenModal } from './components/CitizenModal';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('map');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [connectionMode, setConnectionMode] =
    useState<ConnectionMode>('PREVIEW MODE');

  const [hospitals, setHospitals] = useState<HospitalRecord[]>(FALLBACK_HOSPITALS);
  const [ambulances, setAmbulances] = useState(SEEDED_AMBULANCES);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);

  const [selectedCamera, setSelectedCamera] =
    useState<CameraPreset['id']>('CAMERA_01');
  const [selectedSeverity, setSelectedSeverity] = useState<SeverityLevel>(
    'HIGH_CONFIDENCE_CRASH_CANDIDATE'
  );
  const [citizenModalOpen, setCitizenModalOpen] = useState(false);
  const [simBusy, setSimBusy] = useState(false);

  const [comparisons, setComparisons] = useState<AuditComparisonRow[]>([]);
  const [logs, setLogs] = useState<TimelineLogEntry[]>([
    {
      id: 'init-1',
      timestamp: new Date().toLocaleTimeString(),
      level: 'SYSTEM',
      message:
        'RoadGuard Tactical Command initialized. Ready for simulation or Flask telemetry.',
    },
  ]);

  const [focusCoords, setFocusCoords] = useState<{
    lat: number;
    lon: number;
    zoom?: number;
    ts: number;
  } | null>(null);

  const incidentSeqRef = useRef(1);

  const appendLog = useCallback(
    (level: TimelineLogEntry['level'], message: string) => {
      const entry: TimelineLogEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toLocaleTimeString(),
        level,
        message,
      };
      setLogs((prev) => [...prev, entry].slice(-200));
    },
    []
  );

  // Probe Flask backend on load or URL change
  const runProbe = useCallback(
    async (baseUrl: string) => {
      const res = await probeFlaskBackend(baseUrl);
      if (res.live) {
        setConnectionMode('FLASK LIVE');
        if (res.hospitals) setHospitals(res.hospitals);
        if (res.ambulances) setAmbulances(res.ambulances);
        if (res.incidents) {
          const withRoutes = await Promise.all(res.incidents.map(async (incident) => {
            const routeData = await getFlaskIncidentRoute(baseUrl, incident.id);
            if (!routeData) return incident;
            const normalizeRoute = (leg: any) => leg && Array.isArray(leg.coordinates) ? {
              coordinates: leg.coordinates,
              alternatives: [],
              distanceKm: Number(leg.distance_m || 0) / 1000,
              durationMin: Number(leg.duration_s || 0) / 60,
              engine: String(leg.engine || '').toLowerCase().includes('straight')
                ? 'STRAIGHT_LINE_FALLBACK' as const : 'OSRM' as const,
              cached: String(leg.engine || '').toLowerCase().includes('cached'),
            } : null;
            return {
              ...incident,
              assignedAmbulanceId: routeData.ambulance?.id || incident.assignedAmbulanceId,
              routeA: normalizeRoute(routeData.leg_a),
              routeB: normalizeRoute(routeData.leg_b),
            };
          }));
          setIncidents(withRoutes);
          if (withRoutes.length) setSelectedIncidentId(withRoutes[0].id);
        }
        appendLog('SYSTEM', `Connected to Flask backend (${baseUrl || 'same-origin'}).`);
      } else {
        setConnectionMode(baseUrl ? 'STANDALONE PREVIEW' : 'PREVIEW MODE');
        setHospitals(FALLBACK_HOSPITALS);
        appendLog(
          'WARN',
          'Flask backend unreachable; running in Preview Mode with seeded MOCK datasets.'
        );
      }
    },
    [appendLog]
  );

  useEffect(() => {
    runProbe(apiBaseUrl);
  }, [apiBaseUrl, runProbe]);

  // Rank hospitals by Haversine and pick fastest ambulance from top-3 OSRM shortlist
  const computeDispatchRoutes = useCallback(
    async (
      incidentId: string,
      lat: number,
      lon: number,
      initialSentCount: number
    ) => {
      const tRouteStart = performance.now();

      // 1. Sort hospitals by straight-line distance
      const rankedHospitals: IncidentHospitalState[] = hospitals
        .map((h) => ({
          hospitalId: h.id,
          status: 'STANDBY' as HospitalDispatchStatus,
          straightDistKm: haversineMeters(lat, lon, h.lat, h.lon) / 1000,
          roadDistKm: null,
          roadEtaMin: null,
        }))
        .sort((a, b) => a.straightDistKm - b.straightDistKm);

      for (let i = 0; i < Math.min(initialSentCount, rankedHospitals.length); i++) {
        rankedHospitals[i].status = 'SENT';
      }

      // 2. Shortlist top 3 available ambulances by Haversine, evaluate via OSRM
      const availAmbs = ambulances
        .filter((a) => a.available)
        .map((a) => ({
          amb: a,
          straightKm: haversineMeters(lat, lon, a.lat, a.lon) / 1000,
        }))
        .sort((a, b) => a.straightKm - b.straightKm);

      const nearestHaversine = availAmbs[0];
      const shortlist = availAmbs.slice(0, 3);

      const evaluated = await Promise.all(
        shortlist.map(async (item) => ({
          amb: item.amb,
          route: await fetchOsrmRoute(item.amb.lat, item.amb.lon, lat, lon),
        }))
      );

      evaluated.sort((a, b) => a.route.durationMin - b.route.durationMin);
      const bestAmb = evaluated[0];

      // 3. Route B to top standby hospital
      const targetHospState = rankedHospitals[0];
      const targetHospMeta = hospitals.find(
        (h) => h.id === targetHospState?.hospitalId
      );

      const routeB = targetHospMeta
        ? await fetchOsrmRoute(lat, lon, targetHospMeta.lat, targetHospMeta.lon)
        : null;

      if (targetHospState && routeB) {
        targetHospState.roadDistKm = routeB.distanceKm;
        targetHospState.roadEtaMin = routeB.durationMin;
      }

      const routeMs = Math.round(performance.now() - tRouteStart);

      // Record Session-Only Ambulance Selection Comparison
      if (nearestHaversine && bestAmb) {
        setComparisons((prev) => [
          {
            id: `${incidentId}-${Date.now()}`,
            incidentId,
            timestamp: new Date().toLocaleTimeString(),
            nearestHaversineId: nearestHaversine.amb.id,
            nearestHaversineKm: nearestHaversine.straightKm,
            fastestRoadId: bestAmb.amb.id,
            fastestRoadMin: bestAmb.route.durationMin,
            differed: nearestHaversine.amb.id !== bestAmb.amb.id,
            engine: bestAmb.route.engine,
          },
          ...prev,
        ]);
      }

      return {
        assignedAmbulanceId: bestAmb?.amb.id ?? null,
        targetHospitalId: targetHospMeta?.id ?? null,
        routeA: bestAmb?.route ?? null,
        routeB,
        hospitals: rankedHospitals,
        routeMs,
      };
    },
    [ambulances, hospitals]
  );

  // Core creation + 150m Haversine correlation engine
  const ingestEvent = useCallback(
    async (params: {
      source: 'SIMULATED' | 'CITIZEN';
      cameraId: string | null;
      lat: number;
      lon: number;
      severity: SeverityLevel;
      vehicles: string;
      injuriesObserved?: 'yes' | 'unknown' | 'no';
      notes?: string;
    }) => {
      setSimBusy(true);
      const tIntakeStart = performance.now();

      try {
        const tCorrStart = performance.now();
        // Check 150m Haversine correlation against non-dismissed incidents
        const match = incidents.find(
          (inc) =>
            inc.reviewStatus !== 'DISMISSED' &&
            haversineMeters(params.lat, params.lon, inc.lat, inc.lon) <= 150
        );
        const corrMs = Math.max(1, Math.round(performance.now() - tCorrStart));

        if (match) {
          const upgraded: Incident = {
            ...match,
            source: match.source === params.source ? match.source : 'BOTH',
            severity: 'HIGH_CONFIDENCE_CRASH_CANDIDATE',
            preAlertLevel: 'LEVEL-1 PRE-ALERT',
            injuriesObserved: params.injuriesObserved ?? match.injuriesObserved,
            notes: params.notes
              ? `${match.notes ? `${match.notes} | ` : ''}${params.notes}`
              : match.notes,
            hospitals: match.hospitals.map((h, idx) =>
              idx < 2 && h.status === 'STANDBY' ? { ...h, status: 'SENT' } : h
            ),
          };

          setIncidents((prev) =>
            prev.map((i) => (i.id === match.id ? upgraded : i))
          );
          setSelectedIncidentId(match.id);
          appendLog(
            'ALERT',
            `150m correlation matched ${match.id} -> source=${upgraded.source}, upgraded to HIGH + LEVEL-1 PRE-ALERT, top 2 hospitals SENT.`
          );
          return;
        }

        const newId = `INC-${String(incidentSeqRef.current++).padStart(3, '0')}`;
        const intakeMs = Math.max(2, Math.round(performance.now() - tIntakeStart));

        const routed = await computeDispatchRoutes(
          newId,
          params.lat,
          params.lon,
          params.severity === 'HIGH_CONFIDENCE_CRASH_CANDIDATE' ? 2 : 1
        );

        const tAlertStart = performance.now();
        let serverIncident: Record<string, any> | null = null;
        if (connectionMode === 'FLASK LIVE') {
          serverIncident = await postFlaskEvent(apiBaseUrl, {
            event_id: `RG-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
            event_type: params.source === 'CITIZEN' ? 'CITIZEN_REPORT' : 'POTENTIAL_CRASH',
            state: params.severity,
            camera_id: params.cameraId,
            location: { lat: params.lat, lon: params.lon },
            vehicle_ids: params.vehicles.split(',').map((v) => v.trim()).filter(Boolean),
            notes: params.notes ?? '',
            source: 'simulated',
          });
        }
        const alertMs = Math.max(1, Math.round(performance.now() - tAlertStart));
        const incidentId = String(serverIncident?.id || newId);
        const serverAlerts = Array.isArray(serverIncident?.alerts) ? serverIncident.alerts : [];
        const recommendedHospitalId = serverIncident?.assigned_hospital_id ||
          serverAlerts[0]?.hospital_id || routed.targetHospitalId;
        let routeB = routed.routeB;
        if (recommendedHospitalId && recommendedHospitalId !== routed.targetHospitalId) {
          const recommendedHospital = hospitals.find((hospital) => hospital.id === recommendedHospitalId);
          if (recommendedHospital) {
            routeB = await fetchOsrmRoute(
              params.lat, params.lon, recommendedHospital.lat, recommendedHospital.lon,
            );
          }
        }
        const syncedHospitals = routed.hospitals.map((hospitalState) => {
          const serverAlert = serverAlerts.find((alert: any) => alert.hospital_id === hospitalState.hospitalId);
          if (!serverAlert) return hospitalState;
          const state = String(serverAlert.state || '').toUpperCase();
          return {
            ...hospitalState,
            status: state === 'ACCEPTED' ? 'ACCEPTED' as const :
              state === 'BUSY' ? 'BUSY' as const : state === 'SENT' ? 'SENT' as const : hospitalState.status,
            roadDistKm: Number(serverAlert.distance_km || hospitalState.roadDistKm || 0),
            roadEtaMin: Number(serverAlert.est_road_minutes || hospitalState.roadEtaMin || 0),
          };
        }).sort((a, b) => {
          const aAlerted = serverAlerts.some((alert: any) => alert.hospital_id === a.hospitalId);
          const bAlerted = serverAlerts.some((alert: any) => alert.hospital_id === b.hospitalId);
          return Number(bAlerted) - Number(aAlerted) || a.straightDistKm - b.straightDistKm;
        });

        const created: Incident = {
          id: incidentId,
          createdAt: new Date().toISOString(),
          cameraId: params.cameraId,
          lat: params.lat,
          lon: params.lon,
          severity: params.severity,
          preAlertLevel:
            params.severity === 'HIGH_CONFIDENCE_CRASH_CANDIDATE'
              ? 'LEVEL-1 PRE-ALERT'
              : null,
          source: params.source,
          reviewStatus: connectionMode === 'FLASK LIVE' && params.severity === 'HIGH_CONFIDENCE_CRASH_CANDIDATE'
            ? 'CONFIRMED' : 'PENDING_REVIEW',
          vehicles: params.vehicles,
          injuriesObserved: params.injuriesObserved,
          notes: params.notes ?? '',
          assignedAmbulanceId: routed.assignedAmbulanceId,
          targetHospitalId: recommendedHospitalId,
          routeA: routed.routeA,
          routeB,
          hospitals: syncedHospitals,
          timing: {
            intake: intakeMs,
            corr: corrMs,
            route: routed.routeMs,
            alert: alertMs,
          },
        };

        setIncidents((prev) => [created, ...prev]);
        setSelectedIncidentId(incidentId);
        appendLog(
          'ALERT',
          `${incidentId} created (${params.source}, ${params.severity}) at ${fmtNum(
            params.lat,
            4
          )}, ${fmtNum(params.lon, 4)}. Assigned ${routed.assignedAmbulanceId}.`
        );
      } finally {
        setSimBusy(false);
      }
    },
    [
      apiBaseUrl,
      appendLog,
      computeDispatchRoutes,
      connectionMode,
      incidents,
    ]
  );

  const handleSimulateCrash = () => {
    const cam = CAMERAS.find((c) => c.id === selectedCamera) ?? CAMERAS[0];
    ingestEvent({
      source: 'SIMULATED',
      cameraId: cam.id,
      lat: cam.lat,
      lon: cam.lon,
      severity: selectedSeverity,
      vehicles: cam.defaultVehicles,
    });
  };

  const handleCitizenSubmit = (data: {
    vehicles: string;
    lat: number;
    lon: number;
    injuriesObserved: 'yes' | 'unknown' | 'no';
    notes: string;
  }) => {
    ingestEvent({
      source: 'CITIZEN',
      cameraId: null,
      lat: data.lat,
      lon: data.lon,
      severity:
        data.injuriesObserved === 'yes'
          ? 'HIGH_CONFIDENCE_CRASH_CANDIDATE'
          : 'SUSPECTED_CRASH',
      vehicles: data.vehicles,
      injuriesObserved: data.injuriesObserved,
      notes: data.notes,
    });
  };

  const handleReviewIncident = async (
    id: string,
    status: 'CONFIRMED' | 'DISMISSED'
  ) => {
    setIncidents((prev) =>
      prev.map((inc) => (inc.id === id ? { ...inc, reviewStatus: status } : inc))
    );
    appendLog('INFO', `Operator marked ${id} as ${status}.`);
    if (connectionMode === 'FLASK LIVE') {
      await postFlaskReview(apiBaseUrl, id, status);
    }
  };

  // Hospital Accept / Busy (auto-escalation + Route B re-route) / Preparing / Ready
  const handleHospitalAction = async (
    incidentId: string,
    hospitalId: string,
    nextStatus: HospitalDispatchStatus
  ) => {
    const targetInc = incidents.find((i) => i.id === incidentId);
    if (!targetInc) return;

    const updatedHospitals = targetInc.hospitals.map((h) =>
      h.hospitalId === hospitalId ? { ...h, status: nextStatus } : h
    );

    let nextTargetHospitalId = targetInc.targetHospitalId;
    let nextRouteB = targetInc.routeB;

    if (nextStatus === 'ACCEPTED') {
      nextTargetHospitalId = hospitalId;
      const meta = hospitals.find((h) => h.id === hospitalId);
      if (meta && targetInc.targetHospitalId !== hospitalId) {
        nextRouteB = await fetchOsrmRoute(
          targetInc.lat,
          targetInc.lon,
          meta.lat,
          meta.lon
        );
      }
      appendLog('INFO', `${incidentId}: Hospital ${hospitalId} ACCEPTED dispatch.`);
    } else if (nextStatus === 'BUSY') {
      const nextStandby = updatedHospitals.find(
        (h) => h.hospitalId !== hospitalId && h.status !== 'BUSY'
      );
      if (nextStandby) {
        if (nextStandby.status === 'STANDBY') nextStandby.status = 'SENT';
        nextTargetHospitalId = nextStandby.hospitalId;
        const meta = hospitals.find((h) => h.id === nextStandby.hospitalId);
        if (meta) {
          nextRouteB = await fetchOsrmRoute(
            targetInc.lat,
            targetInc.lon,
            meta.lat,
            meta.lon
          );
          nextStandby.roadDistKm = nextRouteB.distanceKm;
          nextStandby.roadEtaMin = nextRouteB.durationMin;
        }
        appendLog(
          'WARN',
          `${incidentId}: ${hospitalId} marked BUSY. Auto-escalated Route B to ${nextStandby.hospitalId}.`
        );
      }
    } else {
      appendLog('INFO', `${incidentId}: ${hospitalId} transitioned to ${nextStatus}.`);
    }

    setIncidents((prev) =>
      prev.map((inc) =>
        inc.id === incidentId
          ? {
              ...inc,
              hospitals: updatedHospitals,
              targetHospitalId: nextTargetHospitalId,
              routeB: nextRouteB,
            }
          : inc
      )
    );

    if (connectionMode === 'FLASK LIVE' && (nextStatus === 'ACCEPTED' || nextStatus === 'BUSY')) {
      await postFlaskAck(apiBaseUrl, incidentId, hospitalId, nextStatus);
    }
  };

  const handleReset = () => {
    setIncidents([]);
    setSelectedIncidentId(null);
    setComparisons([]);
    incidentSeqRef.current = 1;
    appendLog('SYSTEM', 'Session reset by command operator.');
  };

  const activeIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0] ?? null,
    [incidents, selectedIncidentId]
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#060a13] text-slate-100">
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        connectionMode={connectionMode}
        apiBaseUrl={apiBaseUrl}
        onSaveApiBaseUrl={setApiBaseUrl}
        incidentCount={incidents.filter((i) => i.reviewStatus !== 'DISMISSED').length}
      />

      <div className="relative flex-1 overflow-hidden">
        {activeTab === 'map' && (
          <CommandMapTab
            incidents={incidents}
            selectedIncidentId={selectedIncidentId}
            onSelectIncident={setSelectedIncidentId}
            ambulances={ambulances}
            hospitals={hospitals}
            selectedCamera={selectedCamera}
            onChangeCamera={setSelectedCamera}
            selectedSeverity={selectedSeverity}
            onChangeSeverity={setSelectedSeverity}
            onSimulateCrash={handleSimulateCrash}
            onOpenCitizenModal={() => setCitizenModalOpen(true)}
            onReset={handleReset}
            onReviewIncident={handleReviewIncident}
            onHospitalAction={handleHospitalAction}
            focusCoords={focusCoords}
            simBusy={simBusy}
          />
        )}

        {activeTab === 'inbox' && (
          <HospitalInboxTab
            hospitals={hospitals}
            activeIncident={activeIncident}
            onViewOnMap={(lat, lon) => {
              setActiveTab('map');
              setFocusCoords({ lat, lon, zoom: 15, ts: Date.now() });
            }}
          />
        )}

        {activeTab === 'detector' && <YoloDetectorTab apiBaseUrl={apiBaseUrl} />}

        {activeTab === 'audit' && (
          <AuditLogsTab comparisons={comparisons} logs={logs} />
        )}
      </div>

      <CitizenModal
        open={citizenModalOpen}
        onClose={() => setCitizenModalOpen(false)}
        onSubmit={handleCitizenSubmit}
      />
    </div>
  );
};

export default App;
