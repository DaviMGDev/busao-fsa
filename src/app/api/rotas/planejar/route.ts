import { NextRequest, NextResponse } from 'next/server';
import { metric } from '@vercel/functions';
import { FSA_TRANSIT_GRAPH } from '@/lib/transit-graph';
import { planTransitRoutes } from '@/lib/route-planner';
import { getParadaDetalhes, normSigla } from '@/lib/siumobile';
import type { PlannedRoute, RouteLegBus, RouteLegWalk, RoutePlanResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

function emitMetric(name: string, value: number, tags?: Record<string, string>) {
  try {
    metric(name, value, tags);
  } catch {
    // No-op outside supported runtime
  }
}

interface WalkResult {
  points: [number, number][];
  distanceMeters: number;
  durationMinutes: number;
}

const WALK_CACHE_TTL_MS = 15 * 60 * 1000;
const walkCache = new Map<string, { value: WalkResult; expiresAt: number }>();
const walkInFlight = new Map<string, Promise<WalkResult | null>>();

function walkCacheKey(from: [number, number], to: [number, number]): string {
  return `${from[0].toFixed(4)},${from[1].toFixed(4)}->${to[0].toFixed(4)},${to[1].toFixed(4)}`;
}

async function fetchOsrmSingle(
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

async function fetchOsrmWalk(
  from: [number, number],
  to: [number, number]
): Promise<WalkResult | null> {
  const key = walkCacheKey(from, to);
  const now = Date.now();
  const cached = walkCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const inflight = walkInFlight.get(key);
  if (inflight) return inflight;

  const coords = `${from[1]},${from[0]};${to[1]},${to[0]}`;
  const promise = (async () => {
    // Primary: FOSSGIS dedicated pedestrian profile (respects sidewalks, ignores car one-ways)
    const primary = await fetchOsrmSingle(
      `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coords}?overview=full&geometries=geojson`,
      4500
    );
    const result =
      primary ??
      (await fetchOsrmSingle(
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

function subsamplePoints(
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

async function fetchOsrmDrivingForStops(
  stopPoints: [number, number][]
): Promise<[number, number][] | null> {
  if (stopPoints.length < 2) return null;
  const key = stopPoints.map(([lat, lon]) => `${lat.toFixed(4)},${lon.toFixed(4)}`).join('|');
  const cached = busDriveCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.points;
  const inflight = busDriveInFlight.get(key);
  if (inflight) return inflight;

  const coordStr = stopPoints.map(([lat, lon]) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(';');
  const promise = (async () => {
    const urls = [
      `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
      `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
    ];
    for (const url of urls) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
        if (!res.ok) continue;
        const data = (await res.json()) as {
          code?: string;
          routes?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
        };
        const coords = data.routes?.[0]?.geometry?.coordinates;
        if (data.code === 'Ok' && Array.isArray(coords) && coords.length >= 2) {
          const pts = coords.map(([lon, lat]) => [lat, lon] as [number, number]);
          busDriveCache.set(key, { points: pts, expiresAt: Date.now() + BUS_DRIVE_CACHE_TTL_MS });
          return pts;
        }
      } catch {
        // try next endpoint
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  })().finally(() => {
    busDriveInFlight.delete(key);
  });

  busDriveInFlight.set(key, promise);
  return promise;
}

async function enrichRoute(route: PlannedRoute): Promise<PlannedRoute> {
  const walkIndices = route.legs
    .map((l, idx) => (l.type === 'walk' ? idx : -1))
    .filter((i) => i >= 0);

  // Only call OSRM driving fallback for bus legs that still have raw stop chords (no pre-indexed SIU poly)
  const rawBusIndices = route.legs
    .map((l, idx) => {
      if (l.type !== 'bus') return -1;
      const isRawChords = l.points.length <= l.stopCount + 1 && l.points.length >= 2;
      return isRawChords ? idx : -1;
    })
    .filter((i) => i >= 0);

  const firstBus = route.legs.find((l): l is RouteLegBus => l.type === 'bus');

  const [walkResults, busDriveResults, liveResult] = await Promise.all([
    Promise.allSettled(
      walkIndices.map((idx) => {
        const leg = route.legs[idx] as RouteLegWalk;
        return fetchOsrmWalk(leg.points[0], leg.points[leg.points.length - 1]);
      })
    ),
    Promise.allSettled(
      rawBusIndices.map((idx) => {
        const leg = route.legs[idx] as RouteLegBus;
        return fetchOsrmDrivingForStops(subsamplePoints(leg.points, 20));
      })
    ),
    firstBus
      ? getParadaDetalhes(firstBus.boardStop.cod, false).catch(() => null)
      : Promise.resolve(null),
  ]);

  const legs = route.legs.map((leg) => ({ ...leg }));
  let totalWalkMeters = 0;

  rawBusIndices.forEach((legIdx, i) => {
    const leg = legs[legIdx] as RouteLegBus;
    const res = busDriveResults[i];
    if (res.status === 'fulfilled' && res.value && res.value.length >= 2) {
      legs[legIdx] = { ...leg, points: res.value };
    }
  });

  walkIndices.forEach((legIdx, i) => {
    const leg = legs[legIdx] as RouteLegWalk;
    const res = walkResults[i];
    if (res.status === 'fulfilled' && res.value) {
      legs[legIdx] = {
        ...leg,
        points: res.value.points,
        distanceMeters: res.value.distanceMeters,
        durationMinutes: res.value.durationMinutes,
      };
      totalWalkMeters += res.value.distanceMeters;
    } else {
      totalWalkMeters += leg.distanceMeters;
    }
  });

  let waitMinutes = 6;
  if (firstBus && liveResult) {
    const targetSgl = normSigla(firstBus.sgl);
    const matches = liveResult.previsoes.filter(
      (p) => normSigla(p.sgLin) === targetSgl
    );
    if (matches.length > 0) {
      const first = matches[0];
      const busIdx = legs.findIndex((l) => l.type === 'bus');
      if (busIdx >= 0) {
        legs[busIdx] = {
          ...(legs[busIdx] as RouteLegBus),
          liveWaitMinutes: first.minutes,
          livePrevText: first.prev,
        };
      }
      if (first.minutes !== null) {
        waitMinutes = first.minutes;
      }
    }
  }

  const transferWait = route.transfers * 7;
  const totalMinutes =
    waitMinutes +
    transferWait +
    legs.reduce(
      (sum, l) => sum + (l.type === 'walk' ? l.durationMinutes : l.estimatedMinutes),
      0
    );

  return {
    ...route,
    legs,
    totalWalkMeters: Math.round(totalWalkMeters),
    totalMinutes,
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const oLat = Number(searchParams.get('oLat'));
  const oLon = Number(searchParams.get('oLon'));
  const dLat = Number(searchParams.get('dLat'));
  const dLon = Number(searchParams.get('dLon'));
  const oLabel = searchParams.get('oLabel') ?? 'Origem';
  const dLabel = searchParams.get('dLabel') ?? 'Destino';

  if (
    !Number.isFinite(oLat) ||
    !Number.isFinite(oLon) ||
    !Number.isFinite(dLat) ||
    !Number.isFinite(dLon)
  ) {
    return NextResponse.json(
      { error: 'Coordenadas de origem e destino inválidas.' },
      { status: 400 }
    );
  }

  const startedAt = performance.now();
  try {
    const rawRoutes = planTransitRoutes(
      FSA_TRANSIT_GRAPH,
      { lat: oLat, lon: oLon, label: oLabel },
      { lat: dLat, lon: dLon, label: dLabel },
      { maxResults: 6 }
    );

    const enrichedTop = await Promise.all(
      rawRoutes.slice(0, 6).map((r) => enrichRoute(r))
    );
    const allRoutes = enrichedTop.sort((a, b) => {
      if (a.transfers !== b.transfers) return a.transfers - b.transfers;
      return a.totalMinutes - b.totalMinutes;
    });

    emitMetric('siumobile.requests', 1, { endpoint: 'planRoute', outcome: 'success' });

    const payload: RoutePlanResponse = {
      origin: { lat: oLat, lon: oLon, label: oLabel },
      destination: { lat: dLat, lon: dLon, label: dLabel },
      routes: allRoutes,
      graphMeta: {
        generatedAt: FSA_TRANSIT_GRAPH.generatedAt,
        lineCount: FSA_TRANSIT_GRAPH.lineCount,
        stopCount: FSA_TRANSIT_GRAPH.stopCount,
      },
    };

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
      },
    });
  } catch (err) {
    emitMetric('siumobile.requests', 1, { endpoint: 'planRoute', outcome: 'error' });
    console.error('[api/rotas/planejar]', err);
    return NextResponse.json(
      { error: 'Não foi possível calcular rotas agora.' },
      { status: 500 }
    );
  } finally {
    emitMetric('siumobile.duration_ms', Math.round(performance.now() - startedAt), {
      endpoint: 'planRoute',
    });
  }
}
