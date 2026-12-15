import { assertBodySize, assertSameOrigin, errorResponse, listPresets, savePreset } from '@/lib/server/store';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    return Response.json({ presets: await listPresets(id) });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Body: { name, note?, values, overwrite? } */
export async function POST(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req, 'application/json');
    assertBodySize(req, 1024 * 1024);
    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return Response.json({ error: '格式錯誤' }, { status: 400 });
    return Response.json({ preset: await savePreset(id, body) });
  } catch (e) {
    return errorResponse(e);
  }
}
