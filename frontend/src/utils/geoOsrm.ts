import { RouteResult } from '../types';

const OSRM_CACHE_KEY = 'rg_osrm_cache_v1';
const MIN_REQUEST_GAP_MS = 1050; // Strict >= 1,050 ms ceiling
const FETCH_TIMEOUT_MS = 5000;   // Strict 5 s AbortController timeout

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function fmtNum(val: number | null | undefined, digits = 2): string {
  return Number(val || 0).toFixed(digits);
}

export function getPolylineMidpoint(coords: [number, number][]): [number, number] | null {
  if (!coords || coords.length === 0) return null;
  if (coords.length === 1) return coords[0];
  return coords[Math.floor(coords.length / 2)];
}

function makeCacheKey(lat1: number, lon1: number, lat2: number, lon2: number): string {
  return `${lat1.toFixed(4)},${lon1.toFixed(4)}->${lat2.toFixed(4)},${lon2.toFixed(4)}`;
}

function readCache(): Record<string, RouteResult> {
  try {
    const raw = localStorage.getItem(OSRM_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeCache(key: string, value: RouteResult): void {
  try {
    const cache = readCache();
    cache[key] = value;
    // Cap stored keys cleanly to avoid quota bloat
    const keys = Object.keys(cache);
    if (keys.length > 150) {
      delete cache[keys[0]];
    }
    localStorage.setItem(OSRM_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

function straightLineFallback(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): RouteResult {
  const distKm = haversineMeters(lat1, lon1, lat2, lon2) / 1000;
  // Conservative 40 km/h urban corridor fallback estimate
  const durationMin = Math.max(0.5, (distKm / 40) * 60);
  return {
    coordinates: [
      [lat1, lon1],
      [lat2, lon2],
    ],
    alternatives: [],
    distanceKm: distKm,
    durationMin,
    engine: 'STRAIGHT_LINE_FALLBACK',
    cached: false,
  };
}

// Serialized promise queue guaranteeing >= 1,050 ms between live OSRM hits
let queueTail: Promise<unknown> = Promise.resolve();
let lastRequestTimestamp = 0;

function enqueueOsrm<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(async () => {
    const now = Date.now();
    const waitMs = Math.max(0, MIN_REQUEST_GAP_MS - (now - lastRequestTimestamp));
    if (waitMs > 0) {
      await new Promise((res) => setTimeout(res, waitMs));
    }
    lastRequestTimestamp = Date.now();
    return task();
  });
  queueTail = run.catch(() => undefined);
  return run;
}

export async function fetchOsrmRoute(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): Promise<RouteResult> {
  const key = makeCacheKey(lat1, lon1, lat2, lon2);
  const cachedMap = readCache();
  if (cachedMap[key]) {
    return { ...cachedMap[key], cached: true };
  }

  return enqueueOsrm(async () => {
    // Re-check cache in case an earlier queued request populated it
    const recheck = readCache()[key];
    if (recheck) return { ...recheck, cached: true };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      // STRICT: lon,lat order in OSRM URL
      const url =
        `https://router.project-osrm.org/route/v1/driving/` +
        `${lon1},${lat1};${lon2},${lat2}?overview=full&geometries=geojson&alternatives=true`;

      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data.routes || !data.routes.length) {
        throw new Error('No OSRM route returned');
      }

      const primary = data.routes[0];
      // Convert GeoJSON [lon, lat] -> Leaflet [lat, lon]
      const coordinates: [number, number][] = primary.geometry.coordinates.map(
        ([lon, lat]: [number, number]) => [lat, lon]
      );
      const alternatives: [number, number][][] = data.routes
        .slice(1)
        .map((r: { geometry: { coordinates: [number, number][] } }) =>
          r.geometry.coordinates.map(([lon, lat]) => [lat, lon])
        );

      const result: RouteResult = {
        coordinates,
        alternatives,
        distanceKm: Number(primary.distance || 0) / 1000,
        durationMin: Number(primary.duration || 0) / 60,
        engine: 'OSRM',
        cached: false,
      };

      writeCache(key, result);
      return result;
    } catch {
      return straightLineFallback(lat1, lon1, lat2, lon2);
    } finally {
      clearTimeout(timer);
    }
  });
}
