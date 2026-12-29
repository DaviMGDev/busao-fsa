import { haversineMeters } from './fsa-places';
import { polylineLengthMeters } from './polyline';

export interface WalkResult {
  points: [number, number][];
  distanceMeters: number;
  durationMinutes: number;
}

/** Integer compass bearing (0..359 deg) from `from` to `to` (0=N, 90=E, 180=S, 270=W). */
export function compassBearing(from: [number, number], to: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lat1 = toRad(from[0]);
  const lat2 = toRad(to[0]);
  const dLon = toRad(to[1] - from[1]);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (Math.round(deg) + 360) % 360;
}

function headingDiffDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/** Build OSRM `bearings` parameter string (`bearing,range;...`) matching each waypoint. */
export function computeWaypointsBearings(
  points: [number, number][],
  range = 45
): string {
  const n = points.length;
  if (n < 2) return '';

  return points
    .map((_, i) => {
      const from = i === 0 ? points[0] : points[i - 1];
      const to = i === n - 1 ? points[n - 1] : points[i + 1];
      const dist = haversineMeters(from[0], from[1], to[0], to[1]);
      if (dist < 5) return '';
      return `${compassBearing(from, to)},${range}`;
    })
    .join(';');
}

/** Evenly subsample up to `maxCount` points, always preserving first and last point. */
export function subsamplePoints(
  points: [number, number][],
  maxCount: number
): [number, number][] {
  if (points.length <= maxCount) return points;
  const out: [number, number][] = [];
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round((i / (maxCount - 1)) * (points.length - 1));
    out.push(points[idx]);
  }
  return out;
}

/**
 * Count sharp U-turn heading reversals (>= 155 deg) across segments of >= 60m.
 * Catches dual-carriageway highway paperclip loops introduced by OSRM when
 * a stop sits on the opposite side of a median divider.
 */
export function countSharpUTurns(points: [number, number][]): number {
  if (points.length < 3) return 0;

  // Build coarse segments >= 60m so tiny corner vertices don't trigger false positives
  const anchors: [number, number][] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const last = anchors[anchors.length - 1];
    if (haversineMeters(last[0], last[1], points[i][0], points[i][1]) >= 60) {
      anchors.push(points[i]);
    }
  }
  const end = points[points.length - 1];
  const lastAnchor = anchors[anchors.length - 1];
  if (haversineMeters(lastAnchor[0], lastAnchor[1], end[0], end[1]) >= 15) {
    anchors.push(end);
  }
  if (anchors.length < 3) return 0;

  let turns = 0;
  for (let i = 1; i < anchors.length - 1; i++) {
    const b1 = compassBearing(anchors[i - 1], anchors[i]);
    const b2 = compassBearing(anchors[i], anchors[i + 1]);
    if (headingDiffDeg(b1, b2) >= 155) {
      turns++;
    }
  }
  return turns;
}

/** Reject OSRM routes that introduce fake highway U-turns, huge detours, or far-snapped endpoints. */
export function isValidOsrmBusRoute(
  routePoints: [number, number][],
  stopPoints: [number, number][]
): boolean {
  if (routePoints.length < 2 || stopPoints.length < 2) return false;

  const stopChordDist = polylineLengthMeters(stopPoints);
  const routeDist = polylineLengthMeters(routePoints);

  if (stopChordDist > 150 && routeDist > Math.max(stopChordDist * 1.75, stopChordDist + 650)) {
    return false;
  }

  if (countSharpUTurns(routePoints) > countSharpUTurns(stopPoints)) {
    return false;
  }

  const firstStop = stopPoints[0];
  const lastStop = stopPoints[stopPoints.length - 1];
  if (
    haversineMeters(routePoints[0][0], routePoints[0][1], firstStop[0], firstStop[1]) > 200 ||
    haversineMeters(
      routePoints[routePoints.length - 1][0],
      routePoints[routePoints.length - 1][1],
      lastStop[0],
      lastStop[1]
    ) > 200
  ) {
    return false;
  }

  return true;
}

export function buildOsrmDrivingUrl(
  baseUrl: string,
  points: [number, number][],
  withBearings: boolean
): string {
  const coordStr = points
    .map(([lat, lon]) => `${lon.toFixed(5)},${lat.toFixed(5)}`)
    .join(';');
  let url = `${baseUrl}/route/v1/driving/${coordStr}?overview=full&geometries=geojson&continue_straight=true`;
  if (withBearings) {
    const bearings = computeWaypointsBearings(points, 45);
    if (bearings) url += `&bearings=${encodeURIComponent(bearings)}`;
  }
  return url;
}

