/**
 * What the AI picture page and its server route agree on
 * (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-01). Pure: no DOM, no server code.
 */

/** The companies that draw. Each has its own key and is agreed to on its own. */
export type ProviderId = 'google' | 'openai';
export const PROVIDERS: Record<ProviderId, { name: string; keyName: string; keyUrl: string; billingUrl: string }> = {
  google: { name: 'Google', keyName: 'Gemini API Key', keyUrl: 'https://aistudio.google.com/api-keys', billingUrl: 'https://aistudio.google.com/rate-limit' },
  openai: { name: 'OpenAI', keyName: 'OpenAI API Key', keyUrl: 'https://platform.openai.com/api-keys', billingUrl: 'https://platform.openai.com/settings/organization/billing' },
};
export const isProvider = (x: unknown): x is ProviderId => x === 'google' || x === 'openai';

export type SizeId = '1K' | '2K';
/** The shapes offered. Google draws a fixed list without 2:1 and 1:2; OpenAI takes a size in pixels. */
export type RatioId = '1:1' | '2:1' | '1:2' | '4:3' | '3:4';

/** `ask` is what Google is sent, and `crop` whether its picture is then cut to `value` (width / height); `px` is what OpenAI is sent. */
export const RATIOS: { id: RatioId; ask: string; value: number; crop: boolean; px: string }[] = [
  { id: '1:1', ask: '1:1', value: 1, crop: false, px: '1024x1024' },
  { id: '2:1', ask: '16:9', value: 2, crop: true, px: '1536x768' },
  { id: '1:2', ask: '9:16', value: 0.5, crop: true, px: '768x1536' },
  { id: '4:3', ask: '4:3', value: 4 / 3, crop: false, px: '1280x960' },
  { id: '3:4', ask: '3:4', value: 3 / 4, crop: false, px: '960x1280' },
];
/** Whether the picture is cut after it comes back. */
export const isCropped = (provider: ProviderId, ratio: RatioId) => provider === 'google' && RATIOS.find((r) => r.id === ratio)!.crop;

export interface AiModel {
  id: string;
  provider: ProviderId;
  label: string;
  /** US$ per picture, from the company's price list on PRICE_DATE; an estimate, not a bill. */
  usd: Partial<Record<SizeId, number>>;
}
export const PRICE_DATE = '2026-12-29';
export const MODELS: AiModel[] = [
  { id: 'gemini-nano-banana-3', provider: 'google', label: 'Nano Banana 3', usd: { '1K': 0.0336, '2K': 0.0504 } },
  { id: 'gemini-nano-banana-2.1', provider: 'google', label: 'Nano Banana 2.1', usd: { '1K': 0.0336, '2K': 0.0504 } },
  { id: 'gemini-3.1-flash-lite-image', provider: 'google', label: 'Nano Banana 2 Lite', usd: { '1K': 0.0336 } },
  { id: 'gemini-3-pro-image', provider: 'google', label: 'Nano Banana Pro', usd: { '1K': 0.134, '2K': 0.134 } },
  // Medium quality, about one megapixel. Corrected after each picture from the token counts OpenAI returns.
  { id: 'gpt-image-2.6-flare', provider: 'openai', label: 'GPT Image 2.6 Flare（較快）', usd: { '1K': 0.0435 } },
  { id: 'gpt-image-2.6-sunburst', provider: 'openai', label: 'GPT Image 2.6 Sunburst（較細緻）', usd: { '1K': 0.0435 } },
];
/** Counted for a model whose price is not known (set by the server's owner), so the cost cap still holds. */
export const UNKNOWN_USD = 0.25;

export const MAX_PROMPT = 4000;
/** Largest reference picture sent, bytes after decoding. */
export const MAX_REF_BYTES = 8 * 1024 * 1024;
/** The reference picture is scaled down to this many pixels on its long side before it leaves the browser. */
export const REF_SIDE = 1536;

/** One picture's estimated cost, or null when this model does not make that size. */
export function priceOf(models: AiModel[], model: string, size: SizeId): number | null {
  return models.find((m) => m.id === model)?.usd[size] ?? null;
}

/** The largest centred box of the wanted shape. */
export function cropBox(w: number, h: number, ratio: number): { x: number; y: number; w: number; h: number } {
  const cw = Math.min(w, Math.round(h * ratio)), ch = Math.min(h, Math.round(w / ratio));
  return { x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2), w: cw, h: ch };
}

export interface ImageRequest {
  model: string;
  prompt: string;
  ratio: RatioId;
  size: SizeId;
  /** Base64 JPEG, PNG or WebP to change; absent for a picture from text alone. */
  image?: string;
  /** The company the user agreed to send the text to, and the one for the picture: both must be the model's own. */
  consent: ProviderId | null;
  consentImage?: ProviderId | null;
}

export interface Usage {
  /** Pictures asked for today (this server's date) and their estimated cost. */
  count: number;
  usd: number;
  limitUsd: number;
  perMinute: number;
}

export interface AiStatus {
  configured: Record<ProviderId, boolean>;
  /** Whether this browser may ask for pictures (the page must be opened on the server's own computer). */
  allowed: boolean;
  models: AiModel[];
  defaultModel: string;
  usage: Usage;
}

export interface ImageAnswer {
  mime: string;
  data: string;
  usd: number;
  usage: Usage;
}

/** The body of a picture request, checked field by field; the picture's bytes are checked by the server. */
export function checkRequest(raw: unknown, models: AiModel[]): { ok: true; req: ImageRequest } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  if (!raw || typeof raw !== 'object') return bad('請求內容不完整');
  const r = raw as Record<string, unknown>;
  const prompt = typeof r.prompt === 'string' ? r.prompt.trim() : '';
  if (!prompt) return bad('請先輸入想要的圖片內容');
  if (prompt.length > MAX_PROMPT) return bad(`提示詞太長（最多 ${MAX_PROMPT} 字）`);
  const model = models.find((m) => m.id === r.model);
  if (!model) return bad('沒有這個模型');
  const ratio = RATIOS.find((x) => x.id === r.ratio);
  if (!ratio) return bad('不支援這個比例');
  if ((r.size !== '1K' && r.size !== '2K') || model.usd[r.size] === undefined) return bad('這個模型不支援這個尺寸');
  const to = PROVIDERS[model.provider].name;
  if (r.consent !== model.provider) return bad(`要先同意把內容傳送到 ${to}`);
  if (r.image !== undefined) {
    if (typeof r.image !== 'string' || !r.image || !/^[A-Za-z0-9+/]+={0,2}$/.test(r.image)) return bad('參考圖片的內容不正確');
    if (r.image.length > Math.ceil(MAX_REF_BYTES / 3) * 4) return bad('參考圖片太大');
    if (r.consentImage !== model.provider) return bad(`要先同意把參考圖片傳送到 ${to}`);
  }
  return { ok: true, req: { model: model.id, prompt, ratio: ratio.id, size: r.size, image: r.image as string | undefined, consent: model.provider, consentImage: r.image === undefined ? null : model.provider } };
}
