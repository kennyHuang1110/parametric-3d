import { aiKeyStatus, providerOf, removeAiKey, saveAiKey } from '@/lib/server/ai-key';
import { assertBodySize, assertSameOrigin, errorResponse, StoreError } from '@/lib/server/store';

// The answer depends on a file and the environment, and must never be cached.
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

/** Whether a key is set and where it comes from. The key itself is never sent. */
export async function GET(req: Request) {
  try {
    return Response.json(await aiKeyStatus(req, providerOf(req)), { headers });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Body: { "key": "..." }. */
export async function PUT(req: Request) {
  try {
    assertSameOrigin(req, 'application/json');
    assertBodySize(req, 2048);
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw new StoreError('內容不是 JSON', 400);
    }
    await saveAiKey(req, providerOf(req), (body as { key?: unknown } | null)?.key);
    return Response.json(await aiKeyStatus(req, providerOf(req)), { headers });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    await removeAiKey(req, providerOf(req));
    return Response.json(await aiKeyStatus(req, providerOf(req)), { headers });
  } catch (e) {
    return errorResponse(e);
  }
}
