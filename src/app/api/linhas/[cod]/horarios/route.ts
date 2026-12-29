import { NextRequest, NextResponse } from 'next/server';
import { getLinhaHorarios } from '@/lib/siumobile';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ cod: string }> }
) {
  const { cod: codStr } = await context.params;
  const cod = Number(codStr);

  if (!Number.isFinite(cod) || cod <= 0) {
    return NextResponse.json({ error: 'Código de linha inválido.' }, { status: 400 });
  }

  try {
    const result = await getLinhaHorarios(cod);
    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600',
      },
    });
  } catch (err) {
    console.error(`[api/linhas/${cod}/horarios]`, err);
    return NextResponse.json(
      { error: 'Não foi possível carregar os horários desta linha.' },
      { status: 502 }
    );
  }
}
