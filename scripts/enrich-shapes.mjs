import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GRAPH_PATH = join(__dirname, '..', 'src', 'data', 'fsa-transit-graph.json');

const SIU_BASE = 'http://fsa.siumobile.com.br:6060/siumobile-ws-v01/rest/ws';
const HEADERS = {
  'X-Requested-With': 'com.tacom.siumobilefsa',
  'User-Agent': 'Mozilla/5.0',
  Accept: '*/*',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stripJsonp(raw) {
  const trimmed = String(raw ?? '').trim();
  const first = trimmed.indexOf('(');
  const last = trimmed.lastIndexOf(')');
  if (first === -1 || last === -1 || last <= first) return trimmed;
  return trimmed.slice(first + 1, last).trim();
}

function normSigla(s) {
  return String(s ?? '')
    .trim()
    .toUpperCase()
    .replace(/^0+/, '');
}

function encodeSigned(value) {
  let num = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (num >= 0x20) {
    out += String.fromCharCode((0x20 | (num & 0x1f)) + 63);
    num >>= 5;
  }
  out += String.fromCharCode(num + 63);
  return out;
}

function encodePolyline(points) {
  let prevLat = 0;
  let prevLon = 0;
  let out = '';
  for (const [lat, lon] of points) {
    const iLat = Math.round(lat * 1e5);
    const iLon = Math.round(lon * 1e5);
    out += encodeSigned(iLat - prevLat);
    out += encodeSigned(iLon - prevLon);
    prevLat = iLat;
    prevLon = iLon;
  }
  return out;
}

function projectPointOnPolyline(points, target, minSegIdx = 0) {
  const cosLat = Math.cos((target[0] * Math.PI) / 180);
  const metersPerLat = 111320;
  const metersPerLon = 111320 * cosLat;
  let bestSeg = minSegIdx;
  let bestT = 0;
  let bestDist = Infinity;

  for (let i = Math.max(0, minSegIdx); i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const ax = (a[1] - target[1]) * metersPerLon;
    const ay = (a[0] - target[0]) * metersPerLat;
    const bx = (b[1] - target[1]) * metersPerLon;
    const by = (b[0] - target[0]) * metersPerLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq)) : 0;
    const dist = Math.hypot(ax + t * dx, ay + t * dy);
    if (dist < bestDist) {
      bestDist = dist;
      bestSeg = i;
      bestT = t;
    }
  }
  return { pos: bestSeg + bestT, distMeters: bestDist };
}

function median(arr) {
  if (arr.length === 0) return Infinity;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function sampleIndices(length, maxCount) {
  if (length <= maxCount) return Array.from({ length }, (_, i) => i);
  const out = new Set();
  for (let i = 0; i < maxCount; i++) {
    out.add(Math.round((i / (maxCount - 1)) * (length - 1)));
  }
  return Array.from(out).sort((a, b) => a - b);
}

function scorePolylineForDir(points, dirStops, stopsMap) {
  const validStops = dirStops.map((c) => stopsMap[String(c)]).filter(Boolean);
  if (validStops.length < 2 || points.length < 2) {
    return { ok: false, score: Infinity, monotonic: 0, medDist: Infinity };
  }
  const indices = sampleIndices(validStops.length, 10);
  const sampled = indices.map((i) => [validStops[i][0], validStops[i][1]]);

  const positions = [];
  const dists = [];
  for (const pt of sampled) {
    const pr = projectPointOnPolyline(points, pt, 0);
    positions.push(pr.pos);
    dists.push(pr.distMeters);
  }

  let forwardSteps = 0;
  for (let i = 1; i < positions.length; i++) {
    if (positions[i] >= positions[i - 1] - 0.15) forwardSteps++;
  }
  const monotonic = positions.length > 1 ? forwardSteps / (positions.length - 1) : 1;
  const medDist = median(dists);

  // Also check end-to-end forward displacement along polyline
  const netForward = positions[positions.length - 1] - positions[0];
  const ok = medDist < 250 && monotonic >= 0.65 && netForward > 0;
  const score = medDist + (1 - monotonic) * 800 + (netForward <= 0 ? 5000 : 0);
  return { ok, score, monotonic, medDist };
}

async function fetchJsonp(path, retries = 2, timeoutMs = 10000) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${SIU_BASE}${path}`, { headers: HEADERS, signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text || !text.trim()) throw new Error('empty');
      return JSON.parse(stripJsonp(text));
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(250 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
}

async function fetchOsrmDriving(stopCoords) {
  const indices = sampleIndices(stopCoords.length, 24);
  const sampled = indices.map((i) => stopCoords[i]);
  if (sampled.length < 2) return null;
  const coordStr = sampled.map(([lat, lon]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join(';');

  const urls = [
    `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
  ];

  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) continue;
      const data = await res.json();
      const coords = data.routes?.[0]?.geometry?.coordinates;
      if (data.code === 'Ok' && Array.isArray(coords) && coords.length >= 2) {
        return coords.map(([lon, lat]) => [lat, lon]);
      }
    } catch {
      // try next endpoint
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function runPool(items, concurrency, delayMs, worker) {
  let cursor = 0;
  async function next() {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      await worker(items[idx], idx);
      if (delayMs > 0) await sleep(delayMs);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => next()));
}

