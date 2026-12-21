'use client';

import type { Values } from './template';

export interface PresetInfo {
  name: string;
  note?: string;
  values: Values;
  updatedAt: string;
}

const base = (id: string) => `/api/templates/${encodeURIComponent(id)}`;

async function check(res: Response) {
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw Object.assign(new Error(body?.error ?? `請求失敗（${res.status}）`), { status: res.status });
}

export async function fetchPresets(id: string): Promise<PresetInfo[]> {
  const res = await check(await fetch(`${base(id)}/presets`, { cache: 'no-store' }));
  return ((await res.json()) as { presets: PresetInfo[] }).presets;
}

export async function savePreset(id: string, name: string, values: Values, overwrite: boolean) {
  const res = await check(
    await fetch(`${base(id)}/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, values, overwrite }),
    }),
  );
  return ((await res.json()) as { preset: PresetInfo }).preset;
}

export async function deletePreset(id: string, name: string) {
  await check(await fetch(`${base(id)}/presets/${encodeURIComponent(name)}`, { method: 'DELETE' }));
}

export async function uploadThumbnail(id: string, png: Blob) {
  await check(await fetch(`${base(id)}/thumbnail`, { method: 'PUT', body: png, headers: { 'Content-Type': 'image/png' } }));
}

/** Square-crop the centre of the WebGL canvas and scale it to `size` px. */
export async function captureCanvas(canvas: HTMLCanvasElement, size = 512): Promise<Blob> {
  const side = Math.min(canvas.width, canvas.height);
  const sx = (canvas.width - side) / 2;
  const sy = (canvas.height - side) / 2;
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('無法建立縮圖');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, sx, sy, side, side, 0, 0, size, size);
  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error('無法建立縮圖'))), 'image/png'),
  );
}

/** Square-crop the canvas centre into a small JPEG data URL (for thumbnails kept in localStorage). */
export function canvasThumb(canvas: HTMLCanvasElement, size = 240): string | undefined {
  try {
    const side = Math.min(canvas.width, canvas.height);
    if (!side) return undefined;
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const ctx = out.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#1b1d22';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, size, size);
    return out.toDataURL('image/jpeg', 0.8);
  } catch {
    return undefined;
  }
}
