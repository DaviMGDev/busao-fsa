import { NextRequest, NextResponse } from 'next/server';
import { getParadaDetalhes } from '@/lib/siumobile';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ cod: string }> }
) {
  const { cod: codStr } = await context.params;
  const cod = Number(codStr);

  if (!Number.isFinite(cod) || cod <= 0) {
    return NextResponse.json({ error: 'Código de parada inválido.' }, { status: 400 });
  }

  const acessiveis = req.nextUrl.searchParams.get('acessiveis') === 'true';

  try {
    const details = await getParadaDetalhes(cod, acessiveis);
    return NextResponse.json(details, {
      headers: {
        'Cache-Control': 'public, s-maxage=10, stale-while-revalidate=20',
      },
    });
  } catch (err) {
    console.error(`[api/paradas/${cod}]`, err);
    return NextResponse.json(
      { error: 'Não foi possível consultar a previsão desta parada.' },
      { status: 502 }
    );
  }
}
