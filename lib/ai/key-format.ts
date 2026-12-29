import type { ProviderId } from './types';

/**
 * Shape check for an API key typed into the settings dialog
 * (docs/AI-IMAGE-TO-PRINT-SPEC.md, SEC-01). Pure: shared by the dialog and
 * the server route. It only says whether the text can be a key; whether
 * the company accepts it is found out when a picture is first asked for.
 */
export const KEY_MIN = 20;
export const KEY_MAX = 400;

/** The key with surrounding spaces and quotes removed, or why it cannot be one. */
export function checkKeyFormat(raw: unknown, provider?: ProviderId): { ok: true; key: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: '請輸入 API Key' };
  const key = raw.trim().replace(/^["']|["']$/g, '');
  if (!key) return { ok: false, error: '請輸入 API Key' };
  if (key.length < KEY_MIN) return { ok: false, error: `API Key 太短（至少 ${KEY_MIN} 個字元）` };
  if (key.length > KEY_MAX) return { ok: false, error: `API Key 太長（最多 ${KEY_MAX} 個字元）` };
  // Newer Google keys start with "AQ.", older ones with "AIza": the dot belongs to the key.
  if (!/^[A-Za-z0-9._-]+$/.test(key)) return { ok: false, error: 'API Key 只會有英文字母、數字、句點、底線和連字號：請確認沒有多貼到空白或其他文字' };
  // A key in the wrong field would be sent to the wrong company.
  if (provider === 'google' && /^sk-/.test(key)) return { ok: false, error: '這看起來是 OpenAI 的 Key：請貼到 OpenAI 的欄位' };
  if (provider === 'openai' && /^(AIza|AQ\.)/.test(key)) return { ok: false, error: '這看起來是 Gemini 的 Key：請貼到 Gemini 的欄位' };
  return { ok: true, key };
}

/** True for the names this computer answers to: the key can only be set from the machine the server runs on. */
export function isLoopbackHost(host: string | null): boolean {
  if (!host) return false;
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  return name === 'localhost' || name === '127.0.0.1' || name === '[::1]';
}

export interface KeyStatus {
  /** A key is available to the server. */
  configured: boolean;
  /** 'env': an environment variable, GEMINI_API_KEY or OPENAI_API_KEY (wins, and cannot be changed here); 'file': typed into the dialog. */
  source: 'env' | 'file' | null;
  /** Whether this browser may set or remove the key. */
  editable: boolean;
}
