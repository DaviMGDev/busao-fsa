import { metric } from '@vercel/functions';
import { getGraphLine, getStopsForLine } from './transit-graph';
import { decodePolyline } from './polyline';
import type {
  ArrivalPrediction,
  BusLine,
  BusStop,
  BusVehicle,
  ItineraryRoute,
  LineDetailsResponse,
  LineTimetableResponse,
  LineVehiclesResponse,
  StopDetailsResponse,
  StopLineSummary,
  TimetableEntry,
} from './types';

const SIU_BASE = 'http://fsa.siumobile.com.br:6060/siumobile-ws-v01/rest/ws';
const SIU_HEADERS: Record<string, string> = {
  'X-Requested-With': 'com.tacom.siumobilefsa',
  'User-Agent': 'Mozilla/5.0',
  Accept: '*/*',
};

const LINES_TTL_MS = 30 * 60 * 1000;
const ITINERARY_TTL_MS = 6 * 60 * 60 * 1000;

interface CacheEntry<T> {
  ts: number;
  data: T;
}

let linesCache: CacheEntry<BusLine[]> | null = null;
const itineraryCache = new Map<number, CacheEntry<[number, number][]>>();

function emitMetric(name: string, value: number, tags?: Record<string, string>) {
  try {
    metric(name, value, tags);
  } catch {
    // No-op outside supported runtime
  }
}

export function normSigla(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase().replace(/^0+/, '') || '0';
}

export function stripJsonp(raw: string): string {
  const trimmed = raw.trim();
  const first = trimmed.indexOf('(');
  const last = trimmed.lastIndexOf(')');
  if (first === -1 || last === -1 || last <= first) {
    return trimmed;
  }
  return trimmed.slice(first + 1, last).trim();
}

