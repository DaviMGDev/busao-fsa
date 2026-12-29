import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = join(__dirname, '..', 'src', 'data', 'fsa-transit-graph.json');

const SIU_BASE = 'http://fsa.siumobile.com.br:6060/siumobile-ws-v01/rest/ws';
const HEADERS = {
  'X-Requested-With': 'com.tacom.siumobilefsa',
  'User-Agent': 'Mozilla/5.0',
  Accept: '*/*',
};

function stripJsonp(raw) {
  const trimmed = String(raw ?? '').trim();
  const first = trimmed.indexOf('(');
  const last = trimmed.lastIndexOf(')');
  if (first === -1 || last === -1 || last <= first) return trimmed;
  return trimmed.slice(first + 1, last).trim();
}

function parsePythonDictObject(token) {
  try {
    const normalized = token.replace(/'([^']*)'/g, (_, inner) => JSON.stringify(inner));
    return JSON.parse(normalized);
  } catch {
    const out = {};
    const pairRe = /'([^']+)'\s*:\s*'([^']*)'/g;
    let m;
    while ((m = pairRe.exec(token)) !== null) out[m[1]] = m[2];
    return Object.keys(out).length > 0 ? out : null;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJsonp(path, retries = 2, timeoutMs = 12000) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${SIU_BASE}${path}`, {
        headers: HEADERS,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text || !text.trim()) throw new Error('empty body');
      return JSON.parse(stripJsonp(text));
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(300 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
}

async function runPool(items, concurrency, delayMs, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
      if (delayMs > 0) await sleep(delayMs);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => next()));
  return results;
}

async function main() {
  console.log('[1/3] Fetching lines list from SIU Mobile FSA...');
  const rawLines = await fetchJsonp('/buscarLinhas/retornoJSONListaLinhas');
  const tokens = (rawLines.linhas ?? []).join(',').match(/\{[^{}]+\}/g) ?? [];
  const seenLine = new Set();
  const lines = [];

  for (const token of tokens) {
    const obj = parsePythonDictObject(token);
    if (!obj) continue;
    const cod = Number(obj.cod);
    if (!Number.isFinite(cod) || seenLine.has(cod)) continue;
    seenLine.add(cod);
    lines.push({
      cod,
      sgl: String(obj.sgl ?? '').trim(),
      nom: String(obj.nom ?? '').trim().replace(/\s+/g, ' '),
    });
  }
  lines.sort((a, b) => a.sgl.localeCompare(b.sgl, 'pt-BR', { numeric: true }));
  console.log(`Found ${lines.length} lines.`);

  console.log('[2/3] Fetching ordered stops per line (V3/buscarParadasPorLinha)...');
  const uniqueStopCodes = new Set();
  const lineGraphs = [];
  let lineErrors = 0;

  await runPool(lines, 4, 80, async (line, idx) => {
    try {
      const data = await fetchJsonp(`/V3/buscarParadasPorLinha/${line.cod}/0/null/retornoJSON`);
      const bySent = new Map();
      for (const p of data.paradas ?? []) {
        const stopCod = Number(p.cod);
        if (!Number.isFinite(stopCod) || stopCod <= 0) continue;
        const sent = String(p.sent ?? 'ÚNICO').trim() || 'ÚNICO';
        let list = bySent.get(sent);
        if (!list) {
          list = [];
          bySent.set(sent, list);
        }
        if (list[list.length - 1] !== stopCod) {
          list.push(stopCod);
        }
        uniqueStopCodes.add(stopCod);
      }

      const dirs = [];
      for (const [sent, stopList] of bySent.entries()) {
        if (stopList.length >= 2) dirs.push({ sent, stops: stopList });
      }
      if (dirs.length > 0) {
        lineGraphs.push({ cod: line.cod, sgl: line.sgl, nom: line.nom, dirs });
      }
    } catch {
      lineErrors++;
    }
    if ((idx + 1) % 25 === 0 || idx === lines.length - 1) {
      console.log(`  lines processed: ${idx + 1}/${lines.length} (unique stops: ${uniqueStopCodes.size}, errors: ${lineErrors})`);
    }
  });

  const stopCodes = Array.from(uniqueStopCodes).sort((a, b) => a - b);
  console.log(`[3/3] Fetching coordinates for ${stopCodes.length} unique stops (buscarDadosParada)...`);
  const stops = {};
  let stopErrors = 0;

  await runPool(stopCodes, 8, 50, async (cod, idx) => {
    try {
      const data = await fetchJsonp(`/buscarDadosParada/${cod}/0/retornoJSONPontosItinerario`);
      const first = (data.paradas ?? [])[0];
      if (!first) return;
      const lat = Number(first.y);
      const lon = Number(first.x);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      // Sanity check around Feira de Santana region
      if (lat < -13.5 || lat > -11.0 || lon < -40.5 || lon > -37.5) return;
      const nome = String(first.desc ?? '').trim().replace(/\s+/g, ' ') || `Parada #${cod}`;
      stops[String(cod)] = [
        Number(lat.toFixed(6)),
        Number(lon.toFixed(6)),
        nome,
      ];
    } catch {
      stopErrors++;
    }
    if ((idx + 1) % 200 === 0 || idx === stopCodes.length - 1) {
      console.log(`  stops processed: ${idx + 1}/${stopCodes.length} (valid: ${Object.keys(stops).length}, errors: ${stopErrors})`);
    }
  });

  // Filter directions to keep only stops with valid coordinates
  const validLines = [];
  for (const line of lineGraphs) {
    const dirs = line.dirs
      .map((d) => ({
        sent: d.sent,
        stops: d.stops.filter((c) => stops[String(c)] !== undefined),
      }))
      .filter((d) => d.stops.length >= 2);
    if (dirs.length > 0) {
      validLines.push({ cod: line.cod, sgl: line.sgl, nom: line.nom, dirs });
    }
  }
  validLines.sort((a, b) => a.sgl.localeCompare(b.sgl, 'pt-BR', { numeric: true }));

  const payload = {
    generatedAt: new Date().toISOString(),
    lineCount: validLines.length,
    stopCount: Object.keys(stops).length,
    stops,
    lines: validLines,
  };

  await mkdir(dirname(OUT_PATH), { recursive: true });
  await writeFile(OUT_PATH, JSON.stringify(payload), 'utf8');
  console.log(`Done! Saved ${validLines.length} lines and ${Object.keys(stops).length} stops to ${OUT_PATH}`);
}

main().catch((err) => {
  console.error('build-graph failed:', err);
  process.exit(1);
});
