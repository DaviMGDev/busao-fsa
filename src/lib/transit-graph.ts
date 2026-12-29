import rawGraph from '@/data/fsa-transit-graph.json';
import type { BusStop, TransitGraph, TransitGraphLine } from './types';

export const FSA_TRANSIT_GRAPH = rawGraph as unknown as TransitGraph;

const lineMap = new Map<number, TransitGraphLine>();
for (const line of FSA_TRANSIT_GRAPH.lines) {
  lineMap.set(line.cod, line);
}

export function getGraphStop(cod: number): BusStop | null {
  const entry = FSA_TRANSIT_GRAPH.stops[String(cod)];
  if (!entry) return null;
  return {
    cod,
    siu: '',
    lat: entry[0],
    lon: entry[1],
    nome: entry[2],
  };
}

export function getGraphLine(cod: number): TransitGraphLine | null {
  return lineMap.get(cod) ?? null;
}

export function getStopsForLine(cod: number): BusStop[] {
  const line = lineMap.get(cod);
  if (!line) return [];

  const seen = new Set<number>();
  const result: BusStop[] = [];
  for (const dir of line.dirs) {
    for (const stopCod of dir.stops) {
      if (seen.has(stopCod)) continue;
      const entry = FSA_TRANSIT_GRAPH.stops[String(stopCod)];
      if (!entry) continue;
      seen.add(stopCod);
      result.push({
        cod: stopCod,
        siu: '',
        lat: entry[0],
        lon: entry[1],
        nome: entry[2],
        sent: dir.sent,
      });
    }
  }
  return result;
}
