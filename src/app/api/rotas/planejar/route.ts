import { NextRequest, NextResponse } from 'next/server';
import { metric } from '@vercel/functions';
import { fetchOsrmDrivingForStops, fetchOsrmWalk } from '@/lib/osrm';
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

async function enrichRoute(route: PlannedRoute): Promise<PlannedRoute> {
  const walkIndices = route.legs
    .map((l, idx) => (l.type === 'walk' ? idx : -1))
    .filter((i) => i >= 0);

  // Only call OSRM driving fallback for bus legs that still have raw stop chords
  // (no pre-indexed SIU poly, or >60m off-ramp stop rejected by slicePolylineBetweenStops)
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
        return fetchOsrmDrivingForStops(leg.points);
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
