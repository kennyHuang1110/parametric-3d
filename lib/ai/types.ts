/**
 * What the AI picture page and its server route agree on
 * (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-01). Pure: no DOM, no server code.
 */

export type SizeId = '1K' | '2K';
/** The shapes offered. Google draws a fixed list; 2:1 and 1:2 are not on it. */
export type RatioId = '1:1' | '2:1' | '1:2' | '4:3' | '3:4';

/** `ask` is what is sent to Google; `crop` (width / height) is cut from the middle afterwards when the two differ. */
export const RATIOS: { id: RatioId; ask: string; value: number; crop: boolean }[] = [
  { id: '1:1', ask: '1:1', value: 1, crop: false },
  { id: '2:1', ask: '16:9', value: 2, crop: true },
  { id: '1:2', ask: '9:16', value: 0.5, crop: true },
  { id: '4:3', ask: '4:3', value: 4 / 3, crop: false },
  { id: '3:4', ask: '3:4', value: 3 / 4, crop: false },
];

export interface AiModel {
  id: string;
  label: string;
  /** US$ per picture, from Google's price list on PRICE_DATE; an estimate, not a bill. */
  usd: Partial<Record<SizeId, number>>;
}
export const PRICE_DATE = '2026-12-29';
export const MODELS: AiModel[] = [
  { id: 'gemini-nano-banana-3', label: 'Nano Banana 3', usd: { '1K': 0.0336, '2K': 0.0504 } },
  { id: 'gemini-nano-banana-2.1', label: 'Nano Banana 2.1', usd: { '1K': 0.0336, '2K': 0.0504 } },
  { id: 'gemini-3.1-flash-lite-image', label: 'Nano Banana 2 Lite', usd: { '1K': 0.0336 } },
  { id: 'gemini-3-pro-image', label: 'Nano Banana Pro', usd: { '1K': 0.134, '2K': 0.134 } },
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
  /** The user agreed to send the text (and the picture, when there is one) to Google. */
  consent: boolean;
  consentImage?: boolean;
}

export interface Usage {
  /** Pictures asked for today (this server's date) and their estimated cost. */
  count: number;
  usd: number;
  limitUsd: number;
  perMinute: number;
}

export interface AiStatus {
  configured: boolean;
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
  if (r.consent !== true) return bad('要先同意把內容傳送到 Google');
  if (r.image !== undefined) {
    if (typeof r.image !== 'string' || !r.image || !/^[A-Za-z0-9+/]+={0,2}$/.test(r.image)) return bad('參考圖片的內容不正確');
    if (r.image.length > Math.ceil(MAX_REF_BYTES / 3) * 4) return bad('參考圖片太大');
    if (r.consentImage !== true) return bad('要先同意把參考圖片傳送到 Google');
  }
  return { ok: true, req: { model: model.id, prompt, ratio: ratio.id, size: r.size, image: r.image as string | undefined, consent: true, consentImage: r.consentImage === true } };
}
