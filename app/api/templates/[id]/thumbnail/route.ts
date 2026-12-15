import { assertBodySize, assertSameOrigin, errorResponse, MAX_THUMB_BYTES, readThumbnail, writeThumbnail } from '@/lib/server/store';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    const thumb = await readThumbnail(id);
    if (!thumb) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(thumb.data), {
      headers: {
        'Content-Type': 'image/png',
        // The library links with ?v=<mtime>, so a changed image gets a new URL.
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Last-Modified': thumb.mtime.toUTCString(),
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Body: raw PNG bytes. */
export async function PUT(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req, 'image/png');
    assertBodySize(req, MAX_THUMB_BYTES);
    const { id } = await params;
    await writeThumbnail(id, new Uint8Array(await req.arrayBuffer()));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
