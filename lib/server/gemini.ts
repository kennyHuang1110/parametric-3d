import 'server-only';
import { RATIOS } from '@/lib/ai/types';
import { AiError, originOf, pictureFrom, post, refusal, type Made, type PictureRequest } from './ai-http';

/**
 * Pictures from Google (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-01): the Gemini
 * Interactions API, one stateless request per picture (`store: false`: Google
 * is asked not to keep the exchange for later retrieval). The address is
 * fixed; nothing a page sends can change where the request goes (SEC-03).
 */
const NAME = 'Google';
const BLOCKED = new Set(['safety', 'jailbreak', 'prohibited_content', 'blocklist']);

/** Google's refusal in the user's words. Its own message is never passed on: it could repeat what was sent (SEC-07). */
function explain(status: number, body: unknown): AiError {
  // Some refusals come wrapped in a list.
  const err = ((Array.isArray(body) ? body[0] : body) as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof err?.code === 'string' ? err.code : '';
  const text = typeof err?.message === 'string' ? err.message : '';
  if (BLOCKED.has(code)) return refusal.blocked(NAME);
  if (status === 401 || status === 403 || /api key not valid/i.test(text)) return refusal.key(NAME);
  if (status === 404) return refusal.model(NAME);
  if (status === 429 && /limit: 0\b/.test(text)) return new AiError('這把 Key 的 Google 專案是免費方案，生圖模型沒有免費額度：要先在 Google AI Studio 開通付費，才能生圖', 402, 'billing', false);
  if (status === 429) return refusal.quota(NAME);
  return status >= 500 ? refusal.upstream(NAME) : refusal.refused(NAME);
}

/** The last picture among the answer's output steps; pictures inside thinking steps are drafts. */
function pictureOf(body: unknown): Made | null {
  const steps = (body as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps)) return null;
  let found: unknown = null;
  for (const s of steps as { type?: unknown; content?: unknown }[]) {
    if (s?.type !== 'model_output' || !Array.isArray(s.content)) continue;
    for (const c of s.content as { type?: unknown; data?: unknown }[]) if (c?.type === 'image' && typeof c.data === 'string') found = c.data;
  }
  return pictureFrom(found);
}

export async function googlePicture(o: PictureRequest): Promise<Made> {
  const { status, body } = await post({
    url: `${originOf('https://generativelanguage.googleapis.com', process.env.P3D_GEMINI_TEST_ORIGIN)}/v1beta/interactions`,
    headers: { 'x-goog-api-key': o.key, 'Api-Revision': '2026-05-20' },
    body: {
      model: o.model,
      store: false,
      input: [{ type: 'text', text: o.prompt }, ...(o.image ? [{ type: 'image', mime_type: o.image.mime, data: o.image.data }] : [])],
      response_format: { type: 'image', aspect_ratio: RATIOS.find((r) => r.id === o.ratio)!.ask, image_size: o.size },
    },
    signal: o.signal,
    name: NAME,
  });
  if (status < 200 || status >= 300) throw explain(status, body);
  const made = pictureOf(body);
  if (!made) throw refusal.empty(NAME);
  return made;
}
