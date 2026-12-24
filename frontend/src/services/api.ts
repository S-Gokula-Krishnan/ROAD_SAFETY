import { AmbulanceUnit, CameraPreset, HospitalRecord, Incident } from '../types';

function normalizeBase(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 3000
): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export async function probeFlaskBackend(baseUrl: string): Promise<{
  live: boolean;
  hospitals: HospitalRecord[] | null;
  incidents: Incident[] | null;
  ambulances: AmbulanceUnit[] | null;
  cameras: CameraPreset[] | null;
}> {
  const base = normalizeBase(baseUrl);
  try {
    const [hRes, iRes, aRes, cRes] = await Promise.all([
      fetchWithTimeout(`${base}/hospitals`),
      fetchWithTimeout(`${base}/incidents`),
      fetchWithTimeout(`${base}/ambulances`),
      fetchWithTimeout(`${base}/cameras`),
    ]);
    if (!hRes.ok || !iRes.ok || !aRes.ok || !cRes.ok) {
      return { live: false, hospitals: null, incidents: null, ambulances: null, cameras: null };
    }
    const hospitalsRaw = await hRes.json();
    const incidentsRaw = await iRes.json();
    const ambulancesRaw = await aRes.json();
    const camerasRaw = await cRes.json();

    const hospitals: HospitalRecord[] = Array.isArray(hospitalsRaw)
      ? hospitalsRaw.map((h, idx) => ({
          id: String(h.id || `FLASK-H-${idx}`),
          name: String(h.name || 'Unnamed Facility'),
          lat: Number(h.lat || 0),
          lon: Number(h.lon || 0),
          trauma: typeof h.trauma_capable === 'boolean' ? h.trauma_capable : null,
          beds: h.beds_available !== null && h.beds_available !== undefined && Number.isFinite(Number(h.beds_available))
            ? Number(h.beds_available) : null,
          contact: String(h.contact || ''),
          source: 'FLASK_OSM',
          isMock: true,
        }))
      : [];

    const ambulances: AmbulanceUnit[] = Array.isArray(ambulancesRaw)
      ? ambulancesRaw.map((a, idx) => ({
          id: String(a.id || `FLASK-A-${idx}`),
          name: String(a.name || 'Mock ambulance'),
          lat: Number(a.lat || 0),
          lon: Number(a.lon || 0),
          available: Boolean(a.available),
          isMock: true,
        }))
      : [];

    const cameras: CameraPreset[] = camerasRaw && typeof camerasRaw === 'object' && !Array.isArray(camerasRaw)
      ? Object.entries(camerasRaw).flatMap(([id, raw]: [string, any]) => {
          const lat = Number(raw?.lat);
          const lon = Number(raw?.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
          return [{
            id,
            label: `${id} — ${String(raw.name || 'Simulated junction')}`,
            lat,
            lon,
            defaultVehicles: String(raw.default_vehicles || 'car,motorcycle'),
            simulated: true,
            coordinatesApproximate: Boolean(raw.coordinates_approximate),
            roadSnapped: Boolean(raw.road_snapped ?? raw.snapped),
            snapDistanceM: Number.isFinite(Number(raw.snap_distance_m)) ? Number(raw.snap_distance_m) : null,
          }];
        })
      : [];

    const incidents: Incident[] = Array.isArray(incidentsRaw)
      ? incidentsRaw.map((raw: any) => {
          const event = raw.event || {};
          const state = String(raw.state || event.state || 'SUSPECTED').toUpperCase();
          const alerts = Array.isArray(raw.alerts) ? raw.alerts : [];
          const citizen = event.event_type === 'CITIZEN_REPORT';
          return {
            id: String(raw.id),
            createdAt: String(raw.received_at || new Date().toISOString()),
            cameraId: raw.camera_id ? String(raw.camera_id) : null,
            lat: Number(raw.lat || 0), lon: Number(raw.lon || 0),
            severity: state.includes('HIGH') ? 'HIGH_CONFIDENCE_CRASH_CANDIDATE' : 'SUSPECTED_CRASH',
            preAlertLevel: state.includes('HIGH') ? 'LEVEL-1 PRE-ALERT' : null,
            source: citizen ? 'CITIZEN' : event.source === 'detector' ? 'DETECTOR' : 'SIMULATED',
            reviewStatus: raw.status === 'DISMISSED' ? 'DISMISSED' :
              raw.status === 'PENDING_REVIEW' ? 'PENDING_REVIEW' : 'CONFIRMED',
            vehicles: Array.isArray(event.vehicle_ids) ? event.vehicle_ids.join(',') : '',
            notes: String(event.notes || ''),
            assignedAmbulanceId: null,
            targetHospitalId: raw.assigned_hospital_id || null,
            routeA: null, routeB: null,
            hospitals: alerts.map((alert: any) => ({
              hospitalId: String(alert.hospital_id),
              status: alert.state === 'SENT' ? 'SENT' :
                alert.state === 'ACCEPTED' ? 'ACCEPTED' :
                alert.state === 'BUSY' ? 'BUSY' :
                alert.state === 'STAND_DOWN' ? 'STAND_DOWN' :
                alert.state === 'NO_RESPONSE' ? 'NO_RESPONSE' :
                'STAND_DOWN',
              straightDistKm: Number(alert.distance_km || 0),
              roadDistKm: Number(alert.distance_km || 0),
              roadEtaMin: Number(alert.est_road_minutes || 0),
            })),
            timing: { intake: 0, corr: 0, route: 0, alert: 0 },
          } as Incident;
        })
      : [];

    return {
      live: true,
      hospitals: hospitals.length ? hospitals : null,
      incidents,
      ambulances: ambulances.length ? ambulances : null,
      cameras: cameras.length ? cameras : null,
    };
  } catch {
    return { live: false, hospitals: null, incidents: null, ambulances: null, cameras: null };
  }
}

export async function postFlaskEvent(
  baseUrl: string,
  payload: Record<string, unknown>
): Promise<Record<string, any> | null> {
  try {
    const response = await fetchWithTimeout(`${normalizeBase(baseUrl)}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));
    return response.ok ? body : { ...body, error: body.error || `Event rejected (${response.status})`, status: response.status };
  } catch {
    // Non-blocking fallback in preview/offline mode
    return null;
  }
}

export async function getFlaskIncidentRoute(baseUrl: string, incidentId: string): Promise<any | null> {
  try {
    const response = await fetchWithTimeout(
      `${normalizeBase(baseUrl)}/incidents/${encodeURIComponent(incidentId)}/route`,
      {},
      8000,
    );
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function postFlaskReview(
  baseUrl: string,
  incidentId: string,
  decision: 'CONFIRMED' | 'DISMISSED'
): Promise<void> {
  try {
    await fetchWithTimeout(
      `${normalizeBase(baseUrl)}/incidents/${encodeURIComponent(incidentId)}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: decision === 'CONFIRMED' ? 'confirm' : 'dismiss' }),
      }
    );
  } catch {
    // Graceful no-op
  }
}

export async function postFlaskAck(
  baseUrl: string,
  incidentId: string,
  hospitalId: string,
  status: string
): Promise<void> {
  if (status !== 'ACCEPTED' && status !== 'BUSY') return;
  try {
    await fetchWithTimeout(
      `${normalizeBase(baseUrl)}/incidents/${encodeURIComponent(incidentId)}/ack`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hospital_id: hospitalId, response: status === 'ACCEPTED' ? 'accept' : 'busy' }),
      }
    );
  } catch {
    // Graceful no-op
  }
}
