import 'server-only';
import { headerSize, MAX_IMAGE_BYTES, pixelProblem, sniffImage } from '@/lib/image-guard';
import type { RatioId, SizeId } from '@/lib/ai/types';

/**
 * What the clients for Google and OpenAI share: one guarded request, the
 * checks on what comes back, and errors in this tool's own words
 * (docs/AI-IMAGE-TO-PRINT-SPEC.md, SEC-02, SEC-04, SEC-07).
 */
export interface PictureRequest {
  key: string;
  model: string;
  prompt: string;
  ratio: RatioId;
  size: SizeId;
  image?: { mime: string; data: string };
  signal: AbortSignal;
}
export interface Made {
  mime: string;
  bytes: Buffer;
  /** What it cost, when the answer says. */
  usd?: number;
}

/** Tests point a client at a stand-in on the same computer; any other address is ignored, so a key only ever goes to its own company. */
export function originOf(real: string, test: string | undefined): string {
  return test && /^http:\/\/127\.0\.0\.1:\d+$/.test(test) ? test : real;
}
const TIMEOUT = () => {
  const n = Number(process.env.P3D_AI_TIMEOUT_MS);
  return n >= 100 && n <= 280_000 ? n : 120_000;
};

/** `charged`: whether the company may have made (and billed) a picture all the same. */
export class AiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly charged: boolean) {
    super(message);
  }
}

/** The type the bytes really are, when it is one that is passed on and not too large to decode. */
export function pictureMime(bytes: Uint8Array): string | null {
  const kind = sniffImage(bytes);
  if (kind !== 'png' && kind !== 'jpeg' && kind !== 'webp') return null;
  const size = headerSize(bytes, kind);
  if (!size || pixelProblem(size.width, size.height)) return null;
  return `image/${kind}`;
}

/** Base64 from an answer, as a picture that is safe to pass on; null when it is not one. */
export function pictureFrom(data: unknown): Made | null {
  if (typeof data !== 'string' || !data) return null;
  const bytes = Buffer.from(data, 'base64');
  const mime = pictureMime(bytes);
  return mime ? { mime, bytes } : null;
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

/** POST JSON with the time limit and the caller's cancel; gives the status and the parsed body (null when it is not JSON). */
export async function post(o: { url: string; headers: Record<string, string>; body: unknown; signal: AbortSignal; name: string }): Promise<{ status: number; body: unknown }> {
  const timeout = AbortSignal.timeout(TIMEOUT());
  try {
    const r = await fetch(o.url, {
      method: 'POST',
      headers: { ...o.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(o.body),
      signal: AbortSignal.any([o.signal, timeout]),
      // A redirect would carry the key elsewhere.
      redirect: 'error',
      cache: 'no-store',
    });
    const text = await readLimited(r.body, MAX_IMAGE_BYTES * 2);
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch { /* judged by the caller */ }
    return { status: r.status, body };
  } catch {
    if (o.signal.aborted) throw new AiError('已取消', 499, 'cancelled', true);
    if (timeout.aborted) throw new AiError('等太久沒有結果，已停止等待：請再試一次', 504, 'timeout', true);
    throw new AiError(`連不到 ${o.name}：請檢查網路。本機圖片和建模功能不受影響`, 502, 'network', true);
  }
}

/** Refusals both companies share, by what they mean. */
export const refusal = {
  blocked: (name: string) => new AiError(`${name} 的安全篩選擋下了這個內容：請換個說法或換一張參考圖片`, 422, 'blocked', false),
  key: (name: string) => new AiError(`${name} 不接受這把 API Key：請到「AI 設定」確認。剛建立的 Key 可能要等一分鐘才生效`, 502, 'key', false),
  model: (name: string) => new AiError(`${name} 找不到這個模型，或這把 Key 不能使用它：請換一個模型`, 502, 'model', false),
  quota: (name: string) => new AiError(`${name} 的用量上限到了：請稍後再試`, 429, 'quota', false),
  upstream: (name: string) => new AiError(`${name} 的服務暫時沒有回應：請稍後再試`, 502, 'upstream', true),
  refused: (name: string) => new AiError(`${name} 不接受這個請求：請調整內容後再試`, 502, 'refused', false),
  empty: (name: string) => new AiError(`${name} 這次沒有給出可用的圖片：請把內容說得更具體，或再試一次`, 502, 'empty', true),
};
