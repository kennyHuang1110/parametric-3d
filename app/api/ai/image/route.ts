import { aiKeyStatus, canEditKey, readAiKey } from '@/lib/server/ai-key';
import { refund, reserve, usage } from '@/lib/server/ai-usage';
import { AiError, makePicture, pictureMime, readLimited } from '@/lib/server/gemini';
import { assertBodySize, assertSameOrigin, errorResponse, StoreError } from '@/lib/server/store';
import { checkRequest, MAX_REF_BYTES, MODELS, priceOf, RATIOS, UNKNOWN_USD, type AiModel, type AiStatus, type ImageAnswer } from '@/lib/ai/types';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };
const MAX_BODY = Math.ceil(MAX_REF_BYTES / 3) * 4 + 64 * 1024;

/** The known models, plus the one the server's owner names in GEMINI_IMAGE_MODEL, which then comes first. */
function models(): AiModel[] {
  const own = process.env.GEMINI_IMAGE_MODEL?.trim();
  if (!own || !/^[a-z0-9.-]{3,80}$/i.test(own)) return MODELS;
  const known = MODELS.find((m) => m.id === own);
  return [known ?? { id: own, label: own, usd: { '1K': UNKNOWN_USD, '2K': UNKNOWN_USD } }, ...MODELS.filter((m) => m !== known)];
}

/** Spending the key's money is for the computer the server runs on, like setting the key. */
const allowed = (req: Request) => process.env.P3D_REMOTE_AI === '1' || canEditKey(req);

export async function GET(req: Request) {
  try {
    const list = models();
    const body: AiStatus = { configured: (await aiKeyStatus(req)).configured, allowed: allowed(req), models: list, defaultModel: list[0].id, usage: await usage() };
    return Response.json(body, { headers });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req, 'application/json');
    if (!allowed(req)) throw new StoreError('只能在執行這個工具的電腦上（用 localhost 開啟）生圖', 403);
    assertBodySize(req, MAX_BODY);
    const text = await readLimited(req.body, MAX_BODY);
    if (text === null) throw new StoreError('內容太大', 413);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new StoreError('內容不是 JSON', 400);
    }
    const list = models();
    const checked = checkRequest(raw, list);
    if (!checked.ok) throw new StoreError(checked.error, 400);
    const r = checked.req;
    let image: { mime: string; data: string } | undefined;
    if (r.image) {
      const mime = pictureMime(Buffer.from(r.image, 'base64'));
      if (!mime) throw new StoreError('參考圖片不是可用的 PNG、JPG 或 WebP，或像素太多', 415);
      image = { mime, data: r.image };
    }
    const key = await readAiKey();
    if (!key) throw new StoreError('還沒有設定 Gemini API Key', 409);

    const usd = priceOf(list, r.model, r.size)!;
    const day = await reserve(usd);
    try {
      const p = await makePicture({ key, model: r.model, prompt: r.prompt, aspect: RATIOS.find((x) => x.id === r.ratio)!.ask, size: r.size, image, signal: req.signal });
      const body: ImageAnswer = { mime: p.mime, data: p.bytes.toString('base64'), usd, usage: await usage() };
      return Response.json(body, { headers });
    } catch (e) {
      if (!(e instanceof AiError)) throw e;
      if (!e.charged) await refund(day, usd);
      return Response.json({ error: e.message, code: e.code, usage: await usage() }, { status: e.status, headers });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