async function fetchSiu<T>(
  path: string,
  endpointTag: string,
  timeoutMs = 12000
): Promise<T> {
  const startedAt = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${SIU_BASE}${path}`, {
      method: 'GET',
      headers: SIU_HEADERS,
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`SIU HTTP ${res.status} on ${endpointTag}`);
    }

    const rawText = await res.text();
    if (!rawText || !rawText.trim()) {
      throw new Error(`SIU empty response on ${endpointTag}`);
    }

    const jsonStr = stripJsonp(rawText);
    const parsed = JSON.parse(jsonStr) as T;

    emitMetric('siumobile.requests', 1, {
      endpoint: endpointTag,
      outcome: 'success',
    });
    return parsed;
  } catch (err) {
    emitMetric('siumobile.requests', 1, {
      endpoint: endpointTag,
      outcome: 'error',
    });
    throw err;
  } finally {
    clearTimeout(timer);
    emitMetric('siumobile.duration_ms', Math.round(performance.now() - startedAt), {
      endpoint: endpointTag,
    });
  }
}

export function parsePythonDictObject(token: string): Record<string, string> | null {
  try {
    // Replace single-quoted keys/values safely without breaking apostrophes inside names
    const normalized = token.replace(/'([^']*)'/g, (_, inner: string) =>
      JSON.stringify(inner)
    );
    return JSON.parse(normalized) as Record<string, string>;
  } catch {
    const out: Record<string, string> = {};
    const pairRe = /'([^']+)'\s*:\s*'([^']*)'/g;
    let m: RegExpExecArray | null;
    while ((m = pairRe.exec(token)) !== null) {
      out[m[1]] = m[2];
    }
    return Object.keys(out).length > 0 ? out : null;
  }
}

export function parsePredictionTime(prev: string): {
  minutes: number | null;
  departureTime: string | null;
} {
  const upper = String(prev ?? '').trim().toUpperCase();
  const depMatch = upper.match(/SA[IÍ]DA\D*(\d{1,2}:\d{2})/);
  if (depMatch) {
    return { minutes: null, departureTime: depMatch[1] };
  }
  const minMatch = upper.match(/(\d{1,3})\s*MIN/);
  if (minMatch) {
    return { minutes: Number(minMatch[1]), departureTime: null };
  }
  if (upper.includes('AGORA') || upper.includes('CHEGANDO') || upper === '< 1') {
    return { minutes: 0, departureTime: null };
  }
  return { minutes: null, departureTime: null };
}

function isAccessibleFlag(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1 || raw === 2;
  const s = String(raw ?? '').trim().toUpperCase();
  return s === 'S' || s === 'TRUE' || s === '1' || s === '2' || s.includes('ACES');
}

function formatNowBahia(): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Bahia',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toLocaleTimeString('pt-BR');
  }
}

interface RawLinhasResponse {
  sucesso?: boolean;
  linhas?: string[];
}

export async function getLinhas(force = false): Promise<BusLine[]> {
  if (!force && linesCache && Date.now() - linesCache.ts < LINES_TTL_MS) {
    return linesCache.data;
  }

  const data = await fetchSiu<RawLinhasResponse>(
    '/buscarLinhas/retornoJSONListaLinhas',
    'buscarLinhas'
  );

  const joined = (data.linhas ?? []).join(',');
  const tokens = joined.match(/\{[^{}]+\}/g) ?? [];
  const seen = new Set<number>();
  const lines: BusLine[] = [];

  for (const token of tokens) {
    const obj = parsePythonDictObject(token);
    if (!obj) continue;
    const cod = Number(obj.cod);
    if (!Number.isFinite(cod) || seen.has(cod)) continue;
    seen.add(cod);
    lines.push({
      cod,
      sgl: (obj.sgl ?? '').trim(),
      nom: (obj.nom ?? '').trim().replace(/\s+/g, ' '),
      praca: (obj.praca ?? 'FSA').trim(),
    });
  }

  lines.sort((a, b) =>
    a.sgl.localeCompare(b.sgl, 'pt-BR', { numeric: true, sensitivity: 'base' })
  );

  if (lines.length > 0) {
    linesCache = { ts: Date.now(), data: lines };
  }

  return lines;
}

interface RawParadaCoord {
  cod: number | string;
  siu?: string;
  x?: number | string;
  y?: number | string;
  desc?: string;
  cor?: number;
}

interface RawParadasResponse {
  sucesso?: boolean;
  paradas?: RawParadaCoord[];
}

export async function getParadasProximas(
  lat: number,
  lon: number,
  raio = 1000
): Promise<BusStop[]> {
  const safeRaio = Math.min(Math.max(Math.round(raio), 100), 3000);
  const data = await fetchSiu<RawParadasResponse>(
    `/buscarParadasProximas/${lon}/${lat}/${safeRaio}/retornoJSON`,
    'buscarParadasProximas'
  );

  const stops: BusStop[] = [];
  for (const p of data.paradas ?? []) {
    const stopLat = Number(p.y);
    const stopLon = Number(p.x);
    const cod = Number(p.cod);
    if (!Number.isFinite(cod) || !Number.isFinite(stopLat) || !Number.isFinite(stopLon)) {
      continue;
    }
    stops.push({
      cod,
      siu: String(p.siu ?? '').trim(),
      nome: String(p.desc ?? '').trim().replace(/\s+/g, ' ') || `Parada #${cod}`,
      lat: stopLat,
      lon: stopLon,
      cor: typeof p.cor === 'number' ? p.cor : undefined,
    });
  }

  return stops;
}

interface RawPrevisao {
  sgLin?: string;
  apelidoLinha?: string;
  prev?: string;
  numVeicGestor?: string | number;
  codItinerario?: number | string;
  tpAcess?: unknown;
  cor?: number;
}

interface RawPrevisoesResponse {
  sucesso?: boolean;
  previsoes?: RawPrevisao[];
  horaConsulta?: string;
}

interface RawLinhaDaParada {
  cod_linha?: number | string;
  num_linha?: string;
  descricao?: string;
  cor?: number;
}

interface RawLinhasDaParadaResponse {
  sucesso?: boolean;
  linhas?: RawLinhaDaParada[];
}