async function main() {
  const raw = await readFile(GRAPH_PATH, 'utf8');
  const graph = JSON.parse(raw);
  const stopsMap = graph.stops;
  const itPolyCache = new Map();
  const stopPrevCache = new Map();

  let totalDirs = 0;
  let siuMatched = 0;
  let osrmMatched = 0;
  let missingDirs = 0;
  const unmatched = [];

  async function getStopPrevs(stopCod) {
    if (stopPrevCache.has(stopCod)) return stopPrevCache.get(stopCod);
    try {
      const data = await fetchJsonp(`/V3/buscarPrevisoes/${stopCod}/false/0/null/retornoJSON`, 1, 8000);
      const list = Array.isArray(data.previsoes) ? data.previsoes : [];
      stopPrevCache.set(stopCod, list);
      return list;
    } catch {
      stopPrevCache.set(stopCod, []);
      return [];
    }
  }

  async function getItineraryPoly(codIt) {
    if (itPolyCache.has(codIt)) return itPolyCache.get(codIt);
    try {
      const data = await fetchJsonp(`/V3/buscarItinerario/${codIt}/0/null/retornoJSONItinerario`, 2, 10000);
      const rawPts = Array.isArray(data.itinerarios) ? data.itinerarios : [];
      const pts = [];
      for (const p of rawPts) {
        const lat = Number(p.coordY);
        const lon = Number(p.coordX);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (lat < -13.5 || lat > -11.0 || lon < -40.5 || lon > -37.5) continue;
        pts.push([lat, lon]);
      }
      itPolyCache.set(codIt, pts);
      return pts;
    } catch {
      itPolyCache.set(codIt, []);
      return [];
    }
  }

  console.log(`[1/2] Discovering & matching SIU itineraries for ${graph.lines.length} lines...`);
  await runPool(graph.lines, 4, 40, async (line, idx) => {
    const targetSgl = normSigla(line.sgl);
    const candidateIts = new Set();

    // Probe up to 3 evenly spaced stops per direction
    const probeStops = new Set();
    for (const dir of line.dirs) {
      const n = dir.stops.length;
      if (n === 0) continue;
      probeStops.add(dir.stops[0]);
      if (n > 3) probeStops.add(dir.stops[Math.floor(n / 3)]);
      if (n > 6) probeStops.add(dir.stops[Math.floor((2 * n) / 3)]);
    }

    for (const stopCod of probeStops) {
      const prevs = await getStopPrevs(stopCod);
      for (const p of prevs) {
        if (normSigla(p.sgLin) !== targetSgl) continue;
        const codIt = Number(p.codItinerario);
        if (Number.isFinite(codIt) && codIt > 0) candidateIts.add(codIt);
      }
    }

    const candidates = [];
    for (const codIt of candidateIts) {
      const pts = await getItineraryPoly(codIt);
      if (pts.length >= 2) candidates.push({ codIt, pts });
    }

    for (const dir of line.dirs) {
      totalDirs++;
      let best = null;
      for (const c of candidates) {
        const res = scorePolylineForDir(c.pts, dir.stops, stopsMap);
        if (res.ok && (!best || res.score < best.score)) {
          best = { codIt: c.codIt, pts: c.pts, score: res.score };
        }
      }
      if (best) {
        dir.codIt = best.codIt;
        dir.poly = encodePolyline(best.pts);
        siuMatched++;
      } else {
        unmatched.push({ line, dir });
      }
    }

    if ((idx + 1) % 20 === 0 || idx === graph.lines.length - 1) {
      console.log(
        `  lines: ${idx + 1}/${graph.lines.length} | SIU matched: ${siuMatched}/${totalDirs} | pending fallback: ${unmatched.length}`
      );
    }
  });

  // Save Phase 1 (SIU shapes) immediately so progress is never lost
  graph.generatedAt = new Date().toISOString();
  await writeFile(GRAPH_PATH, JSON.stringify(graph), 'utf8');
  console.log(`  Saved Phase 1 checkpoint (${siuMatched}/${totalDirs} SIU shapes).`);

  if (unmatched.length > 0) {
    console.log(`[2/2] Running OSRM driving fallback for ${unmatched.length} unmatched directions...`);
    await runPool(unmatched, 1, 200, async ({ dir }, idx) => {
      const coords = dir.stops
        .map((c) => stopsMap[String(c)])
        .filter(Boolean)
        .map((e) => [e[0], e[1]]);
      const pts = await fetchOsrmDriving(coords);
      if (pts && pts.length >= 2) {
        dir.poly = encodePolyline(pts);
        osrmMatched++;
      } else {
        missingDirs++;
      }
      if ((idx + 1) % 10 === 0 || idx === unmatched.length - 1) {
        console.log(`  OSRM fallback: ${idx + 1}/${unmatched.length} (ok: ${osrmMatched}, missing: ${missingDirs})`);
      }
    });
  }

  graph.generatedAt = new Date().toISOString();
  const out = JSON.stringify(graph);
  await writeFile(GRAPH_PATH, out, 'utf8');

  console.log('\n=== Shape Enrichment Summary ===');
  console.log(`Total directions: ${totalDirs}`);
  console.log(`SIU street shapes: ${siuMatched}`);
  console.log(`OSRM driving fallback: ${osrmMatched}`);
  console.log(`Still missing: ${missingDirs}`);
  console.log(`Coverage: ${(((siuMatched + osrmMatched) / Math.max(1, totalDirs)) * 100).toFixed(1)}%`);
  console.log(`Output size: ${(Buffer.byteLength(out, 'utf8') / 1024).toFixed(1)} KB`);
}

main().catch((err) => {
  console.error('enrich-shapes failed:', err);
  process.exit(1);
});