const WALK_CACHE_TTL_MS = 15 * 60 * 1000;
const walkCache = new Map<string, { value: WalkResult; expiresAt: number }>();
const walkInFlight = new Map<string, Promise<WalkResult | null>>();

function walkCacheKey(from: [number, number], to: [number, number]): string {
  return `${from[0].toFixed(4)},${from[1].toFixed(4)}->${to[0].toFixed(4)},${to[1].toFixed(4)}`;
}

async function fetchOsrmSingleWalk(
  url: string,
  timeoutMs: number
): Promise<WalkResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        geometry?: { coordinates?: [number, number][] };
      }>;
    };
    const r = data.routes?.[0];
    const coords = r?.geometry?.coordinates;
    if (data.code !== 'Ok' || !r || !coords || coords.length < 2) return null;
    const distMeters = Math.round(r.distance ?? 0);
    return {
      points: coords.map(([lon, lat]) => [lat, lon]),
      distanceMeters: distMeters,
      durationMinutes: Math.max(1, Math.round(distMeters / 75)), // ~4.5 km/h
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOsrmWalk(
  from: [number, number],
  to: [number, number]
): Promise<WalkResult | null> {
  const key = walkCacheKey(from, to);
  const now = Date.now();
  const cached = walkCache.get(key);
  if (cached && cached.expiresAt > now) return cached.value;

  const inflight = walkInFlight.get(key);
  if (inflight) return inflight;

  const coords = `${from[1]},${from[0]};${to[1]},${to[0]}`;
  const promise = (async () => {
    const primary = await fetchOsrmSingleWalk(
      `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coords}?overview=full&geometries=geojson`,
      4500
    );
    const result =
      primary ??
      (await fetchOsrmSingleWalk(
        `https://router.project-osrm.org/route/v1/foot/${coords}?overview=full&geometries=geojson`,
        3000
      ));
    if (result) {
      walkCache.set(key, { value: result, expiresAt: Date.now() + WALK_CACHE_TTL_MS });
      if (walkCache.size > 400) {
        const oldest = walkCache.keys().next().value;
        if (oldest) walkCache.delete(oldest);
      }
    }
    return result;
  })().finally(() => {
    walkInFlight.delete(key);
  });

  walkInFlight.set(key, promise);
  return promise;
}

const BUS_DRIVE_CACHE_TTL_MS = 60 * 60 * 1000;
const busDriveCache = new Map<string, { points: [number, number][]; expiresAt: number }>();
const busDriveInFlight = new Map<string, Promise<[number, number][] | null>>();

async function tryDrivingUrl(
  url: string,
  stopPoints: [number, number][],
  timeoutMs: number
): Promise<[number, number][] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
    };
    const coords = data.routes?.[0]?.geometry?.coordinates;
    if (data.code !== 'Ok' || !Array.isArray(coords) || coords.length < 2) return null;
    const pts = coords.map(([lon, lat]) => [lat, lon] as [number, number]);
    return isValidOsrmBusRoute(pts, stopPoints) ? pts : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOsrmDrivingForStops(
  rawStopPoints: [number, number][]
): Promise<[number, number][] | null> {
  const sampled = subsamplePoints(rawStopPoints, 20);
  if (sampled.length < 2) return null;

  const key = sampled.map(([lat, lon]) => `${lat.toFixed(4)},${lon.toFixed(4)}`).join('|');
  const cached = busDriveCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.points;
  const inflight = busDriveInFlight.get(key);
  if (inflight) return inflight;

  const bases = [
    'https://router.project-osrm.org',
    'https://routing.openstreetmap.de/routed-car',
  ];

  const promise = (async () => {
    // Pass 1: Constrain waypoints to travel direction (bearings) so dual-carriageway
    // stops snap to the right side of the median instead of triggering U-turn loops.
    for (const base of bases) {
      const pts = await tryDrivingUrl(buildOsrmDrivingUrl(base, sampled, true), sampled, 3500);
      if (pts) {
        busDriveCache.set(key, { points: pts, expiresAt: Date.now() + BUS_DRIVE_CACHE_TTL_MS });
        return pts;
      }
    }
    // Pass 2: Retry without bearings, still strictly rejecting U-turns & huge detours.
    for (const base of bases) {
      const pts = await tryDrivingUrl(buildOsrmDrivingUrl(base, sampled, false), sampled, 3000);
      if (pts) {
        busDriveCache.set(key, { points: pts, expiresAt: Date.now() + BUS_DRIVE_CACHE_TTL_MS });
        return pts;
      }
    }
    return null;
  })().finally(() => {
    busDriveInFlight.delete(key);
  });

  busDriveInFlight.set(key, promise);
  return promise;
}
