import { NextRequest, NextResponse } from 'next/server';
import { getLinhaVeiculos } from '@/lib/siumobile';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ cod: string }> }
) {
  const { cod: codStr } = await context.params;
  const cod = Number(codStr);

  if (!Number.isFinite(cod) || cod <= 0) {
    return NextResponse.json({ error: 'Código de linha inválido.' }, { status: 400 });
  }

  const sgl = req.nextUrl.searchParams.get('sgl') ?? undefined;
  const itinerarios = req.nextUrl.searchParams.get('itinerarios') ?? undefined;

  try {
    const result = await getLinhaVeiculos(cod, sgl, itinerarios);
    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'public, s-maxage=10, stale-while-revalidate=15',
      },
    });
  } catch (err) {
    console.error(`[api/linhas/${cod}/veiculos]`, err);
    return NextResponse.json(
      { error: 'Não foi possível atualizar os veículos desta linha.' },
      { status: 502 }
    );
  }
}
