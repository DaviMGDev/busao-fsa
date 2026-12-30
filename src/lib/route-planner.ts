import { haversineMeters } from './fsa-places';
import {
  decodePolyline,
  polylineLengthMeters,
  slicePolylineBetweenStops,
} from './polyline';
import type {
  PlannedRoute,
  RouteLeg,
  RouteLegBus,
  RouteLegWalk,
  TransitGraph,
  TransitGraphLine,
} from './types';

export interface RoutePoint {
  lat: number;
  lon: number;
  label?: string;
}

export interface PlanOptions {
  maxWalkMeters?: number;
  maxTransferWalkMeters?: number;
  maxResults?: number;
  includeWalkOnly?: boolean;
}

const WALK_SPEED_M_PER_MIN = 75; // ~4.5 km/h
const BUS_SPEED_M_PER_MIN = 300; // ~18 km/h urban avg
const DWELL_MIN_PER_STOP = 0.35;
const INITIAL_WAIT_MIN = 6;
const TRANSFER_WAIT_MIN = 7;
const MAX_WALK_ONLY_STRAIGHT_METERS = 2200;

interface NearbyCandidate {
  cod: number;
  lat: number;
  lon: number;
  nome: string;
  dist: number;
}

interface DirRef {
  line: TransitGraphLine;
  dirIdx: number;
  sent: string;
  stops: number[];
  stopPos: Map<number, number>;
  poly?: string;
}

const decodedPolyCache = new Map<string, [number, number][]>();

function getDecodedPolyline(encoded: string): [number, number][] {
  const cached = decodedPolyCache.get(encoded);
  if (cached) return cached;
  const decoded = decodePolyline(encoded);
  decodedPolyCache.set(encoded, decoded);
  return decoded;
}

function walkMinutes(distMeters: number): number {
  return Math.max(1, Math.round(distMeters / WALK_SPEED_M_PER_MIN));
}

function stopTuple(
  graph: TransitGraph,
  cod: number
): { cod: number; lat: number; lon: number; nome: string } | null {
  const entry = graph.stops[String(cod)];
  if (!entry) return null;
  return { cod, lat: entry[0], lon: entry[1], nome: entry[2] };
}

function computeBusSegment(
  graph: TransitGraph,
  stopIds: number[],
  fromIdx: number,
  toIdx: number,
  encodedPoly?: string
): { points: [number, number][]; distMeters: number; minutes: number } {
  const points: [number, number][] = [];
  let distMeters = 0;

  for (let i = fromIdx; i <= toIdx; i++) {
    const entry = graph.stops[String(stopIds[i])];
    if (!entry) continue;
    if (points.length > 0) {
      const prev = points[points.length - 1];
      distMeters += haversineMeters(prev[0], prev[1], entry[0], entry[1]);
    }
    points.push([entry[0], entry[1]]);
  }

  let finalPoints = points;
  let finalDist = distMeters;

  if (encodedPoly && points.length >= 2) {
    const fullPoly = getDecodedPolyline(encodedPoly);
    const sliced = slicePolylineBetweenStops(
      fullPoly,
      points[0],
      points[points.length - 1]
    );
    if (sliced && sliced.length >= 2) {
      finalPoints = sliced;
      finalDist = polylineLengthMeters(sliced);
    }
  }

  const hops = Math.max(1, toIdx - fromIdx);
  const minutes = Math.max(
    2,
    Math.round(finalDist / BUS_SPEED_M_PER_MIN + hops * DWELL_MIN_PER_STOP)
  );
  return { points: finalPoints, distMeters: finalDist, minutes };
}

