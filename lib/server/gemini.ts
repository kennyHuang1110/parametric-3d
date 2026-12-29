import 'server-only';
import { headerSize, MAX_IMAGE_BYTES, pixelProblem, sniffImage } from '@/lib/image-guard';
import type { SizeId } from '@/lib/ai/types';

/**
 * The one place that talks to Google (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-01).
 * Interactions API, one stateless request per picture (`store: false`: Google
 * is asked not to keep the exchange for later retrieval). The address is
 * fixed; nothing a page sends can change where the request goes (SEC-03).
 */
const GOOGLE = 'https://generativelanguage.googleapis.com';

/** Tests point this at a stand-in on the same computer; any other address is ignored, so the key only ever goes to Google. */
function origin(): string {
  const v = process.env.P3D_GEMINI_TEST_ORIGIN;
  return v && /^http:\/\/127\.0\.0\.1:\d+$/.test(v) ? v : GOOGLE;
}
const TIMEOUT = () => {
  const n = Number(process.env.P3D_AI_TIMEOUT_MS);
  return n >= 100 && n <= 280_000 ? n : 120_000;
};

/** `charged`: whether Google may have made (and billed) a picture all the same. */
export class AiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly charged: boolean) {
    super(message);
  }
}

const BLOCKED = new Set(['safety', 'jailbreak', 'prohibited_content', 'blocklist']);

/** Google's refusal in the user's words. Its own message is never passed on: it could repeat what was sent (SEC-07). */
export function explain(status: number, body: unknown): AiError {
  // Some refusals come wrapped in a list.
  const err = ((Array.isArray(body) ? body[0] : body) as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof err?.code === 'string' ? err.code : '';
  const text = typeof err?.message === 'string' ? err.message : '';
  if (BLOCKED.has(code)) return new AiError('Google 的安全篩選擋下了這個內容：請換個說法或換一張參考圖片', 422, 'blocked', false);
  if (status === 401 || status === 403 || /api key not valid/i.test(text)) return new AiError('Google 不接受這把 API Key：請到「AI 設定」確認。剛建立的 Key 可能要等一分鐘才生效', 502, 'key', false);
  if (status === 404) return new AiError('Google 找不到這個模型：請換一個模型', 502, 'model', false);
  if (status === 429 && /limit: 0\b/.test(text)) return new AiError('這把 Key 的 Google 專案是免費方案，生圖模型沒有免費額度：要先在 Google AI Studio 開通付費，才能生圖', 402, 'billing', false);
  if (status === 429) return new AiError('Google 的用量上限到了：請稍後再試', 429, 'quota', false);
  if (status >= 500) return new AiError('Google 的服務暫時沒有回應：請稍後再試', 502, 'upstream', true);
  return new AiError('Google 不接受這個請求：請調整內容後再試', 502, 'refused', false);
}

/** The last picture among the answer's output steps; pictures inside thinking steps are drafts. */
export function pictureOf(body: unknown): { mime: string; bytes: Buffer } | null {
  const steps = (body as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps)) return null;
  let found: string | null = null;
  for (const s of steps as { type?: unknown; content?: unknown }[]) {
    if (s?.type !== 'model_output' || !Array.isArray(s.content)) continue;
    for (const c of s.content as { type?: unknown; data?: unknown }[]) if (c?.type === 'image' && typeof c.data === 'string') found = c.data;
  }
  if (!found) return null;
  const bytes = Buffer.from(found, 'base64');
  const mime = pictureMime(bytes);
  return mime ? { mime, bytes } : null;
}

/** The type the bytes really are, when it is one that is passed on and not too large to decode. */
export function pictureMime(bytes: Uint8Array): string | null {
  const kind = sniffImage(bytes);
  if (kind !== 'png' && kind !== 'jpeg' && kind !== 'webp') return null;
  const size = headerSize(bytes, kind);
  if (!size || pixelProblem(size.width, size.height)) return null;
  return `image/${kind}`;
}

/** Read a body up to a limit, whatever length it declares. */
export async function readLimited(body: ReadableStream<Uint8Array> | null, max: number): Promise<string | null> {
  if (!body) return '';
  const chunks: Uint8Array[] = [];
  let n = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function makePicture(o: { key: string; model: string; prompt: string; aspect: string; size: SizeId; image?: { mime: string; data: string }; signal: AbortSignal }) {
  const timeout = AbortSignal.timeout(TIMEOUT());
  const signal = AbortSignal.any([o.signal, timeout]);
  let status: number, text: string | null;
  try {
    const r = await fetch(`${origin()}/v1beta/interactions`, {
      method: 'POST',
      headers: { 'x-goog-api-key': o.key, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({
        model: o.model,
        store: false,
        input: [{ type: 'text', text: o.prompt }, ...(o.image ? [{ type: 'image', mime_type: o.image.mime, data: o.image.data }] : [])],
        response_format: { type: 'image', aspect_ratio: o.aspect, image_size: o.size },
      }),
      signal,
      // A redirect would carry the key elsewhere.
      redirect: 'error',
      cache: 'no-store',
    });
    status = r.status;
    text = await readLimited(r.body, MAX_IMAGE_BYTES * 2);
  } catch {
    if (o.signal.aborted) throw new AiError('已取消', 499, 'cancelled', true);
    if (timeout.aborted) throw new AiError('等太久沒有結果，已停止等待：請再試一次', 504, 'timeout', true);
    throw new AiError('連不到 Google：請檢查網路。本機圖片和建模功能不受影響', 502, 'network', true);
  }
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch { /* judged below */ }
  if (status < 200 || status >= 300) throw explain(status, body);
  const picture = pictureOf(body);
  if (!picture) throw new AiError('Google 這次沒有給出可用的圖片：請把內容說得更具體，或再試一次', 502, 'empty', true);
  return picture;
}
