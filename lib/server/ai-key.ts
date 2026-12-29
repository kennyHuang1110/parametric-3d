import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { checkKeyFormat, isLoopbackHost, type KeyStatus } from '@/lib/ai/key-format';
import { StoreError } from './store';

/**
 * The Gemini API key (docs/AI-IMAGE-TO-PRINT-SPEC.md, SEC-01).
 *
 * It lives on the server only: the GEMINI_API_KEY environment variable, or a
 * file written by the settings dialog. The file's name matches `.env*` in
 * .gitignore, and Next.js does not load it by itself, so it is never bundled.
 * Nothing here returns the key to a browser, writes it to a log, or puts it
 * in a project file; the status says only whether one is set and from where.
 */
const KEY_FILE = path.join(process.cwd(), '.env.ai.local');
const NAME = 'GEMINI_API_KEY';

async function fileKey(): Promise<string | null> {
  try {
    const text = await fs.readFile(KEY_FILE, 'utf8');
    const m = new RegExp(`^${NAME}=(.+)$`, 'm').exec(text);
    const v = m ? checkKeyFormat(m[1]) : null;
    return v && v.ok ? v.key : null;
  } catch {
    return null;
  }
}

/** For server code that calls Google. Never send the result to a browser or a log. */
export async function readAiKey(): Promise<string | null> {
  const env = checkKeyFormat(process.env[NAME]);
  if (env.ok) return env.key;
  return fileKey();
}

/** Setting the key from another computer is refused unless the server's owner allows it (P3D_REMOTE_KEY_SETUP=1). */
export function canEditKey(req: Request): boolean {
  return process.env.P3D_REMOTE_KEY_SETUP === '1' || isLoopbackHost(req.headers.get('host'));
}

export async function aiKeyStatus(req: Request): Promise<KeyStatus> {
  if (checkKeyFormat(process.env[NAME]).ok) return { configured: true, source: 'env', editable: false };
  const file = await fileKey();
  return { configured: !!file, source: file ? 'file' : null, editable: canEditKey(req) };
}

function assertEditable(req: Request) {
  if (checkKeyFormat(process.env[NAME]).ok) throw new StoreError('API Key 由伺服器的環境變數 GEMINI_API_KEY 設定，這裡不能更改', 409);
  if (!canEditKey(req)) throw new StoreError('只能在執行這個工具的電腦上（localhost）設定 API Key', 403);
}

export async function saveAiKey(req: Request, raw: unknown): Promise<void> {
  assertEditable(req);
  const v = checkKeyFormat(raw);
  if (!v.ok) throw new StoreError(v.error, 400);
  // Owner-only where the system supports it; replaced in one step so a reader never sees half a file.
  const tmp = `${KEY_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, `# Written by the settings dialog. Keep this file out of version control.\n${NAME}=${v.key}\n`, { mode: 0o600 });
  await fs.rename(tmp, KEY_FILE);
}

export async function removeAiKey(req: Request): Promise<void> {
  assertEditable(req);
  await fs.rm(KEY_FILE, { force: true });
}
