import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GRAPH_PATH = join(__dirname, '..', 'src', 'data', 'fsa-transit-graph.json');
const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/trace_route';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function decodePolyline(encoded, precision = 5) {
  if (!encoded) return [];
  const factor = Math.pow(10, precision);
  const points = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    lat += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    lon += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    points.push([lat / factor, lon / factor]);
  }
  return points;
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

function encodePolyline5(points) {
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

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function polylineLengthMeters(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  }
  return total;
}

function subsample(points, maxCount) {
  if (points.length <= maxCount) return points;
  const out = [];
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round((i / (maxCount - 1)) * (points.length - 1));
    out.push(points[idx]);
  }
  return out;
}

function inFsaBounds([lat, lon]) {
  return lat >= -13.5 && lat <= -11.0 && lon >= -40.5 && lon <= -37.5;
}

async function callValhalla(inputPts, shapeMatch, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = {
      shape: inputPts.map(([lat, lon]) => ({ lat, lon })),
      costing: 'bus',
      shape_match: shapeMatch,
      trace_options: {
        search_radius: 60,
        gps_accuracy: 25,
      },
    };
    const res = await fetch(VALHALLA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const legs = json?.trip?.legs;
    if (!Array.isArray(legs) || legs.length === 0) return null;

    const merged = [];
    for (const leg of legs) {
      if (!leg?.shape) continue;
      const pts = decodePolyline(leg.shape, 6);
      for (const p of pts) {
        if (!inFsaBounds(p)) continue;
        const prev = merged[merged.length - 1];
        if (!prev || Math.abs(p[0] - prev[0]) > 1e-6 || Math.abs(p[1] - prev[1]) > 1e-6) {
          merged.push(p);
        }
      }
    }
    return merged.length >= 2 ? merged : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function snapDirection(inputPts) {
  const sampled = subsample(inputPts, 180);
  const inputLen = polylineLengthMeters(sampled);

  for (const mode of ['map_snap', 'walk_or_snap']) {
    const snapped = await callValhalla(sampled, mode);
    if (!snapped) continue;
    const matchedLen = polylineLengthMeters(snapped);
    // Reject absurd detours (>1.8x or +1500m over input trace)
    if (matchedLen <= Math.max(inputLen * 1.8, inputLen + 1500)) {
      return snapped;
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

  const tasks = [];
  for (const line of graph.lines) {
    for (const dir of line.dirs) {
      tasks.push({ line, dir });
    }
  }

  console.log(`Snapping ${tasks.length} directions via Valhalla HMM (costing: bus)...`);
  let matched = 0;
  let keptOriginal = 0;
  let stillMissing = 0;
  let processed = 0;

  await runPool(tasks, 2, 220, async ({ dir }) => {
    const inputPts = dir.poly
      ? decodePolyline(dir.poly, 5)
      : dir.stops
          .map((c) => graph.stops[String(c)])
          .filter(Boolean)
          .map((s) => [s[0], s[1]]);

    if (inputPts.length >= 2) {
      const snapped = await snapDirection(inputPts);
      if (snapped) {
        dir.poly = encodePolyline5(snapped);
        matched++;
      } else if (dir.poly) {
        keptOriginal++;
      } else {
        stillMissing++;
      }
    } else {
      stillMissing++;
    }

    processed++;
    if (processed % 25 === 0 || processed === tasks.length) {
      console.log(
        `  ${processed}/${tasks.length} | valhalla: ${matched} | keptOrig: ${keptOriginal} | missing: ${stillMissing}`
      );
      if (processed % 50 === 0) {
        await writeFile(GRAPH_PATH, JSON.stringify(graph), 'utf8');
      }
    }
  });

  graph.generatedAt = new Date().toISOString();
  const out = JSON.stringify(graph);
  await writeFile(GRAPH_PATH, out, 'utf8');

  console.log('\n=== Valhalla Bus Map-Matching Summary ===');
  console.log(`Total directions: ${tasks.length}`);
  console.log(`Valhalla snapped: ${matched}`);
  console.log(`Kept original SIU: ${keptOriginal}`);
  console.log(`Still missing: ${stillMissing}`);
  console.log(`Total with poly: ${matched + keptOriginal}/${tasks.length} (${(((matched + keptOriginal) / tasks.length) * 100).toFixed(1)}%)`);
  console.log(`Output size: ${(Buffer.byteLength(out, 'utf8') / 1024).toFixed(1)} KB`);
}

main().catch((err) => {
  console.error('snap-shapes-valhalla failed:', err);
  process.exit(1);
});
