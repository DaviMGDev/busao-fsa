import { describe, expect, it } from 'vitest';
import { FSA_LANDMARKS, haversineMeters } from '../fsa-places';
import { decodePolyline, polylineLengthMeters } from '../polyline';
import { planTransitRoutes } from '../route-planner';
import { FSA_TRANSIT_GRAPH } from '../transit-graph';
import type { TransitGraph } from '../types';

const mockGraph: TransitGraph = {
  generatedAt: '2026-12-28T00:00:00Z',
  lineCount: 2,
  stopCount: 5,
  stops: {
    '1': [-12.2, -38.97, 'Ponto A'],
    '2': [-12.21, -38.97, 'Ponto B'],
    '3': [-12.22, -38.97, 'Terminal Central'],
    '4': [-12.22, -38.96, 'Ponto D'],
    '5': [-12.22, -38.95, 'Ponto E'],
  },
  lines: [
    {
      cod: 10,
      sgl: '003',
      nom: 'A / TERMINAL',
      dirs: [
        { sent: 'CENTRO', stops: [1, 2, 3] },
        { sent: 'BAIRRO', stops: [3, 2, 1] },
      ],
    },
    {
      cod: 20,
      sgl: '012',
      nom: 'TERMINAL / E',
      dirs: [{ sent: 'LESTE', stops: [3, 4, 5] }],
    },
  ],
};

function isInsideFsaBounds([lat, lon]: [number, number]): boolean {
  return lat >= -13.0 && lat <= -11.5 && lon >= -39.5 && lon <= -38.5;
}

describe('route-planner core logic', () => {
  it('finds direct routes when origin precedes destination on same direction', () => {
    const routes = planTransitRoutes(
      mockGraph,
      { lat: -12.2, lon: -38.97, label: 'Origem' },
      { lat: -12.22, lon: -38.97, label: 'Destino' }
    );
    expect(routes.length).toBeGreaterThan(0);
    expect(routes[0].transfers).toBe(0);
    const bus = routes[0].legs.find((l) => l.type === 'bus');
    expect(bus && bus.type === 'bus' ? bus.sgl : null).toBe('003');
  });

  it('finds 1-transfer route through shared terminal stop', () => {
    const routes = planTransitRoutes(
      mockGraph,
      { lat: -12.2, lon: -38.97, label: 'A' },
      { lat: -12.22, lon: -38.95, label: 'E' }
    );
    expect(routes.length).toBeGreaterThan(0);
    expect(routes[0].transfers).toBe(1);
    const busLegs = routes[0].legs.filter((l) => l.type === 'bus');
    expect(busLegs.map((b) => (b.type === 'bus' ? b.sgl : ''))).toEqual(['003', '012']);
    expect(routes[0].transferLabel).toBe('Terminal Central');
  });

  it('rejects reverse-direction only line when no return exists', () => {
    const routes = planTransitRoutes(
      mockGraph,
      { lat: -12.22, lon: -38.95, label: 'E' },
      { lat: -12.22, lon: -38.96, label: 'D' }
    );
    expect(routes.filter((r) => r.legs.some((l) => l.type === 'bus')).length).toBe(0);
  });

  it('returns empty array for far-away coordinates', () => {
    const routes = planTransitRoutes(
      mockGraph,
      { lat: -12.97, lon: -38.51, label: 'Salvador' },
      { lat: -12.22, lon: -38.97, label: 'FSA' }
    );
    expect(routes).toEqual([]);
  });
});

describe('FSA transit graph integrity', () => {
  it('contains verified Feira de Santana lines, stops, and >=60% encoded street polylines', () => {
    expect(FSA_TRANSIT_GRAPH.lineCount).toBeGreaterThanOrEqual(130);
    expect(FSA_TRANSIT_GRAPH.stopCount).toBeGreaterThanOrEqual(2000);

    const line003 = FSA_TRANSIT_GRAPH.lines.find((l) => l.cod === 8);
    expect(line003).toBeDefined();
    const firstStopName = FSA_TRANSIT_GRAPH.stops[String(line003!.dirs[0].stops[0])]?.[2] ?? '';
    expect(firstStopName.toUpperCase()).not.toContain('JAÍBA');
    expect(firstStopName.toUpperCase()).not.toContain('JAIBA');

    let totalDirs = 0;
    let validPolyDirs = 0;
    for (const line of FSA_TRANSIT_GRAPH.lines) {
      for (const dir of line.dirs) {
        totalDirs++;
        if (dir.poly) {
          const decoded = decodePolyline(dir.poly);
          expect(decoded.length).toBeGreaterThanOrEqual(2);
          for (const pt of decoded) {
            expect(isInsideFsaBounds(pt)).toBe(true);
          }
          validPolyDirs++;
        }
      }
    }
    expect(validPolyDirs / totalDirs).toBe(1);
  });
});

