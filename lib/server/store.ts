import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { getTemplate } from '@/templates';
import { normalizeValues, type Values } from '@/lib/template';

/**
 * Presets and thumbnails live next to each template's code so they can be
 * committed with it:
 *   templates/<id>/presets/<name>.json
 *   templates/<id>/thumbnail.png
 */
const ROOT = path.join(process.cwd(), 'templates');

export interface Preset {
  name: string;
  note?: string;
  values: Values;
  updatedAt: string;
}

export class StoreError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function templateDir(id: string) {
  // Only ids from the registry: never build a path from raw input.
  const t = getTemplate(id);
  if (!t) throw new StoreError(`找不到模板：${id}`, 404);
  return { template: t, dir: path.join(ROOT, t.id) };
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Preset names become file names, so keep them safe on Windows too. */
export function checkPresetName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) throw new StoreError('請輸入名稱', 400);
  if ([...name].length > 60) throw new StoreError('名稱最多 60 個字', 400);
  // eslint-disable-next-line no-control-regex
  if (/[\\/:*?"<>|%\u0000-\u001f]/.test(name)) throw new StoreError('名稱不能包含 \\ / : * ? " < > | %', 400);
  if (name.startsWith('.') || name.endsWith('.')) throw new StoreError('名稱不能以句點開頭或結尾', 400);
  if (RESERVED.test(name)) throw new StoreError('這是系統保留名稱', 400);
  return name;
}

export async function listPresets(id: string): Promise<Preset[]> {
  const { dir, template } = templateDir(id);
  let files: string[];
  try {
    files = await fs.readdir(path.join(dir, 'presets'));
  } catch {
    return [];
  }
  const out: Preset[] = [];
  for (const f of files.filter((f) => f.endsWith('.json'))) {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(dir, 'presets', f), 'utf8')) as Partial<Preset>;
      out.push({
        name: f.slice(0, -5),
        note: typeof raw.note === 'string' ? raw.note : undefined,
        values: normalizeValues(template.params, raw.values ?? {}),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      });
    } catch {
      /* skip unreadable files rather than failing the whole list */
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

export async function savePreset(
  id: string,
  input: { name: unknown; note?: unknown; values: unknown; overwrite?: unknown },
): Promise<Preset> {
  const { dir, template } = templateDir(id);
  const name = checkPresetName(input.name);
  if (!input.values || typeof input.values !== 'object') throw new StoreError('缺少參數值', 400);

  const preset: Preset = {
    name,
    note: typeof input.note === 'string' && input.note.trim() ? [...input.note.trim()].slice(0, 500).join('') : undefined,
    values: normalizeValues(template.params, input.values as Values),
    updatedAt: new Date().toISOString(),
  };
  const folder = path.join(dir, 'presets');
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, `${name}.json`);
  const json = JSON.stringify({ note: preset.note, values: preset.values, updatedAt: preset.updatedAt }, null, 2) + '\n';
  try {
    // 'wx' fails if the file exists, so an accidental overwrite is impossible.
    await fs.writeFile(file, json, { encoding: 'utf8', flag: input.overwrite === true ? 'w' : 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new StoreError(`已經有叫「${name}」的 preset`, 409);
    throw e;
  }
  return preset;
}

export async function deletePreset(id: string, rawName: unknown) {
  const { dir } = templateDir(id);
  const name = checkPresetName(rawName);
  try {
    await fs.unlink(path.join(dir, 'presets', `${name}.json`));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new StoreError('找不到這個 preset', 404);
    throw e;
  }
}

/* ---------- Thumbnails ---------- */

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_THUMB = 2 * 1024 * 1024;

export async function readThumbnail(id: string): Promise<{ data: Buffer; mtime: Date } | null> {
  const { dir } = templateDir(id);
  const file = path.join(dir, 'thumbnail.png');
  try {
    const [data, stat] = await Promise.all([fs.readFile(file), fs.stat(file)]);
    return { data, mtime: stat.mtime };
  } catch {
    return null;
  }
}

export async function thumbnailVersion(id: string): Promise<number | null> {
  const { dir } = templateDir(id);
  try {
    return Math.floor((await fs.stat(path.join(dir, 'thumbnail.png'))).mtimeMs);
  } catch {
    return null;
  }
}

export async function writeThumbnail(id: string, data: Uint8Array) {
  const { dir } = templateDir(id);
  if (data.length > MAX_THUMB) throw new StoreError('縮圖太大（上限 2 MB）', 413);
  if (!PNG_MAGIC.every((b, i) => data[i] === b)) throw new StoreError('縮圖必須是 PNG', 415);
  await fs.writeFile(path.join(dir, 'thumbnail.png'), data);
}

/**
 * Writes come only from this app's own pages: another site open in the same
 * browser could otherwise POST to localhost (a text/plain form needs no preflight).
 */
export function assertSameOrigin(req: Request, contentType?: string) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') throw new StoreError('不接受其他網站的請求', 403);
  const origin = req.headers.get('origin');
  if (origin) {
    let host: string | null = null;
    try {
      host = new URL(origin).host;
    } catch {
      /* "null" or junk */
    }
    if (host !== req.headers.get('host')) throw new StoreError('不接受其他網站的請求', 403);
  }
  if (contentType && !(req.headers.get('content-type') ?? '').toLowerCase().startsWith(contentType)) {
    throw new StoreError(`內容格式要是 ${contentType}`, 415);
  }
}

/** Refuse a body over the limit before reading it, when its size is declared. */
export function assertBodySize(req: Request, max: number) {
  const n = Number(req.headers.get('content-length'));
  if (Number.isFinite(n) && n > max) throw new StoreError('內容太大', 413);
}
export const MAX_THUMB_BYTES = MAX_THUMB;

export function errorResponse(e: unknown) {
  if (e instanceof StoreError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: '伺服器錯誤' }, { status: 500 });
}
