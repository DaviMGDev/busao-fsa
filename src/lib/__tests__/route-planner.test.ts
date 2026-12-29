import { describe, expect, it } from 'vitest';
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

describe('route-planner', () => {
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
    expect(routes.length).toBe(0);
  });

  it('returns empty array for far-away coordinates', () => {
    const routes = planTransitRoutes(
      mockGraph,
      { lat: -12.97, lon: -38.51, label: 'Salvador' },
      { lat: -12.22, lon: -38.97, label: 'FSA' }
    );
    expect(routes).toEqual([]);
  });

  it('has real Feira de Santana graph with UEFS -> Terminal Central route and accurate Line 003 stops', () => {
    expect(FSA_TRANSIT_GRAPH.lineCount).toBeGreaterThan(100);
    expect(FSA_TRANSIT_GRAPH.stopCount).toBeGreaterThan(1000);

    const line003 = FSA_TRANSIT_GRAPH.lines.find((l) => l.cod === 8);
    expect(line003).toBeDefined();
    const firstStopName = FSA_TRANSIT_GRAPH.stops[String(line003!.dirs[0].stops[0])]?.[2] ?? '';
    expect(firstStopName.toUpperCase()).not.toContain('JAÍBA');
    expect(firstStopName.toUpperCase()).not.toContain('JAIBA');

    const routes = planTransitRoutes(
      FSA_TRANSIT_GRAPH,
      { lat: -12.1997, lon: -38.9722, label: 'UEFS' },
      { lat: -12.2598, lon: -38.9615, label: 'Terminal Central' }
    );
    expect(routes.length).toBeGreaterThan(0);
    expect(routes[0].transfers).toBe(0);
  });
});