export async function getParadaDetalhes(
  cod: number,
  acessiveisOnly = false
): Promise<StopDetailsResponse> {
  const flag = acessiveisOnly ? 'true' : 'false';

  const [prevRes, linesRes] = await Promise.allSettled([
    fetchSiu<RawPrevisoesResponse>(
      `/V3/buscarPrevisoes/${cod}/${flag}/0/null/retornoJSON`,
      'buscarPrevisoes'
    ),
    fetchSiu<RawLinhasDaParadaResponse>(
      `/retornaLinhasQueAtendemParada/${cod}/0/retornoJSON`,
      'linhasDaParada'
    ),
  ]);

  const rawPrev = prevRes.status === 'fulfilled' ? prevRes.value : null;
  const rawLines = linesRes.status === 'fulfilled' ? linesRes.value : null;

  if (!rawPrev && !rawLines) {
    throw new Error(`Failed to fetch stop ${cod} details`);
  }

  const previsoes: ArrivalPrediction[] = (rawPrev?.previsoes ?? []).map((p) => {
    const prevText = String(p.prev ?? '').trim();
    const { minutes, departureTime } = parsePredictionTime(prevText);
    const codIt = Number(p.codItinerario);
    return {
      sgLin: String(p.sgLin ?? '').trim(),
      apelidoLinha: String(p.apelidoLinha ?? '').trim(),
      prev: prevText,
      minutes,
      departureTime,
      numVeicGestor: String(p.numVeicGestor ?? '').trim(),
      codItinerario: Number.isFinite(codIt) && codIt > 0 ? codIt : null,
      acessivel: isAccessibleFlag(p.tpAcess),
      cor: typeof p.cor === 'number' ? p.cor : undefined,
    };
  });

  const linhas: StopLineSummary[] = [];
  for (const l of rawLines?.linhas ?? []) {
    const codLinha = Number(l.cod_linha);
    if (!Number.isFinite(codLinha)) continue;
    linhas.push({
      codLinha,
      numLinha: String(l.num_linha ?? '').trim(),
      descricao: String(l.descricao ?? '').trim().replace(/\s+/g, ' '),
      cor: typeof l.cor === 'number' ? l.cor : undefined,
    });
  }

  linhas.sort((a, b) =>
    a.numLinha.localeCompare(b.numLinha, 'pt-BR', { numeric: true })
  );

  return {
    cod,
    horaConsulta: rawPrev?.horaConsulta ?? formatNowBahia(),
    acessiveisOnly,
    previsoes,
    linhas,
  };
}

interface RawQroResponse {
  sucesso?: boolean;
  qros?: Array<{
    origem?: string;
    horario?: string;
    tipoDia?: string;
  }>;
}

export async function getLinhaHorarios(cod: number): Promise<LineTimetableResponse> {
  const data = await fetchSiu<RawQroResponse>(
    `/retornaQroLinha/${cod}/0/retornoJSON`,
    'retornaQroLinha'
  );

  const qros: TimetableEntry[] = (data.qros ?? [])
    .map((q) => ({
      origem: String(q.origem ?? '').trim(),
      horario: String(q.horario ?? '').trim(),
      tipoDia: String(q.tipoDia ?? 'Dia Útil').trim(),
    }))
    .filter((q) => q.horario.length > 0);

  return { cod, qros };
}

interface RawParadaLinha {
  cod: number | string;
  end?: string;
  siu?: string;
  sent?: string;
}

interface RawParadasLinhaResponse {
  sucesso?: boolean;
  paradas?: RawParadaLinha[];
}

interface RawItinerarioResponse {
  sucesso?: boolean;
  itinerarios?: Array<{
    coordX?: number | string;
    coordY?: number | string;
  }>;
}

interface RawVeiculosResponse {
  sucesso?: boolean;
  veiculos?: Array<{
    numVeicGestor?: string | number;
    lat?: number | string;
    long?: number | string;
    direcao?: number | string;
    descricao?: string;
    cod?: string | number;
    cor?: number;
    tpAcess?: unknown;
    flagAnimacao?: string | boolean;
  }>;
}

async function discoverActiveItineraries(
  paradaCodes: number[],
  sgl: string
): Promise<number[]> {
  if (paradaCodes.length === 0) return [];

  const n = paradaCodes.length;
  const candidateIdx = Array.from(
    new Set([0, Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4), n - 1])
  ).slice(0, 5);

  const targetSigla = normSigla(sgl);
  const results = await Promise.allSettled(
    candidateIdx.map((idx) =>
      fetchSiu<RawPrevisoesResponse>(
        `/V3/buscarPrevisoes/${paradaCodes[idx]}/false/0/null/retornoJSON`,
        'discoverItinerary',
        8000
      )
    )
  );

  const found = new Set<number>();
  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const p of res.value.previsoes ?? []) {
      if (normSigla(p.sgLin) === targetSigla) {
        const it = Number(p.codItinerario);
        if (Number.isFinite(it) && it > 0) {
          found.add(it);
        }
      }
    }
  }

  return Array.from(found).sort((a, b) => a - b).slice(0, 4);
}

async function fetchItineraryPolyline(
  codIt: number
): Promise<[number, number][]> {
  const cached = itineraryCache.get(codIt);
  if (cached && Date.now() - cached.ts < ITINERARY_TTL_MS) {
    return cached.data;
  }

  const data = await fetchSiu<RawItinerarioResponse>(
    `/V3/buscarItinerario/${codIt}/0/null/retornoJSONItinerario`,
    'buscarItinerario'
  );

  const points: [number, number][] = [];
  for (const pt of data.itinerarios ?? []) {
    const lat = Number(pt.coordY);
    const lon = Number(pt.coordX);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      points.push([lat, lon]);
    }
  }

  if (points.length >= 2) {
    itineraryCache.set(codIt, { ts: Date.now(), data: points });
  }

  return points;
}