function landmarkCoord(id: string) {
  const lm = FSA_LANDMARKS.find((item) => item.id === id)!;
  return { lat: lm.lat, lon: lm.lon, label: lm.label };
}

describe('walk-only route option', () => {
  it('returns walk-only ranked #1 when destination is faster on foot than by bus', () => {
    const routes = planTransitRoutes(
      FSA_TRANSIT_GRAPH,
      { lat: -12.2195, lon: -38.9605, label: 'Parque Ipê' },
      landmarkCoord('terminal-norte'),
      { maxResults: 6 }
    );
    expect(routes.length).toBeGreaterThan(0);
    expect(routes[0].id).toBe('walk-only');
    expect(routes[0].legs).toHaveLength(1);
    expect(routes[0].legs[0].type).toBe('walk');
    expect(routes[0].totalWalkMeters).toBeLessThanOrEqual(800);
    const busRoutes = routes.filter((r) => r.id !== 'walk-only');
    if (busRoutes.length > 0) {
      expect(routes[0].totalMinutes).toBeLessThanOrEqual(busRoutes[0].totalMinutes);
    }
  });
});

describe('real corridor geometric invariants', () => {
  const corridors = [
    {
      name: 'Tomba -> UEFS',
      origin: landmarkCoord('tomba'),
      dest: landmarkCoord('uefs'),
    },
    {
      name: 'Feiraguay -> UEFS',
      origin: landmarkCoord('feiraguay'),
      dest: landmarkCoord('uefs'),
    },
    {
      name: 'Terminal Central -> Boulevard',
      origin: landmarkCoord('terminal-central'),
      dest: landmarkCoord('boulevard'),
    },
    {
      name: 'Parque Ipê (BR-116 123A) -> UEFS',
      origin: { lat: -12.226, lon: -38.96, label: 'Parque Ipê' },
      dest: landmarkCoord('uefs'),
    },
  ];

  for (const corridor of corridors) {
    it(`produces geometrically valid routes for ${corridor.name}`, () => {
      const routes = planTransitRoutes(FSA_TRANSIT_GRAPH, corridor.origin, corridor.dest, {
        maxResults: 6,
      });
      expect(routes.length).toBeGreaterThan(0);

      for (const route of routes) {
        expect(route.totalMinutes).toBeGreaterThan(0);
        const busLegs = route.legs.filter((l) => l.type === 'bus');
        expect(busLegs.length).toBeGreaterThanOrEqual(1);

        for (const leg of route.legs) {
          expect(leg.points.length).toBeGreaterThanOrEqual(2);
          for (const pt of leg.points) {
            expect(Number.isFinite(pt[0])).toBe(true);
            expect(Number.isFinite(pt[1])).toBe(true);
            expect(isInsideFsaBounds(pt)).toBe(true);
          }

          if (leg.type === 'walk') {
            expect(leg.durationMinutes).toBeGreaterThanOrEqual(1);
            expect(leg.distanceMeters).toBeGreaterThanOrEqual(0);
          } else {
            // Bus leg endpoints must connect tightly to board/alight stops (no detached gap)
            const startGap = haversineMeters(
              leg.points[0][0],
              leg.points[0][1],
              leg.boardStop.lat,
              leg.boardStop.lon
            );
            const endGap = haversineMeters(
              leg.points[leg.points.length - 1][0],
              leg.points[leg.points.length - 1][1],
              leg.alightStop.lat,
              leg.alightStop.lon
            );
            expect(startGap).toBeLessThanOrEqual(15);
            expect(endGap).toBeLessThanOrEqual(15);

            // When a sliced SIU polyline is used (more vertices than stops),
            // verify there are no gigantic jump segments (>900m) indicating bad slicing.
            if (leg.points.length > leg.stopCount + 1) {
              for (let i = 1; i < leg.points.length; i++) {
                const segLen = haversineMeters(
                  leg.points[i - 1][0],
                  leg.points[i - 1][1],
                  leg.points[i][0],
                  leg.points[i][1]
                );
                expect(segLen).toBeLessThanOrEqual(900);
              }
              const straightDist = haversineMeters(
                leg.boardStop.lat,
                leg.boardStop.lon,
                leg.alightStop.lat,
                leg.alightStop.lon
              );
              if (straightDist > 400) {
                expect(polylineLengthMeters(leg.points) / straightDist).toBeLessThanOrEqual(2.8);
              }
            }
          }
        }
      }
    });
  }
});
