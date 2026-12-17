/*
 * Project files that carry their own assets. Pictures already live in the
 * project (data URLs); imported model files only live in this browser's
 * IndexedDB, so saving packs them in (base64, by hash) and opening a project
 * on another computer stores them back before the first build.
 */
import { getMesh, sha256, putMesh } from '../mesh-store';
import { parseMeshValue } from '../template';
import { parseFontValue } from '../fonts';
import type { Project } from './types';

export interface Assets {
  /** Model files by SHA-256: name and base64 bytes. */
  meshes: Record<string, { name: string; data: string }>;
}

/** Every imported model a project uses (mesh bodies, and mesh params of template bodies). */
export function meshRefs(p: Project): { hash: string; name: string }[] {
  const out = new Map<string, string>();
  const add = (v: unknown) => {
    const r = typeof v === 'string' ? parseMeshValue(v) : null;
    if (r) out.set(r.hash, r.name);
  };
  for (const b of p.bodies) {
    if (b.shape.kind === 'mesh') add(b.shape.ref);
    // Imported font files travel the same way (same store, same hash check).
    if (b.shape.kind === 'text') {
      const f = parseFontValue(b.shape.font);
      if (f) out.set(f.hash, f.name);
    }
    if (b.shape.kind === 'template') Object.values(b.shape.values).forEach(add);
  }
  return [...out].map(([hash, name]) => ({ hash, name }));
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64: string): ArrayBuffer {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

/** The project with its model files packed in; `missing` lists models this browser doesn't have. */
export async function bundleProject(p: Project): Promise<{ file: Project & { assets?: Assets }; missing: string[]; count: number }> {
  const meshes: Assets['meshes'] = {};
  const missing: string[] = [];
  for (const { hash, name } of meshRefs(p)) {
    const buf = await getMesh(hash).catch(() => undefined);
    if (buf) meshes[hash] = { name, data: toBase64(buf) };
    else missing.push(name);
  }
  const count = Object.keys(meshes).length;
  return { file: count ? { ...p, assets: { meshes } } : p, missing, count };
}

/**
 * Store a project file's packed models in this browser (each checked against
 * its hash). Returns how many were stored and the names of any that were bad.
 */
export async function unpackAssets(raw: unknown): Promise<{ stored: number; bad: string[] }> {
  const assets = raw && typeof raw === 'object' ? (raw as { assets?: Assets }).assets : undefined;
  const meshes = assets && typeof assets === 'object' && assets.meshes && typeof assets.meshes === 'object' ? assets.meshes : {};
  let stored = 0;
  const bad: string[] = [];
  for (const [hash, m] of Object.entries(meshes)) {
    const name = m && typeof m.name === 'string' ? m.name : '?';
    try {
      if (!/^[0-9a-f]{64}$/.test(hash) || typeof m.data !== 'string') throw new Error();
      const buf = fromBase64(m.data);
      if ((await sha256(buf)) !== hash) throw new Error();
      await putMesh(name, buf);
      stored++;
    } catch {
      bad.push(name);
    }
  }
  return { stored, bad };
}
