import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { checkKeyFormat, isLoopbackHost, type KeyStatus } from '@/lib/ai/key-format';
import { isProvider, PROVIDERS, type ProviderId } from '@/lib/ai/types';
import { StoreError } from './store';

/**
 * The Gemini and OpenAI API keys (docs/AI-IMAGE-TO-PRINT-SPEC.md, SEC-01).
 *
 * It lives on the server only: the GEMINI_API_KEY and OPENAI_API_KEY environment variables, or a
 * file written by the settings dialog. The file's name matches `.env*` in
 * .gitignore, and Next.js does not load it by itself, so it is never bundled.
 * Nothing here returns the key to a browser, writes it to a log, or puts it
 * in a project file; the status says only whether one is set and from where.
 */
// Tests keep their dummy keys in a file of their own.
const KEY_FILE = process.env.P3D_AI_KEY_FILE || path.join(/* turbopackIgnore: true */ process.cwd(), '.env.ai.local');
const NAMES: Record<ProviderId, string> = { google: 'GEMINI_API_KEY', openai: 'OPENAI_API_KEY' };

/** Which company's key a request is about: `?provider=`, Google when not said. */
export function providerOf(req: Request): ProviderId {
  const p = new URL(req.url).searchParams.get('provider') ?? 'google';
  if (!isProvider(p)) throw new StoreError('沒有這個供應商', 400);
  return p;
}

/** The file's text, '' when there is no file yet. Any other trouble is thrown. */
const fileText = () => fs.readFile(KEY_FILE, 'utf8').catch((e: NodeJS.ErrnoException) => {
  if (e.code === 'ENOENT') return '';
  throw e;
});
function keyIn(text: string, provider: ProviderId): string | null {
  const m = new RegExp(`^${NAMES[provider]}=(.+)$`, 'm').exec(text);
  const v = m ? checkKeyFormat(m[1], provider) : null;
  return v && v.ok ? v.key : null;
}
const fileKey = async (provider: ProviderId) => keyIn(await fileText().catch(() => ''), provider);
const envKey = (provider: ProviderId) => {
  const v = checkKeyFormat(process.env[NAMES[provider]], provider);
  return v.ok ? v.key : null;
};

/** For the server code that calls that company. Never send the result to a browser, a log or the other company. */
export async function readAiKey(provider: ProviderId): Promise<string | null> {
  return envKey(provider) ?? fileKey(provider);
}

/** Setting the key from another computer is refused unless the server's owner allows it (P3D_REMOTE_KEY_SETUP=1). */
export function canEditKey(req: Request): boolean {
  return process.env.P3D_REMOTE_KEY_SETUP === '1' || isLoopbackHost(req.headers.get('host'));
}

export async function aiKeyStatus(req: Request, provider: ProviderId): Promise<KeyStatus> {
  if (envKey(provider)) return { configured: true, source: 'env', editable: false };
  const file = await fileKey(provider);
  return { configured: !!file, source: file ? 'file' : null, editable: canEditKey(req) };
}

function assertEditable(req: Request, provider: ProviderId) {
  if (envKey(provider)) throw new StoreError(`${PROVIDERS[provider].keyName} 由伺服器的環境變數 ${NAMES[provider]} 設定，這裡不能更改`, 409);
  if (!canEditKey(req)) throw new StoreError('只能在執行這個工具的電腦上（localhost）設定 API Key', 403);
}

/** Change one key and keep the other. One write at a time, or two at once could lose a key. */
let queue: Promise<unknown> = Promise.resolve();
function write(provider: ProviderId, key: string | null): Promise<void> {
  const run = queue.then(async () => {
    // A file that cannot be read stops the save: writing now would lose the other key.
    const text = await fileText();
    const keys = { google: keyIn(text, 'google'), openai: keyIn(text, 'openai'), [provider]: key } as Record<ProviderId, string | null>;
    const lines = (Object.keys(NAMES) as ProviderId[]).filter((p) => keys[p]).map((p) => `${NAMES[p]}=${keys[p]}`);
    if (!lines.length) return fs.rm(KEY_FILE, { force: true });
    // Owner-only where the system supports it; replaced in one step so a reader never sees half a file.
    const tmp = `${KEY_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, `# Written by the settings dialog. Keep this file out of version control.\n${lines.join('\n')}\n`, { mode: 0o600 });
    await fs.rename(tmp, KEY_FILE);
  });
  queue = run.catch(() => {});
  return run;
}

export async function saveAiKey(req: Request, provider: ProviderId, raw: unknown): Promise<void> {
  assertEditable(req, provider);
  const v = checkKeyFormat(raw, provider);
  if (!v.ok) throw new StoreError(v.error, 400);
  await write(provider, v.key);
}

export async function removeAiKey(req: Request, provider: ProviderId): Promise<void> {
  assertEditable(req, provider);
  await write(provider, null);
}
