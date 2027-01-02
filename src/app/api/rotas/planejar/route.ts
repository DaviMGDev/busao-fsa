import { NextRequest, NextResponse } from 'next/server';
import { metric } from '@vercel/functions';
import {
  computeRouteTiming,
  findNextScheduleDeparture,
  formatMinutesHHMM,
  getCurrentBahiaMinutes,
  parseHHMM,
} from '@/lib/format-transit';
import { fetchOsrmWalk } from '@/lib/osrm';
import { FSA_TRANSIT_GRAPH } from '@/lib/transit-graph';
import { planTransitRoutes } from '@/lib/route-planner';
import { getLinhaHorarios, getParadaDetalhes, normSigla } from '@/lib/siumobile';
import type { PlannedRoute, RouteLegBus, RouteLegWalk, RoutePlanResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

function emitMetric(name: string, value: number, tags?: Record<string, string>) {
  try {
    metric(name, value, tags);
  } catch {
    // No-op outside supported runtime
  }
}

async function enrichRoute(
  route: PlannedRoute,
  baseStartMin: number,
  isScheduledMode: boolean
): Promise<PlannedRoute> {
  const walkIndices = route.legs
    .map((l, idx) => (l.type === 'walk' ? idx : -1))
    .filter((i) => i >= 0);

  const busIndices = route.legs
    .map((l, idx) => (l.type === 'bus' ? idx : -1))
    .filter((i) => i >= 0);
  const firstBusIdx = busIndices[0] ?? -1;
  const firstBus = firstBusIdx >= 0 ? (route.legs[firstBusIdx] as RouteLegBus) : undefined;
  const secondBusIdx = busIndices[1] ?? -1;
  const secondBus = secondBusIdx >= 0 ? (route.legs[secondBusIdx] as RouteLegBus) : undefined;

  const [walkResults, liveResult, transferLiveResult] = await Promise.all([
    Promise.allSettled(
      walkIndices.map((idx) => {
        const leg = route.legs[idx] as RouteLegWalk;
        return fetchOsrmWalk(leg.points[0], leg.points[leg.points.length - 1]);
      })
    ),
    !isScheduledMode && firstBus
      ? getParadaDetalhes(firstBus.boardStop.cod, false).catch(() => null)
      : Promise.resolve(null),
    !isScheduledMode && secondBus
      ? getParadaDetalhes(secondBus.boardStop.cod, false).catch(() => null)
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

  const initialWalkMin = legs[0]?.type === 'walk' ? legs[0].durationMinutes : 0;
  const restOfTripMinutes = legs
    .slice(legs[0]?.type === 'walk' ? 1 : 0)
    .reduce(
      (sum, l) => sum + (l.type === 'walk' ? l.durationMinutes : l.estimatedMinutes),
      0
    );
  let matchedLive = false;
  let liveWaitMinutes: number | null = null;
  let scheduledDepartureHHMM: string | null = null;

  if (!isScheduledMode && firstBus && firstBusIdx >= 0 && liveResult) {
    const targetSgl = normSigla(firstBus.sgl);
    const matches = liveResult.previsoes.filter(
      (p) => normSigla(p.sgLin) === targetSgl
    );
    if (matches.length > 0) {
      const first = matches[0];
      const nextDepartureTime =
        first.departureTime ??
        (first.minutes !== null
          ? formatMinutesHHMM(baseStartMin + first.minutes)
          : null);
      legs[firstBusIdx] = {
        ...(legs[firstBusIdx] as RouteLegBus),
        liveWaitMinutes: first.minutes,
        livePrevText: first.prev,
        nextDepartureTime,
        departureSource: 'live',
      };
      if (first.minutes !== null) {
        liveWaitMinutes = first.minutes;
      } else if (first.departureTime) {
        scheduledDepartureHHMM = first.departureTime;
      }
      matchedLive = true;
    }
  }

  // Fallback to cached timetable (24h) when scheduled mode or no live GPS prediction exists
  if (firstBus && firstBusIdx >= 0 && !matchedLive) {
    const timetable = await getLinhaHorarios(firstBus.codLinha).catch(() => null);
    if (timetable && timetable.qros.length > 0) {
      const arrivalAtStop = baseStartMin + initialWalkMin;
      const nextDep = findNextScheduleDeparture(timetable.qros, arrivalAtStop);
      if (nextDep) {
        scheduledDepartureHHMM = nextDep;
        legs[firstBusIdx] = {
          ...(legs[firstBusIdx] as RouteLegBus),
          nextDepartureTime: nextDep,
          departureSource: 'schedule',
        };
      }
    }
  }

  // Dynamic transfer wait & safety buffer (live >= 5 min, schedule >= 8 min, fallback 9 min)
  let transferWait = 0;
  let transferWaitSource: 'live' | 'schedule' | 'safe-buffer' | null = null;

  if (route.transfers > 0 && secondBus && secondBusIdx >= 0) {
    const preTransferMinutes = legs
      .slice(0, secondBusIdx)
      .reduce(
        (sum, l) => sum + (l.type === 'walk' ? l.durationMinutes : l.estimatedMinutes),
        0
      );
    const firstLegWait =
      liveWaitMinutes !== null
        ? liveWaitMinutes
        : scheduledDepartureHHMM
          ? (() => {
              const depMin = parseHHMM(scheduledDepartureHHMM);
              if (depMin === null) return 0;
              let d = depMin - (baseStartMin + initialWalkMin);
              if (d < 0) d += 1440;
              return d <= 15 ? d : 0;
            })()
          : 6;
    const arriveAtTransferMin = baseStartMin + preTransferMinutes + firstLegWait;
    let foundTransferWait: number | null = null;

    if (!isScheduledMode && transferLiveResult) {
      const tSgl = normSigla(secondBus.sgl);
      const tMatches = transferLiveResult.previsoes.filter(
        (p) => normSigla(p.sgLin) === tSgl
      );
      if (tMatches.length > 0) {
        const minSafeLive = 5;
        const firstT = tMatches[0];
        if (firstT.minutes !== null) {
          const liveDelta = firstT.minutes - (preTransferMinutes + firstLegWait);
          if (liveDelta >= minSafeLive && liveDelta <= 90) {
            foundTransferWait = Math.round(liveDelta);
            transferWaitSource = 'live';
          }
        }
        legs[secondBusIdx] = {
          ...(legs[secondBusIdx] as RouteLegBus),
          livePrevText: firstT.prev,
          liveWaitMinutes: firstT.minutes,
          departureSource: 'live',
        };
      }
    }

    if (foundTransferWait === null) {
      const tTimetable = await getLinhaHorarios(secondBus.codLinha).catch(() => null);
      if (tTimetable && tTimetable.qros.length > 0) {
        const minSafeSchedule = 8;
        const nextTDep = findNextScheduleDeparture(
          tTimetable.qros,
          arriveAtTransferMin + minSafeSchedule
        );
        const nextTMin = nextTDep ? parseHHMM(nextTDep) : null;
        if (nextTMin !== null) {
          let delta = nextTMin - arriveAtTransferMin;
          if (delta < 0) delta += 1440;
          if (delta <= 90) {
            foundTransferWait = Math.max(minSafeSchedule, Math.round(delta));
            transferWaitSource = 'schedule';
            legs[secondBusIdx] = {
              ...(legs[secondBusIdx] as RouteLegBus),
              nextDepartureTime: nextTDep,
              departureSource: 'schedule',
            };
          }
        }
      }
    }

    if (foundTransferWait === null) {
      foundTransferWait = route.transfers * 9;
      transferWaitSource = 'safe-buffer';
    }

    transferWait = foundTransferWait;
    legs[secondBusIdx] = {
      ...(legs[secondBusIdx] as RouteLegBus),
      transferWaitMinutes: transferWait,
      transferWaitSource,
    };
  }

  const timing = computeRouteTiming({
    baseStartMin,
    initialWalkMin,
    restOfTripMinutes,
    transferWaitMinutes: transferWait,
    hasBus: Boolean(firstBus),
    liveWaitMinutes,
    scheduledDepartureHHMM,
  });

  const isMorningOnly =
    !isScheduledMode &&
    Boolean(firstBus) &&
    !matchedLive &&
    (timing.isNextDay ||
      (timing.minutesUntilDeparture !== null && timing.minutesUntilDeparture > 120));

  return {
    ...route,
    legs,
    totalWalkMeters: Math.round(totalWalkMeters),
    totalMinutes: timing.totalMinutes,
    estimatedDepartureTime: timing.estimatedDepartureTime,
    estimatedArrivalTime: timing.estimatedArrivalTime,
    minutesUntilDeparture: timing.minutesUntilDeparture,
    isMorningOnly,
    transferWaitMinutes: route.transfers > 0 ? transferWait : null,
    transferWaitSource,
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
  const departAtParam = searchParams.get('departAt');
  const customDepartMin = departAtParam ? parseHHMM(departAtParam) : null;
  const isScheduledMode = customDepartMin !== null;
  const baseStartMin = customDepartMin ?? getCurrentBahiaMinutes();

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
      rawRoutes.slice(0, 6).map((r) => enrichRoute(r, baseStartMin, isScheduledMode))
    );
    const allRoutes = enrichedTop.sort((a, b) => {
      const aWalk = a.id === 'walk-only';
      const bWalk = b.id === 'walk-only';
      if (aWalk !== bWalk) {
        if (aWalk && a.totalMinutes <= b.totalMinutes + 2) return -1;
        if (bWalk && b.totalMinutes <= a.totalMinutes + 2) return 1;
        return a.totalMinutes - b.totalMinutes;
      }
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
