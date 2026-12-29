import { NextRequest, NextResponse } from 'next/server';
import { FSA_CENTER, haversineMeters } from '@/lib/fsa-places';
import { getParadasProximas } from '@/lib/siumobile';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const latRaw = searchParams.get('lat');
  const lonRaw = searchParams.get('lon');
  const raioRaw = searchParams.get('raio');

  const lat = latRaw !== null ? Number(latRaw) : FSA_CENTER[0];
  const lon = lonRaw !== null ? Number(lonRaw) : FSA_CENTER[1];
  const raio = raioRaw !== null ? Number(raioRaw) : 1000;

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(raio)) {
    return NextResponse.json(
      { error: 'Parâmetros lat, lon ou raio inválidos.' },
      { status: 400 }
    );
  }

  try {
    const stops = await getParadasProximas(lat, lon, raio);
    const enriched = stops
      .map((s) => ({
        ...s,
        distanceMeters: haversineMeters(lat, lon, s.lat, s.lon),
      }))
      .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));

    return NextResponse.json(
      { paradas: enriched, total: enriched.length, centro: { lat, lon } },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300',
        },
      }
    );
  } catch (err) {
    console.error('[api/paradas/proximas]', err);
    return NextResponse.json(
      { error: 'Não foi possível buscar paradas próximas.' },
      { status: 502 }
    );
  }
}