function findNearbyStops(
  graph: TransitGraph,
  point: RoutePoint,
  maxDist: number,
  limit = 16
): NearbyCandidate[] {
  const candidates: NearbyCandidate[] = [];
  for (const [codStr, entry] of Object.entries(graph.stops)) {
    const dist = haversineMeters(point.lat, point.lon, entry[0], entry[1]);
    if (dist <= maxDist) {
      candidates.push({
        cod: Number(codStr),
        lat: entry[0],
        lon: entry[1],
        nome: entry[2],
        dist,
      });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates.slice(0, limit);
}

function isHubStop(nome: string): boolean {
  const upper = nome.toUpperCase();
  return upper.includes('TERMINAL CENTRAL') || upper.includes('TERMINAL NORTE');
}

function makeWalkLeg(
  fromLabel: string,
  toLabel: string,
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  distMeters: number
): RouteLegWalk {
  return {
    type: 'walk',
    fromLabel,
    toLabel,
    distanceMeters: Math.round(distMeters),
    durationMinutes: walkMinutes(distMeters),
    points: [
      [from.lat, from.lon],
      [to.lat, to.lon],
    ],
  };
}

export function planTransitRoutes(
  graph: TransitGraph,
  origin: RoutePoint,
  destination: RoutePoint,
  options: PlanOptions = {}
): PlannedRoute[] {
  const maxResults = options.maxResults ?? 6;
  const maxTransferWalk = options.maxTransferWalkMeters ?? 250;
  const includeWalkOnly = options.includeWalkOnly !== false;
  let maxWalk = options.maxWalkMeters ?? 850;

  const directDist = haversineMeters(
    origin.lat,
    origin.lon,
    destination.lat,
    destination.lon
  );
  const walkOnlyRoute: PlannedRoute | null =
    includeWalkOnly && directDist > 0 && directDist <= MAX_WALK_ONLY_STRAIGHT_METERS
      ? {
          id: 'walk-only',
          transfers: 0,
          totalMinutes: walkMinutes(directDist),
          totalWalkMeters: Math.round(directDist),
          legs: [
            makeWalkLeg(
              origin.label || 'Origem',
              destination.label || 'Destino',
              origin,
              destination,
              directDist
            ),
          ],
        }
      : null;

  let originStops = findNearbyStops(graph, origin, maxWalk, 18);
  let destStops = findNearbyStops(graph, destination, maxWalk, 18);

  if (originStops.length === 0 || destStops.length === 0) {
    maxWalk = Math.max(maxWalk, 1400);
    if (originStops.length === 0) originStops = findNearbyStops(graph, origin, maxWalk, 18);
    if (destStops.length === 0) destStops = findNearbyStops(graph, destination, maxWalk, 18);
  }

  if (originStops.length === 0 || destStops.length === 0) {
    return walkOnlyRoute ? [walkOnlyRoute] : [];
  }

  const originMap = new Map(originStops.map((s) => [s.cod, s]));
  const destMap = new Map(destStops.map((s) => [s.cod, s]));

  // Build fast direction index
  const dirRefs: DirRef[] = [];
  const dirsByStop = new Map<number, DirRef[]>();

  for (const line of graph.lines) {
    line.dirs.forEach((dir, dirIdx) => {
      const stopPos = new Map<number, number>();
      dir.stops.forEach((cod, idx) => {
        if (!stopPos.has(cod)) stopPos.set(cod, idx);
      });
      const ref: DirRef = {
        line,
        dirIdx,
        sent: dir.sent,
        stops: dir.stops,
        stopPos,
        poly: dir.poly,
      };
      dirRefs.push(ref);
      for (const cod of stopPos.keys()) {
        let list = dirsByStop.get(cod);
        if (!list) {
          list = [];
          dirsByStop.set(cod, list);
        }
        list.push(ref);
      }
    });
  }

  // 1) DIRECT ROUTES (0 transfers)
  const bestDirectByLine = new Map<number, { route: PlannedRoute; score: number }>();

  for (const ref of dirRefs) {
    let bestBoard: { stop: NearbyCandidate; idx: number } | null = null;
    for (const o of originStops) {
      const pos = ref.stopPos.get(o.cod);
      if (pos === undefined) continue;
      if (!bestBoard || o.dist < bestBoard.stop.dist) {
        bestBoard = { stop: o, idx: pos };
      }
    }
    if (!bestBoard) continue;

    // Pick best alighting stop strictly after boarding
    let bestAlight: { stop: NearbyCandidate; idx: number; score: number } | null = null;
    for (const d of destStops) {
      const pos = ref.stopPos.get(d.cod);
      if (pos === undefined || pos <= bestBoard.idx) continue;
      const seg = computeBusSegment(graph, ref.stops, bestBoard.idx, pos, ref.poly);
      const score = seg.minutes + walkMinutes(d.dist) * 1.15;
      if (!bestAlight || score < bestAlight.score) {
        bestAlight = { stop: d, idx: pos, score };
      }
    }
    if (!bestAlight) continue;

    // Re-check if a closer/better boarding stop exists before bestAlight
    let optimalBoard = bestBoard;
    let optimalBoardScore =
      computeBusSegment(graph, ref.stops, bestBoard.idx, bestAlight.idx, ref.poly).minutes +
      walkMinutes(bestBoard.stop.dist) * 1.15;

    for (const o of originStops) {
      const pos = ref.stopPos.get(o.cod);
      if (pos === undefined || pos >= bestAlight.idx) continue;
      const seg = computeBusSegment(graph, ref.stops, pos, bestAlight.idx, ref.poly);
      const score = seg.minutes + walkMinutes(o.dist) * 1.15;
      if (score < optimalBoardScore) {
        optimalBoardScore = score;
        optimalBoard = { stop: o, idx: pos };
      }
    }

    const seg = computeBusSegment(graph, ref.stops, optimalBoard.idx, bestAlight.idx, ref.poly);
    const legs: RouteLeg[] = [];
    let totalWalk = 0;

    if (optimalBoard.stop.dist > 40) {
      legs.push(
        makeWalkLeg(
          origin.label || 'Origem',
          optimalBoard.stop.nome,
          origin,
          optimalBoard.stop,
          optimalBoard.stop.dist
        )
      );
      totalWalk += optimalBoard.stop.dist;
    }

    const busLeg: RouteLegBus = {
      type: 'bus',
      codLinha: ref.line.cod,
      sgl: ref.line.sgl,
      nom: ref.line.nom,
      sent: ref.sent,
      boardStop: {
        cod: optimalBoard.stop.cod,
        nome: optimalBoard.stop.nome,
        lat: optimalBoard.stop.lat,
        lon: optimalBoard.stop.lon,
      },
      alightStop: {
        cod: bestAlight.stop.cod,
        nome: bestAlight.stop.nome,
        lat: bestAlight.stop.lat,
        lon: bestAlight.stop.lon,
      },
      stopCount: bestAlight.idx - optimalBoard.idx,
      estimatedMinutes: seg.minutes,
      points: seg.points,
    };
    legs.push(busLeg);

    if (bestAlight.stop.dist > 40) {
      legs.push(
        makeWalkLeg(
          bestAlight.stop.nome,
          destination.label || 'Destino',
          bestAlight.stop,
          destination,
          bestAlight.stop.dist
        )
      );
      totalWalk += bestAlight.stop.dist;
    }

    const totalMinutes =
      INITIAL_WAIT_MIN +
      legs.reduce(
        (acc, leg) =>
          acc + (leg.type === 'walk' ? leg.durationMinutes : leg.estimatedMinutes),
        0
      );

    const score = totalMinutes + totalWalk / 500;
    const route: PlannedRoute = {
      id: `direct-${ref.line.cod}-${optimalBoard.stop.cod}-${bestAlight.stop.cod}`,
      transfers: 0,
      totalMinutes,
      totalWalkMeters: Math.round(totalWalk),
      legs,
    };

    const existing = bestDirectByLine.get(ref.line.cod);
    if (!existing || score < existing.score) {
      bestDirectByLine.set(ref.line.cod, { route, score });
    }
  }

  // 2) 1-TRANSFER ROUTES (baldeação)
  // Collect candidate origin directions (best boarding stop per direction)
  const originDirs = new Map<DirRef, { stop: NearbyCandidate; idx: number }>();
  for (const o of originStops) {
    for (const ref of dirsByStop.get(o.cod) ?? []) {
      const idx = ref.stopPos.get(o.cod)!;
      const cur = originDirs.get(ref);
      if (!cur || o.dist < cur.stop.dist) {
        originDirs.set(ref, { stop: o, idx });
      }
    }
  }

  // Collect candidate dest directions (best alighting stop per direction)
  const destDirs = new Map<DirRef, { stop: NearbyCandidate; idx: number }>();
  for (const d of destStops) {
    for (const ref of dirsByStop.get(d.cod) ?? []) {
      const idx = ref.stopPos.get(d.cod)!;
      const cur = destDirs.get(ref);
      if (!cur || d.dist < cur.stop.dist) {
        destDirs.set(ref, { stop: d, idx });
      }
    }
  }

  // Map every stop reachable on leg B -> list of (refB, stopPosB, destInfo)
  const reachableDestByStop = new Map<
    number,
    Array<{ ref: DirRef; tIdx: number; alight: { stop: NearbyCandidate; idx: number } }>
  >();

  for (const [refB, alight] of destDirs.entries()) {
    for (let i = 0; i < alight.idx; i++) {
      const stopCod = refB.stops[i];
      if (originMap.has(stopCod)) continue; // Skip trivial loop at origin
      let arr = reachableDestByStop.get(stopCod);
      if (!arr) {
        arr = [];
        reachableDestByStop.set(stopCod, arr);
      }
      arr.push({ ref: refB, tIdx: i, alight });
    }
  }

  // Also pre-compute hub/nearby transfer stops for stops on reachableDestByStop
  const transferNeighborsCache = new Map<number, Array<{ cod: number; dist: number }>>();
  function getNearbyTransferStops(stopCod: number): Array<{ cod: number; dist: number }> {
    const cached = transferNeighborsCache.get(stopCod);
    if (cached) return cached;
    const base = graph.stops[String(stopCod)];
    const neighbors: Array<{ cod: number; dist: number }> = [{ cod: stopCod, dist: 0 }];
    if (base && maxTransferWalk > 0) {
      for (const [otherCodStr, otherEntry] of Object.entries(graph.stops)) {
        const otherCod = Number(otherCodStr);
        if (otherCod === stopCod) continue;
        if (!reachableDestByStop.has(otherCod)) continue;
        // Fast bounding box (~0.0025 deg ≈ 275m)
        if (
          Math.abs(base[0] - otherEntry[0]) > 0.0028 ||
          Math.abs(base[1] - otherEntry[1]) > 0.0028
        ) {
          continue;
        }
        const dist = haversineMeters(base[0], base[1], otherEntry[0], otherEntry[1]);
        if (dist <= maxTransferWalk) {
          neighbors.push({ cod: otherCod, dist });
        }
      }
      neighbors.sort((a, b) => a.dist - b.dist);
    }
    const trimmed = neighbors.slice(0, 4);
    transferNeighborsCache.set(stopCod, trimmed);
    return trimmed;
  }

  const bestTransferByPair = new Map<string, { route: PlannedRoute; score: number }>();

  // Only search transfers heavily when we have < 4 direct routes, or keep best alternatives
  for (const [refA, board] of originDirs.entries()) {
    // Avoid using a line that already takes the user directly
    if (bestDirectByLine.has(refA.line.cod)) continue;

    for (let tAIdx = board.idx + 1; tAIdx < refA.stops.length; tAIdx++) {
      const stopACod = refA.stops[tAIdx];
      if (destMap.has(stopACod)) continue;
      const stopA = stopTuple(graph, stopACod);
      if (!stopA) continue;

      const neighbors = getNearbyTransferStops(stopACod);
      const segAMeta = computeBusSegment(graph, refA.stops, board.idx, tAIdx, refA.poly);

      for (const nb of neighbors) {
        const bCandidates = reachableDestByStop.get(nb.cod);
        if (!bCandidates) continue;
        const stopB = nb.cod === stopACod ? stopA : stopTuple(graph, nb.cod);
        if (!stopB) continue;

        for (const cand of bCandidates) {
          if (cand.ref.line.cod === refA.line.cod) continue;
          if (bestDirectByLine.has(cand.ref.line.cod)) continue;

          const pairKey = `${refA.line.cod}->${cand.ref.line.cod}`;
          const prevBest = bestTransferByPair.get(pairKey);

          const walkTransferMin = nb.dist > 30 ? walkMinutes(nb.dist) : 0;
          const boardWalkMin = board.stop.dist > 40 ? walkMinutes(board.stop.dist) : 0;
          const alightWalkMin = cand.alight.stop.dist > 40 ? walkMinutes(cand.alight.stop.dist) : 0;
          const roughLegBMin = Math.max(2, cand.alight.idx - cand.tIdx);

          const lowerBound =
            INITIAL_WAIT_MIN +
            boardWalkMin +
            segAMeta.minutes +
            TRANSFER_WAIT_MIN +
            walkTransferMin +
            roughLegBMin +
            alightWalkMin;

          if (prevBest && lowerBound > prevBest.score + 4) continue;

          const segBMeta = computeBusSegment(
            graph,
            cand.ref.stops,
            cand.tIdx,
            cand.alight.idx,
            cand.ref.poly
          );
          const totalWalk =
            (board.stop.dist > 40 ? board.stop.dist : 0) +
            (nb.dist > 30 ? nb.dist : 0) +
            (cand.alight.stop.dist > 40 ? cand.alight.stop.dist : 0);
          const totalMinutes =
            INITIAL_WAIT_MIN +
            boardWalkMin +
            segAMeta.minutes +
            TRANSFER_WAIT_MIN +
            walkTransferMin +
            segBMeta.minutes +
            alightWalkMin;

          const hubBonus = isHubStop(stopA.nome) || isHubStop(stopB.nome) ? -3 : 0;
          const score = totalMinutes + totalWalk / 450 + hubBonus;

          if (prevBest && score >= prevBest.score) continue;

          const legs: RouteLeg[] = [];
          if (board.stop.dist > 40) {
            legs.push(
              makeWalkLeg(origin.label || 'Origem', board.stop.nome, origin, board.stop, board.stop.dist)
            );
          }

          legs.push({
            type: 'bus',
            codLinha: refA.line.cod,
            sgl: refA.line.sgl,
            nom: refA.line.nom,
            sent: refA.sent,
            boardStop: {
              cod: board.stop.cod,
              nome: board.stop.nome,
              lat: board.stop.lat,
              lon: board.stop.lon,
            },
            alightStop: stopA,
            stopCount: tAIdx - board.idx,
            estimatedMinutes: segAMeta.minutes,
            points: segAMeta.points,
          });

          if (nb.dist > 30) {
            legs.push(makeWalkLeg(stopA.nome, stopB.nome, stopA, stopB, nb.dist));
          }

          legs.push({
            type: 'bus',
            codLinha: cand.ref.line.cod,
            sgl: cand.ref.line.sgl,
            nom: cand.ref.line.nom,
            sent: cand.ref.sent,
            boardStop: stopB,
            alightStop: {
              cod: cand.alight.stop.cod,
              nome: cand.alight.stop.nome,
              lat: cand.alight.stop.lat,
              lon: cand.alight.stop.lon,
            },
            stopCount: cand.alight.idx - cand.tIdx,
            estimatedMinutes: segBMeta.minutes,
            points: segBMeta.points,
          });

          if (cand.alight.stop.dist > 40) {
            legs.push(
              makeWalkLeg(
                cand.alight.stop.nome,
                destination.label || 'Destino',
                cand.alight.stop,
                destination,
                cand.alight.stop.dist
              )
            );
          }

          bestTransferByPair.set(pairKey, {
            score,
            route: {
              id: `xfer-${refA.line.cod}-${cand.ref.line.cod}-${stopACod}-${nb.cod}`,
              transfers: 1,
              totalMinutes,
              totalWalkMeters: Math.round(totalWalk),
              transferLabel: stopA.nome,
              transferPoint: { lat: stopA.lat, lon: stopA.lon, nome: stopA.nome },
              legs,
            },
          });
        }
      }
    }
  }

  const directSorted = Array.from(bestDirectByLine.values())
    .sort((a, b) => a.score - b.score)
    .map((x) => x.route);

  const transferSorted = Array.from(bestTransferByPair.values())
    .sort((a, b) => a.score - b.score)
    .map((x) => x.route);

  const combined: PlannedRoute[] = [];
  combined.push(...directSorted.slice(0, maxResults));
  if (combined.length < maxResults) {
    // Prefer distinct first/second line combos for diversity
    const usedPairs = new Set<string>();
    for (const r of transferSorted) {
      if (combined.length >= maxResults) break;
      const busLegs = r.legs.filter((l): l is RouteLegBus => l.type === 'bus');
      const sig = busLegs.map((l) => l.codLinha).join('-');
      if (usedPairs.has(sig)) continue;
      usedPairs.add(sig);
      combined.push(r);
    }
  }

/**
 * GTFS-style road projection: keep bus geometry strictly on the OSM road,
 * move rendered stop pins to the exact road-projected endpoints, and anchor
 * adjacent walk legs to those exact points so there is zero gap and zero
 * off-road bus line pulling.
 */
function snapStopCoordsToBusEndpoints(route: PlannedRoute): PlannedRoute {
  const legs = route.legs.map((leg) => ({ ...leg }));
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (leg.type !== 'bus' || leg.points.length < 2) continue;
    const boardPt = leg.points[0];
    const alightPt = leg.points[leg.points.length - 1];
    legs[i] = {
      ...leg,
      boardStop: { ...leg.boardStop, lat: boardPt[0], lon: boardPt[1] },
      alightStop: { ...leg.alightStop, lat: alightPt[0], lon: alightPt[1] },
    };

    const prev = legs[i - 1];
    if (prev && prev.type === 'walk' && prev.points.length >= 2) {
      const pts = [...prev.points];
      pts[pts.length - 1] = boardPt;
      legs[i - 1] = { ...prev, points: pts };
    }

    const next = legs[i + 1];
    if (next && next.type === 'walk' && next.points.length >= 2) {
      const pts = [...next.points];
      pts[0] = alightPt;
      legs[i + 1] = { ...next, points: pts };
    }
  }

  let transferPoint = route.transferPoint;
  if (transferPoint) {
    const firstBus = legs.find((l): l is RouteLegBus => l.type === 'bus');
    if (firstBus) {
      transferPoint = {
        ...transferPoint,
        lat: firstBus.alightStop.lat,
        lon: firstBus.alightStop.lon,
      };
    }
  }

  return { ...route, legs, transferPoint };
}

  if (walkOnlyRoute) {
    const fastestBusMin = combined[0]?.totalMinutes ?? Infinity;
    if (combined.length < maxResults) {
      combined.push(walkOnlyRoute);
    } else if (walkOnlyRoute.totalMinutes <= fastestBusMin + 10) {
      combined[combined.length - 1] = walkOnlyRoute;
    }
    if (walkOnlyRoute.totalMinutes <= fastestBusMin) {
      const idx = combined.indexOf(walkOnlyRoute);
      if (idx > 0) {
        combined.splice(idx, 1);
        combined.unshift(walkOnlyRoute);
      }
    }
  }

  return combined.map(snapStopCoordsToBusEndpoints);
}
