import { NextRequest, NextResponse } from 'next/server';
import { getLinhas } from '@/lib/siumobile';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const force = req.nextUrl.searchParams.get('refresh') === '1';
    const linhas = await getLinhas(force);
    return NextResponse.json(
      { linhas, total: linhas.length },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=1800',
        },
      }
    );
  } catch (err) {
    console.error('[api/linhas]', err);
    return NextResponse.json(
      { error: 'Não foi possível carregar as linhas do SIU Mobile.' },
      { status: 502 }
    );
  }
}
