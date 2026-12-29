import 'server-only';
import { RATIOS } from '@/lib/ai/types';
import { AiError, originOf, pictureFrom, post, refusal, type Made, type PictureRequest } from './ai-http';

/**
 * Pictures from OpenAI (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-01): the Images
 * API, `generations` for text alone and `edits` with a picture. Same rules as
 * for Google: a fixed address, nothing of its error text passed on.
 */
const NAME = 'OpenAI';
const UNPAID = new Set(['insufficient_quota', 'credit_balance_exhausted', 'billing_not_active', 'billing_hard_limit_reached', 'api_key_spend_limit_exceeded', 'project_spend_limit_exceeded', 'organization_spend_limit_exceeded', 'organization_usage_limit_exceeded']);
const BLOCKED = new Set(['moderation_blocked', 'content_policy_violation', 'invalid_prompt']);

function explain(status: number, body: unknown): AiError {
  const err = (body as { error?: { code?: unknown; type?: unknown; message?: unknown } } | null)?.error;
  const code = typeof err?.code === 'string' ? err.code : '';
  const type = typeof err?.type === 'string' ? err.type : '';
  const text = typeof err?.message === 'string' ? err.message : '';
  if (UNPAID.has(code) || UNPAID.has(type)) return new AiError('OpenAI 帳號沒有可用的 API 額度，或到了你設定的花費上限：要先在 OpenAI 平台儲值。ChatGPT 訂閱不包含 API 用量', 402, 'billing', false);
  if (BLOCKED.has(code) || (status === 400 && /safety system|content policy|moderation/i.test(text))) return refusal.blocked(NAME);
  if (/must be verified|verify (your )?organization|organization verification/i.test(text)) return new AiError('OpenAI 要求先完成組織驗證才能使用這個生圖模型：請到 OpenAI 平台的組織設定辦理', 402, 'verify', false);
  if (status === 401 || (status === 403 && code !== 'model_not_found')) return refusal.key(NAME);
  if (status === 404 || code === 'model_not_found') return refusal.model(NAME);
  if (status === 429) return refusal.quota(NAME);
  return status >= 500 ? refusal.upstream(NAME) : refusal.refused(NAME);
}

/** US$ per token on PRICE_DATE. */
const RATE = { text: 5e-6, image: 8e-6, out: 30e-6 };
/** What the picture cost, from the token counts in the answer. */
function costOf(usage: unknown): number | undefined {
  const u = usage as { input_tokens?: unknown; output_tokens?: unknown; input_tokens_details?: { image_tokens?: unknown } } | null | undefined;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
  const input = n(u?.input_tokens), out = n(u?.output_tokens);
  if (input === null || !out) return undefined;
  const image = Math.min(input, n(u?.input_tokens_details?.image_tokens) ?? 0);
  return (input - image) * RATE.text + image * RATE.image + out * RATE.out;
}

export async function openaiPicture(o: PictureRequest): Promise<Made> {
  const { status, body } = await post({
    url: `${originOf('https://api.openai.com', process.env.P3D_OPENAI_TEST_ORIGIN)}/v1/images/${o.image ? 'edits' : 'generations'}`,
    headers: { Authorization: `Bearer ${o.key}` },
    body: {
      model: o.model,
      prompt: o.prompt,
      n: 1,
      size: RATIOS.find((r) => r.id === o.ratio)!.px,
      // Named, not "auto": the price is known before asking.
      quality: 'medium',
      output_format: 'png',
      background: 'opaque',
      // Edits are kept for later changes unless told otherwise.
      ...(o.image ? { images: [{ image_url: `data:${o.image.mime};base64,${o.image.data}` }], store: false } : {}),
    },
    signal: o.signal,
    name: NAME,
  });
  if (status < 200 || status >= 300) throw explain(status, body);
  const b = body as { data?: { b64_json?: unknown }[]; usage?: unknown } | null;
  const made = pictureFrom(Array.isArray(b?.data) ? b.data[0]?.b64_json : null);
  if (!made) throw refusal.empty(NAME);
  return { ...made, usd: costOf(b?.usage) };
}