async function fetchVehiclesForItinerary(codIt: number): Promise<BusVehicle[]> {
  const data = await fetchSiu<RawVeiculosResponse>(
    `/V3/retornaVeiculosMapa/${codIt}/0/null/retornoJSONVeiculos`,
    'retornaVeiculosMapa'
  );

  const vehicles: BusVehicle[] = [];
  for (const v of data.veiculos ?? []) {
    const lat = Number(v.lat);
    const lon = Number(v.long);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const direcao = Number(v.direcao);
    vehicles.push({
      numVeicGestor: String(v.numVeicGestor ?? v.cod ?? '').trim(),
      lat,
      lon,
      direcao: Number.isFinite(direcao) ? direcao : 0,
      descricao: String(v.descricao ?? '').trim(),
      codItinerario: codIt,
      cod: v.cod !== undefined ? String(v.cod) : undefined,
      cor: typeof v.cor === 'number' ? v.cor : undefined,
      acessivel: v.tpAcess !== undefined ? isAccessibleFlag(v.tpAcess) : undefined,
      flagAnimacao:
        v.flagAnimacao === true || String(v.flagAnimacao).toLowerCase() === 'true',
    });
  }

  return vehicles;
}

function dedupeVehicles(list: BusVehicle[]): BusVehicle[] {
  const map = new Map<string, BusVehicle>();
  for (const v of list) {
    const key = v.numVeicGestor || `${v.codItinerario}-${v.lat}-${v.lon}`;
    if (!map.has(key)) {
      map.set(key, v);
    }
  }
  return Array.from(map.values());
}

