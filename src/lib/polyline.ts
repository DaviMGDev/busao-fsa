import { haversineMeters } from './fsa-places';

function encodeSigned(value: number): string {
  let num = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (num >= 0x20) {
    out += String.fromCharCode((0x20 | (num & 0x1f)) + 63);
    num >>= 5;
  }
  out += String.fromCharCode(num + 63);
  return out;
}

/** Encode `[lat, lon][]` into a Google Encoded Polyline (precision 5). */
export function encodePolyline(points: [number, number][]): string {
  let prevLat = 0;
  let prevLon = 0;
  let out = '';

  for (const [lat, lon] of points) {
    const iLat = Math.round(lat * 1e5);
    const iLon = Math.round(lon * 1e5);
    out += encodeSigned(iLat - prevLat);
    out += encodeSigned(iLon - prevLon);
    prevLat = iLat;
    prevLon = iLon;
  }

  return out;
}

/** Decode a Google Encoded Polyline (precision 5) into `[lat, lon][]`. */
export function decodePolyline(encoded: string): [number, number][] {
  if (!encoded) return [];
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLon = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lon += dLon;

    points.push([lat / 1e5, lon / 1e5]);
  }

  return points;
}

export function polylineLengthMeters(points: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(
      points[i - 1][0],
      points[i - 1][1],
      points[i][0],
      points[i][1]
    );
  }
  return Math.round(total);
}

export interface PolylineProjection {
  segIdx: number;
  t: number;
  point: [number, number];
  distMeters: number;
}

export function projectPointOnPolyline(
  points: [number, number][],
  target: [number, number],
  minSegIdx = 0
): PolylineProjection {
  const cosLat = Math.cos((target[0] * Math.PI) / 180);
  const metersPerLat = 111320;
  const metersPerLon = 111320 * cosLat;

  let best: PolylineProjection = {
    segIdx: Math.min(Math.max(0, minSegIdx), Math.max(0, points.length - 2)),
    t: 0,
    point: points[Math.min(Math.max(0, minSegIdx), points.length - 1)],
    distMeters: Infinity,
  };

  for (let i = Math.max(0, minSegIdx); i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const ax = (a[1] - target[1]) * metersPerLon;
    const ay = (a[0] - target[0]) * metersPerLat;
    const bx = (b[1] - target[1]) * metersPerLon;
    const by = (b[0] - target[0]) * metersPerLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
    }
    const px = ax + t * dx;
    const py = ay + t * dy;
    const dist = Math.hypot(px, py);

    if (dist < best.distMeters) {
      best = {
        segIdx: i,
        t,
        point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
        distMeters: dist,
      };
    }
  }

  return best;
}

/**
 * Slice the forward sub-polyline between boarding and alighting stops.
 * Returns null if either stop is >60m from the polyline or order is invalid
 * (so the server can route the leg along real streets via OSRM instead of
 * drawing a diagonal shortcut across ramps or blocks).
 */
export function slicePolylineBetweenStops(
  points: [number, number][],
  board: [number, number],
  alight: [number, number]
): [number, number][] | null {
  if (points.length < 2) return null;

  const pStart = projectPointOnPolyline(points, board, 0);
  if (pStart.distMeters > 60) return null;

  const pEnd = projectPointOnPolyline(points, alight, pStart.segIdx);
  if (pEnd.distMeters > 60) return null;

  const forward =
    pEnd.segIdx > pStart.segIdx ||
    (pEnd.segIdx === pStart.segIdx && pEnd.t >= pStart.t);
  if (!forward) return null;

  const raw: [number, number][] = [];
  if (pStart.distMeters > 10) {
    raw.push(board);
  }
  raw.push(pStart.point);
  for (let i = pStart.segIdx + 1; i <= pEnd.segIdx; i++) {
    raw.push(points[i]);
  }
  raw.push(pEnd.point);
  if (pEnd.distMeters > 10) {
    raw.push(alight);
  }

  // Deduplicate identical consecutive vertices
  const result: [number, number][] = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const prev = result[result.length - 1];
    const curr = raw[i];
    if (
      Math.abs(curr[0] - prev[0]) > 1e-6 ||
      Math.abs(curr[1] - prev[1]) > 1e-6
    ) {
      result.push(curr);
    }
  }

  return result.length >= 2 ? result : null;
}
