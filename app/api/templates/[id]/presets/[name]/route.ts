import { deletePreset, errorResponse } from '@/lib/server/store';

type Ctx = { params: Promise<{ id: string; name: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const { id, name } = await params;
    await deletePreset(id, name);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