export async function getLinhaDetalhes(
  cod: number,
  sglParam?: string
): Promise<LineDetailsResponse> {
  const [linesList, stopsCoordRes, stopsOrderRes] = await Promise.allSettled([
    getLinhas(),
    fetchSiu<RawParadasResponse>(
      `/V3/buscarParadasPorLinhaComCoordenadas/${cod}/0/null/retornoJSONH`,
      'paradasPorLinhaCoord'
    ),
    fetchSiu<RawParadasLinhaResponse>(
      `/V3/buscarParadasPorLinha/${cod}/0/null/retornoJSON`,
      'paradasPorLinha'
    ),
  ]);

  const lineInfo =
    linesList.status === 'fulfilled'
      ? linesList.value.find((l) => l.cod === cod)
      : undefined;

  const sgl = (sglParam || lineInfo?.sgl || '').trim();
  const nom = lineInfo?.nom || `Linha ${sgl || cod}`;

  const sentByStopCod = new Map<number, string>();
  const orderedStopCodes: number[] = [];
  if (stopsOrderRes.status === 'fulfilled') {
    for (const p of stopsOrderRes.value.paradas ?? []) {
      const stopCod = Number(p.cod);
      if (!Number.isFinite(stopCod)) continue;
      orderedStopCodes.push(stopCod);
      if (p.sent) {
        sentByStopCod.set(stopCod, String(p.sent).trim());
      }
    }
  }

  // Prefer the verified SIU Mobile transit graph (fixes TACOM's buggy buscarParadasPorLinhaComCoordenadas)
  const graphStops = getStopsForLine(cod);
  const paradas: BusStop[] = [...graphStops];

  if (paradas.length === 0 && stopsCoordRes.status === 'fulfilled') {
    const seenStops = new Set<number>();
    for (const p of stopsCoordRes.value.paradas ?? []) {
      const stopCod = Number(p.cod);
      const lat = Number(p.y);
      const lon = Number(p.x);
      if (
        !Number.isFinite(stopCod) ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        seenStops.has(stopCod)
      ) {
        continue;
      }
      seenStops.add(stopCod);
      paradas.push({
        cod: stopCod,
        siu: String(p.siu ?? '').trim(),
        nome: String(p.desc ?? '').trim().replace(/\s+/g, ' ') || `Parada #${stopCod}`,
        lat,
        lon,
        cor: typeof p.cor === 'number' ? p.cor : undefined,
        sent: sentByStopCod.get(stopCod),
      });
    }
  }

  // Prefer pre-indexed street-accurate polylines & codItinerarios from the transit graph
  const graphLine = getGraphLine(cod);
  const preIndexedCodIts = Array.from(
    new Set(
      (graphLine?.dirs ?? [])
        .map((d) => d.codIt)
        .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
    )
  );

  const sampleCodes =
    orderedStopCodes.length > 0 ? orderedStopCodes : paradas.map((p) => p.cod);
  const codItinerarios =
    preIndexedCodIts.length > 0
      ? preIndexedCodIts
      : sgl
        ? await discoverActiveItineraries(sampleCodes, sgl)
        : [];

  const itinerarios: ItineraryRoute[] = [];
  const allVehicles: BusVehicle[] = [];

  // Pre-indexed street polylines render instantly 24/7 even with 0 live buses
  if (graphLine) {
    graphLine.dirs.forEach((dir, idx) => {
      if (!dir.poly) return;
      const pts = decodePolyline(dir.poly);
      if (pts.length >= 2) {
        itinerarios.push({
          codItinerario: dir.codIt ?? -(idx + 1),
          points: pts,
        });
      }
    });
  }

  const coveredIts = new Set(itinerarios.map((it) => it.codItinerario));
  if (codItinerarios.length > 0) {
    const itResults = await Promise.allSettled(
      codItinerarios.map(async (codIt) => {
        const [points, vehicles] = await Promise.all([
          coveredIts.has(codIt)
            ? Promise.resolve([] as [number, number][])
            : fetchItineraryPolyline(codIt).catch(() => [] as [number, number][]),
          fetchVehiclesForItinerary(codIt).catch(() => [] as BusVehicle[]),
        ]);
        return { codIt, points, vehicles };
      })
    );

    for (const r of itResults) {
      if (r.status !== 'fulfilled') continue;
      if (r.value.points.length >= 2 && !coveredIts.has(r.value.codIt)) {
        itinerarios.push({
          codItinerario: r.value.codIt,
          points: r.value.points,
        });
        coveredIts.add(r.value.codIt);
      }
      allVehicles.push(...r.value.vehicles);
    }
  }

  if (itinerarios.length === 0 && graphLine) {
    // Last-resort fallback from verified graph stops
    const stopByCod = new Map(paradas.map((p) => [p.cod, p]));
    graphLine.dirs.slice(0, 2).forEach((dir, idx) => {
      const pts: [number, number][] = [];
      for (const sc of dir.stops) {
        const st = stopByCod.get(sc);
        if (st) pts.push([st.lat, st.lon]);
      }
      if (pts.length >= 2) {
        itinerarios.push({ codItinerario: -(idx + 1), points: pts });
      }
    });
  }

  return {
    cod,
    sgl,
    nom,
    paradas,
    itinerarios,
    codItinerarios,
    veiculos: dedupeVehicles(allVehicles),
    horaConsulta: formatNowBahia(),
  };
}

export async function getLinhaVeiculos(
  cod: number,
  sglParam?: string,
  itinerariosCsv?: string
): Promise<LineVehiclesResponse> {
  let codItinerarios: number[] = [];

  if (itinerariosCsv) {
    codItinerarios = itinerariosCsv
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0)
      .slice(0, 4);
  }

  if (codItinerarios.length === 0) {
    const graphLine = getGraphLine(cod);
    codItinerarios = Array.from(
      new Set(
        (graphLine?.dirs ?? [])
          .map((d) => d.codIt)
          .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
      )
    );
  }

  if (codItinerarios.length === 0) {
    let sgl = (sglParam || '').trim();
    if (!sgl) {
      const lines = await getLinhas().catch(() => []);
      sgl = lines.find((l) => l.cod === cod)?.sgl ?? '';
    }
    if (sgl) {
      const stopsOrder = await fetchSiu<RawParadasLinhaResponse>(
        `/V3/buscarParadasPorLinha/${cod}/0/null/retornoJSON`,
        'paradasPorLinha'
      ).catch(() => ({ paradas: [] as RawParadaLinha[] }));

      const stopCodes = (stopsOrder.paradas ?? [])
        .map((p) => Number(p.cod))
        .filter((n) => Number.isFinite(n));
      codItinerarios = await discoverActiveItineraries(stopCodes, sgl);
    }
  }

  const results = await Promise.allSettled(
    codItinerarios.map((codIt) => fetchVehiclesForItinerary(codIt))
  );

  const vehicles: BusVehicle[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') {
      vehicles.push(...r.value);
    }
  }

  return {
    cod,
    codItinerarios,
    veiculos: dedupeVehicles(vehicles),
    horaConsulta: formatNowBahia(),
  };
}
