import { NextRequest, NextResponse } from 'next/server';
import { getLinhaDetalhes } from '@/lib/siumobile';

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

  try {
    const details = await getLinhaDetalhes(cod, sgl);
    return NextResponse.json(details, {
      headers: {
        'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=30',
      },
    });
  } catch (err) {
    console.error(`[api/linhas/${cod}/detalhes]`, err);
    return NextResponse.json(
      { error: 'Não foi possível carregar os detalhes desta linha.' },
      { status: 502 }
    );
  }
}
