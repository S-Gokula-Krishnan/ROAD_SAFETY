export type TabId = 'overview' | 'map' | 'incidents' | 'coverage' | 'sensors' | 'detector' | 'inbox' | 'fleet' | 'audit' | 'settings';

export type ConnectionMode = 'FLASK LIVE' | 'PREVIEW MODE' | 'STANDALONE PREVIEW';

export type SeverityLevel = 'HIGH_CONFIDENCE_CRASH_CANDIDATE' | 'SUSPECTED_CRASH';

export type ReviewStatus = 'PENDING_REVIEW' | 'CONFIRMED' | 'DISMISSED';

export type IncidentSource = 'DETECTOR' | 'SIMULATED' | 'CITIZEN' | 'BOTH';

export type HospitalDispatchStatus =
  | 'STANDBY'
  | 'SENT'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'BUSY'
  | 'STAND_DOWN'
  | 'NO_RESPONSE';

export interface CameraPreset {
  id: string;
  label: string;
  lat: number;
  lon: number;
  defaultVehicles: string;
  simulated?: boolean;
  coordinatesApproximate?: boolean;
  roadSnapped?: boolean;
  snapDistanceM?: number | null;
}

export interface AmbulanceUnit {
  id: string;
  name: string;
  lat: number;
  lon: number;
  available: boolean;
  isMock: true;
}

export interface HospitalRecord {
  id: string;
  name: string;
  lat: number;
  lon: number;
  trauma: boolean | null;
  beds: number | null;
  contact: string;
  source: 'MOCK_SEED' | 'FLASK_OSM';
  isMock: true;
}

export interface IncidentHospitalState {
  hospitalId: string;
  status: HospitalDispatchStatus;
  straightDistKm: number;
  roadDistKm: number | null;
  roadEtaMin: number | null;
}

export interface RouteResult {
  coordinates: [number, number][]; // Leaflet [lat, lon]
  alternatives: [number, number][][]; // Optional grey dashed alternatives
  distanceKm: number;
  durationMin: number;
  engine: 'OSRM' | 'STRAIGHT_LINE_FALLBACK';
  cached: boolean;
}

export interface SoftwareTimingMs {
  intake: number;
  corr: number;
  route: number;
  alert: number;
}

export interface Incident {
  id: string;
  createdAt: string;
  cameraId: string | null;
  lat: number;
  lon: number;
  severity: SeverityLevel;
  preAlertLevel: string | null;
  source: IncidentSource;
  reviewStatus: ReviewStatus;
  vehicles: string;
  injuriesObserved?: 'yes' | 'unknown' | 'no';
  notes: string;
  assignedAmbulanceId: string | null;
  targetHospitalId: string | null;
  routeA: RouteResult | null;
  routeB: RouteResult | null;
  hospitals: IncidentHospitalState[];
  timing: SoftwareTimingMs;
}

export interface AuditComparisonRow {
  id: string;
  incidentId: string;
  timestamp: string;
  nearestHaversineId: string;
  nearestHaversineKm: number;
  fastestRoadId: string;
  fastestRoadMin: number;
  differed: boolean;
  engine: 'OSRM' | 'STRAIGHT_LINE_FALLBACK';
}

export interface TimelineLogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ALERT' | 'SYSTEM';
  message: string;
}
