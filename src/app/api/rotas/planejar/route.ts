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

async function fetchOsrmWalk(
  from: [number, number],
  to: [number, number]
): Promise<{ points: [number, number][]; distanceMeters: number; durationMinutes: number } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    // OSRM expects lon,lat
    const url = `https://router.project-osrm.org/route/v1/foot/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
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
      // Public OSRM demo server's "foot" endpoint uses car-speed durations;
      // compute realistic walking time from real street distance (~4.5 km/h = 75 m/min).
      durationMinutes: Math.max(1, Math.round(distMeters / 75)),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function enrichRoute(route: PlannedRoute): Promise<PlannedRoute> {
  const walkIndices = route.legs
    .map((l, idx) => (l.type === 'walk' ? idx : -1))
    .filter((i) => i >= 0);

  const firstBus = route.legs.find((l): l is RouteLegBus => l.type === 'bus');

  const [walkResults, liveResult] = await Promise.all([
    Promise.allSettled(
      walkIndices.map((idx) => {
        const leg = route.legs[idx] as RouteLegWalk;
        return fetchOsrmWalk(leg.points[0], leg.points[leg.points.length - 1]);
      })
    ),
    firstBus
      ? getParadaDetalhes(firstBus.boardStop.cod, false).catch(() => null)
      : Promise.resolve(null),
  ]);

  const legs = route.legs.map((leg) => ({ ...leg }));
  let totalWalkMeters = 0;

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
