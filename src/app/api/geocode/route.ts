import { NextRequest, NextResponse } from 'next/server';
import { metric } from '@vercel/functions';
import { FSA_CENTER, FSA_LANDMARKS, haversineMeters } from '@/lib/fsa-places';
import type { GeocodedPlace } from '@/lib/types';

export const dynamic = 'force-dynamic';

function emitMetric(name: string, value: number, tags?: Record<string, string>) {
  try {
    metric(name, value, tags);
  } catch {
    // No-op outside supported runtime
  }
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    suburb?: string;
    city?: string;
    state?: string;
  };
}

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim();
  if (q.length < 2) {
    const defaults: GeocodedPlace[] = FSA_LANDMARKS.map((lm) => ({
      id: `lm-${lm.id}`,
      label: lm.label,
      subtitle: 'Feira de Santana · Local popular',
      lat: lm.lat,
      lon: lm.lon,
      source: 'landmark',
    }));
    return NextResponse.json({ results: defaults });
  }

  const nq = normalize(q);
  const landmarkMatches: GeocodedPlace[] = FSA_LANDMARKS.filter((lm) =>
    normalize(lm.label).includes(nq)
  ).map((lm) => ({
    id: `lm-${lm.id}`,
    label: lm.label,
    subtitle: 'Feira de Santana · Local popular',
    lat: lm.lat,
    lon: lm.lon,
    source: 'landmark',
  }));

  const startedAt = performance.now();
  const photonResults: GeocodedPlace[] = [];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
      `${q} Feira de Santana`
    )}&lat=${FSA_CENTER[0]}&lon=${FSA_CENTER[1]}&limit=8`;

    const res = await fetch(url, {
      headers: { 'User-Agent': 'BusaoFSA/2.0 (https://busao-fsa.vercel.app)' },
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as { features?: PhotonFeature[] };
      const seen = new Set(landmarkMatches.map((l) => normalize(l.label)));

      for (const f of data.features ?? []) {
        const coords = f.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        const [lon, lat] = coords;
        if (haversineMeters(FSA_CENTER[0], FSA_CENTER[1], lat, lon) > 35000) continue;

        const p = f.properties ?? {};
        const primary =
          p.name ||
          [p.street, p.housenumber].filter(Boolean).join(', ') ||
          p.district ||
          'Local';
        const subParts = [p.district || p.suburb, p.city || 'Feira de Santana'].filter(
          Boolean
        );
        const key = normalize(`${primary}-${lat.toFixed(3)}-${lon.toFixed(3)}`);
        if (seen.has(key) || seen.has(normalize(primary))) continue;
        seen.add(key);

        photonResults.push({
          id: `ph-${p.osm_id ?? `${lat}-${lon}`}`,
          label: primary,
          subtitle: subParts.join(' · '),
          lat,
          lon,
          source: 'photon',
        });
      }
      emitMetric('siumobile.requests', 1, { endpoint: 'geocode', outcome: 'success' });
    } else {
      emitMetric('siumobile.requests', 1, { endpoint: 'geocode', outcome: 'error' });
    }
  } catch {
    emitMetric('siumobile.requests', 1, { endpoint: 'geocode', outcome: 'error' });
  } finally {
    emitMetric('siumobile.duration_ms', Math.round(performance.now() - startedAt), {
      endpoint: 'geocode',
    });
  }

  return NextResponse.json(
    { results: [...landmarkMatches, ...photonResults].slice(0, 8) },
    {
      headers: {
        'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
      },
    }
  );
}
