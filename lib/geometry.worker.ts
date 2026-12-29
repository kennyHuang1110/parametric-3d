/// <reference lib="webworker" />
import { toNote, type BodyNote, type Note } from './notes';
import * as Comlink from 'comlink';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import opentype, { type Font } from 'opentype.js';
import { getTemplate } from '@/templates';
import { DEFAULT_FONT, FONTS, parseFontValue } from './fonts';
import { textToCrossSection } from './text';
import { isImageValue, normalizeValues, type TextOptions, type Values } from './template';
import type { GrayImage } from './image';
import { getMesh } from './mesh-store';
import { MeshImportError, parseMeshFile } from './mesh-import';
import { parseMeshValue, type RawMesh } from './template';
import { analyzeParts, type CheckOptions, type MeshLike } from './analysis';
import { featureIssues, markIssues, overlapIssues } from './issues';
import { buildScene as evalScene, type StepNote } from './studio/build';
import { imageLayout, type ImageShape } from './studio/image-body';
import { splitBands, type ColorPlan } from './studio/colors';
import { DEFAULT_OBJECT, partObject } from './studio/objects';
import type { Project } from './studio/types';
import type { AnalysisResult, BandInput, BuildResult, GeometryApi, ImageRegionsResult, MeshPart, SceneMesh, ScenePart, SceneResult } from './geometry-types';

type Deletable = { delete(): void; isDeleted?(): boolean };

/* ---------- Load manifold-3d once ---------- */

// The runtime lives in public/vendor/manifold (copied by scripts/copy-manifold.mjs)
// and is imported at runtime so the bundler never tries to process the WASM loader.
let ready: Promise<{ M: ManifoldToplevel; track: (fn: () => void) => Set<Deletable> }> | null = null;

function loadManifold() {
  ready ??= (async () => {
    const url = new URL('/vendor/manifold/manifold.js', self.location.origin).href;
    const mod = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url);
    const M = (await mod.default()) as ManifoldToplevel;
    M.setup();
    return { M, track: instrument(M) };
  })();
  // A failed download is retried on the next build instead of breaking every build.
  ready.catch(() => (ready = null));
  return ready;
}

/**
 * WASM objects are not garbage collected. Wrap every Manifold / CrossSection
 * method so objects created during a build are recorded, then free them all
 * once the mesh has been copied out. Templates never need to call delete().
 */
function instrument(M: ManifoldToplevel) {
  const classes = [M.Manifold, M.CrossSection] as unknown as (new (...a: never[]) => Deletable)[];
  let current: Set<Deletable> | null = null;

  const record = (r: unknown) => {
    if (!current) return;
    if (Array.isArray(r)) r.forEach(record);
    else if (classes.some((C) => r instanceof C)) current.add(r as Deletable);
  };

  const wrapAll = (target: Record<string, unknown>) => {
    for (const key of Object.getOwnPropertyNames(target)) {
      if (key === 'constructor' || key === 'delete' || key === 'prototype') continue;
      const desc = Object.getOwnPropertyDescriptor(target, key);
      if (!desc || typeof desc.value !== 'function' || !desc.writable) continue;
      const orig = desc.value as (...a: unknown[]) => unknown;
      target[key] = function (this: unknown, ...args: unknown[]) {
        const r = orig.apply(this, args);
        record(r);
        return r;
      };
    }
  };
  // Instance methods live on the embind base prototype, not on the class's
  // own prototype: wrap the whole chain (each level once).
  const seen = new Set<object>();
  for (const C of classes) {
    wrapAll(C as unknown as Record<string, unknown>);
    for (let p: object | null = C.prototype; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
      if (seen.has(p)) continue;
      seen.add(p);
      wrapAll(p as Record<string, unknown>);
    }
  }

  return (fn: () => void) => {
    const created = new Set<Deletable>();
    current = created;
    try {
      fn();
    } finally {
      current = null;
    }
    return created;
  };
}

function freeAll(objs: Set<Deletable>) {
  for (const o of objs) {
    try {
      if (!o.isDeleted?.()) o.delete();
    } catch {
      /* already freed internally */
    }
  }
}

/* ---------- Fonts ---------- */

const fonts = new Map<string, Promise<Font>>();

function loadFont(id: string) {
  let f = fonts.get(id);
  if (!f) {
    const imported = parseFontValue(id);
    if (imported) {
      // An imported font file: kept in this browser's IndexedDB (and packed into project files).
      f = getMesh(imported.hash).then((buf) => {
        if (!buf) throw new Error(`找不到字型「${imported.name}」：它只存在當初匯入的那個瀏覽器，請重新匯入字型檔`);
        try {
          return opentype.parse(buf);
        } catch (e) {
          throw new Error(`字型「${imported.name}」讀不出來：${e instanceof Error ? e.message : String(e)}`);
        }
      });
      f.catch(() => fonts.delete(id));
      fonts.set(id, f);
      return f;
    }
    const def = FONTS.find((x) => x.id === id);
    if (!def) return Promise.reject(new Error(`未知字型：${id}`));
    f = fetch(new URL(def.url, self.location.origin))
      .then((r) => {
        if (!r.ok) throw new Error(`字型下載失敗：${def.url}（${r.status}）`);
        return r.arrayBuffer();
      })
      .then((buf) => opentype.parse(buf));
    // Let a failed download be retried on the next build.
    f.catch(() => fonts.delete(id));
    fonts.set(id, f);
  }
  return f;
}

/* ---------- Images ---------- */

// Keyed by the data URL itself; a few recent images are enough while editing.
const images = new Map<string, Promise<GrayImage>>();

function decodeImage(dataUrl: string) {
  let p = images.get(dataUrl);
  if (!p) {
    p = (async () => {
      const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
      const { width, height } = bmp; // read before close(), which zeroes them
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const { data } = ctx.getImageData(0, 0, width, height);
      const n = width * height;
      const gray = new Float32Array(n);
      const alpha = new Float32Array(n);
      const rgb = new Uint8ClampedArray(n * 3);
      for (let i = 0; i < n; i++) {
        gray[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
        alpha[i] = data[i * 4 + 3] / 255;
        rgb[i * 3] = data[i * 4];
        rgb[i * 3 + 1] = data[i * 4 + 1];
        rgb[i * 3 + 2] = data[i * 4 + 2];
      }
      return { width, height, gray, alpha, rgb };
    })();
    p.catch(() => images.delete(dataUrl));
    images.set(dataUrl, p);
    while (images.size > 4) images.delete(images.keys().next().value!);
  }
  return p;
}

/* ---------- Imported meshes ---------- */

// Parsed files by hash; models can be large, so keep only a couple.
const meshes = new Map<string, Promise<RawMesh>>();

function loadMesh(value: string) {
  const ref = parseMeshValue(value)!;
  let p = meshes.get(ref.hash);
  if (!p) {
    p = (async () => {
      const buf = await getMesh(ref.hash);
      if (!buf) throw new MeshImportError(`找不到匯入的模型「${ref.name}」：它只存在當初上傳的那個瀏覽器，請重新選擇檔案`);
      return parseMeshFile(ref.name, buf, ref.hash);
    })();
    p.catch(() => meshes.delete(ref.hash));
    meshes.set(ref.hash, p);
    while (meshes.size > 2) meshes.delete(meshes.keys().next().value!);
  }
  return p;
}

/* ---------- Build ---------- */

let nextBuildId = 1;
/** Copy of the last preview mesh (the transferred originals are detached). */
let cached: { buildId: number; parts: MeshLike[] } | null = null;

async function build(templateId: string, input: Values, opts?: { cache?: boolean }): Promise<BuildResult> {
  const t0 = performance.now();
  const template = getTemplate(templateId);
  if (!template) return { ok: false, error: `找不到模板：${templateId}` };

  const { M, track } = await loadManifold();

  const v = normalizeValues(template.params, input);
  const loaded = new Map<string, Font>();
  try {
    if (!template.fontsIf || template.fontsIf(v as never)) for (const id of template.fonts ?? []) loaded.set(id, await loadFont(id));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  const text = (str: string, opts: TextOptions) => {
    const id = opts.font ?? DEFAULT_FONT;
    const font = loaded.get(id);
    if (!font) throw new Error(`模板沒有在 fonts 宣告字型 ${id}`);
    return textToCrossSection(M, font, str, opts);
  };

  const decoded: Record<string, GrayImage> = {};
  try {
    for (const [key, def] of Object.entries(template.params)) {
      if (def.type === 'image' && v[key]) decoded[key] = await decodeImage(v[key] as string);
    }
  } catch {
    return { ok: false, error: '圖片無法解碼' };
  }

  const loadedMeshes: Record<string, RawMesh> = {};
  try {
    for (const [key, def] of Object.entries(template.params)) {
      if (def.type === 'mesh' && v[key]) loadedMeshes[key] = await loadMesh(v[key] as string);
    }
  } catch (e) {
    return { ok: false, error: e instanceof MeshImportError ? e.message : `模型讀取失敗：${e instanceof Error ? e.message : String(e)}` };
  }

  const verdict = template.validate?.(v as never) ?? true;
  if (verdict !== true) return { ok: false, error: verdict };

  const parts: MeshPart[] = [];
  let volume = 0;
  let area = 0;
  let triangles = 0;
  let error: string | null = null;
  let issues: Note[] = [];

  const created = track(() => {
    try {
      const out = template.build({ v: v as never, M, text, images: decoded, meshes: loadedMeshes });
      issues = (out.notes ?? []).map(toNote);
      for (const part of out.parts) {
        const status = part.solid.status();
        if (status !== 'NoError') throw new Error(`${part.name} 幾何錯誤：${status}`);
        if (part.solid.isEmpty()) continue;
        const mesh = part.solid.getMesh();
        const n = mesh.vertProperties.length / mesh.numProp;
        const positions = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          positions[i * 3] = mesh.vertProperties[i * mesh.numProp];
          positions[i * 3 + 1] = mesh.vertProperties[i * mesh.numProp + 1];
          positions[i * 3 + 2] = mesh.vertProperties[i * mesh.numProp + 2];
        }
        parts.push({
          name: part.name,
          color: part.color ?? '#9aa4b2',
          object: part.object ?? part.name,
          positions,
          indices: new Uint32Array(mesh.triVerts),
          volume: part.solid.volume(),
          area: part.solid.surfaceArea(),
        });
        volume += parts[parts.length - 1].volume;
        area += parts[parts.length - 1].area;
        triangles += part.solid.numTri();
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  });
  freeAll(created);

  if (error) return { ok: false, error };
  if (parts.length === 0) return { ok: false, error: '模型是空的' };

  // Place on the bed: centre XY at the origin, rest on Z = 0.
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of parts) {
    for (let i = 0; i < positions.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        const c = positions[i + a];
        if (c < min[a]) min[a] = c;
        if (c > max[a]) max[a] = c;
      }
    }
  }
  const shift = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]];
  for (const { positions } of parts) {
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] += shift[0];
      positions[i + 1] += shift[1];
      positions[i + 2] += shift[2];
    }
  }

  const buildId = nextBuildId++;
  if (opts?.cache !== false) {
    cached = { buildId, parts: parts.map((p) => ({ positions: p.positions.slice(), indices: p.indices.slice() })) };
  }

  const result: BuildResult = {
    ok: true,
    buildId,
    parts,
    notes: issues.map((n) => n.text),
    issues,
    stats: {
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      volume,
      area,
      triangles,
      ms: performance.now() - t0,
    },
  };
  return Comlink.transfer(
    result,
    parts.flatMap((p) => [p.positions.buffer, p.indices.buffer]),
  );
}

async function analyze(buildId: number, opts: CheckOptions): Promise<AnalysisResult | null> {
  if (!cached || cached.buildId !== buildId) return null;
  const t0 = performance.now();
  const meshes = cached.parts;
  const parts = analyzeParts(meshes, opts);
  const issues = markIssues(meshes, parts);
  const { M, track } = await loadManifold();
  const created = track(() => {
    try {
      issues.push(...overlapIssues(M, meshes));
      issues.push(...featureIssues(M, meshes, { minWall: opts.minWall, minRing: opts.minRing ?? 1.5 }));
    } catch {
      /* slice checks are extra: the triangle checks stand */
    }
  });
  freeAll(created);
  const result: AnalysisResult = { buildId, parts, issues, ms: performance.now() - t0 };
  return Comlink.transfer(
    result,
    parts.flatMap((p) => [p.overhang.buffer, p.bridge.buffer, p.thin.buffer, p.thinDepth.buffer]),
  );
}

/* ---------- Free-form design ---------- */

function meshArrays(solid: { getMesh(): { vertProperties: Float32Array; numProp: number; triVerts: Uint32Array } }) {
  const mesh = solid.getMesh();
  const n = mesh.vertProperties.length / mesh.numProp;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    positions[i * 3] = mesh.vertProperties[i * mesh.numProp];
    positions[i * 3 + 1] = mesh.vertProperties[i * mesh.numProp + 1];
    positions[i * 3 + 2] = mesh.vertProperties[i * mesh.numProp + 2];
  }
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}

async function buildScene(project: Project, focus?: string | null, opts?: { cache?: boolean }): Promise<SceneResult> {
  const t0 = performance.now();
  const { M, track } = await loadManifold();

  // Everything async first: fonts (text bodies, templates) and mesh files.
  const loaded = new Map<string, Font>();
  const meshesByRef: Record<string, RawMesh> = {};
  const notes: string[] = [];
  try {
    const fontIds = new Set<string>([DEFAULT_FONT]);
    for (const b of project.bodies) {
      if (b.shape.kind === 'template') for (const f of getTemplate(b.shape.templateId)?.fonts ?? []) fontIds.add(f);
      if (b.shape.kind === 'text' && b.shape.font) fontIds.add(b.shape.font);
    }
    for (const id of fontIds) loaded.set(id, await loadFont(id));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  for (const b of project.bodies) {
    if (b.shape.kind !== 'mesh' || !b.shape.ref || !parseMeshValue(b.shape.ref)) continue;
    try {
      meshesByRef[b.shape.ref] = await loadMesh(b.shape.ref);
    } catch (e) {
      notes.push(`「${b.name}」：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  // Pictures: image bodies and templates' image params.
  const pictures: Record<string, GrayImage> = {};
  for (const b of project.bodies) {
    const srcs: string[] = [];
    if (b.shape.kind === 'image' && b.shape.src) srcs.push(b.shape.src);
    if (b.shape.kind === 'template') {
      const t = getTemplate(b.shape.templateId);
      for (const [k, def] of Object.entries(t?.params ?? {})) {
        const v = b.shape.values[k];
        if (def.type === 'image' && typeof v === 'string' && isImageValue(v)) srcs.push(v);
      }
    }
    for (const src of srcs) {
      if (pictures[src]) continue;
      try {
        pictures[src] = await decodeImage(src);
      } catch {
        notes.push(`「${b.name}」：圖片無法解碼`);
      }
    }
  }
  const text = (str: string, opts: TextOptions) => {
    const font = loaded.get(opts.font ?? DEFAULT_FONT);
    if (!font) throw new Error(`字型未載入：${opts.font}`);
    return textToCrossSection(M, font, str, opts);
  };
  const template = (id: string, values: Values) => {
    const t = getTemplate(id);
    if (!t) throw new Error(`找不到模板：${id}`);
    const v = normalizeValues(t.params, values);
    const verdict = t.validate?.(v as never) ?? true;
    if (verdict !== true) throw new Error(verdict);
    const imgs: Record<string, GrayImage> = {};
    for (const [k, def] of Object.entries(t.params)) {
      const src = v[k];
      if (def.type === 'image' && typeof src === 'string' && pictures[src]) imgs[k] = pictures[src];
    }
    const out = t.build({ v: v as never, M, text, images: imgs, meshes: {} });
    return { solid: M.Manifold.union(out.parts.map((p) => p.solid)), notes: out.notes ?? [] };
  };

  const parts: ScenePart[] = [];
  const tools: SceneMesh[] = [];
  const local: SceneMesh[] = [];
  let ref: [number, number][][] = [];
  let steps: StepNote[] = [];
  let issues: BodyNote[] = [];
  let volume = 0, area = 0, triangles = 0;
  let error: string | null = null;
  const created = track(() => {
    try {
      const out = evalScene(project, { M, text, meshes: meshesByRef, template, images: pictures }, focus);
      ref = out.ref;
      steps = out.steps;
      issues = out.issues;
      notes.push(...out.notes);
      for (const p of out.parts) {
        const status = p.solid.status();
        if (status !== 'NoError') throw new Error(`${p.name} 幾何錯誤：${status}`);
        const part: ScenePart = {
          bodyId: p.bodyId,
          name: p.name,
          color: p.color,
          ...(p.object ? { object: p.object.key, objectName: p.object.name } : partObject(project, p.bodyId)),
          ...meshArrays(p.solid),
          volume: p.solid.volume(),
          area: p.solid.surfaceArea(),
        };
        parts.push(part);
        volume += part.volume;
        area += part.area;
        triangles += p.solid.numTri();
      }
      for (const t of out.tools) tools.push({ bodyId: t.bodyId, op: t.op, ...meshArrays(t.solid) });
      for (const l of out.local) local.push({ bodyId: l.bodyId, ...meshArrays(l.solid) });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  });
  freeAll(created);
  if (error) return { ok: false, error };

  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of parts)
    for (let i = 0; i < positions.length; i += 3)
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], positions[i + a]);
        max[a] = Math.max(max[a], positions[i + a]);
      }
  const buildId = nextBuildId++;
  if (opts?.cache !== false) cached = { buildId, parts: parts.map((p) => ({ positions: p.positions.slice(), indices: p.indices.slice() })) };
  const result: SceneResult = {
    ok: true,
    buildId,
    parts,
    tools,
    local,
    notes,
    issues,
    ref,
    steps,
    stats: {
      size: parts.length ? [max[0] - min[0], max[1] - min[1], max[2] - min[2]] : [0, 0, 0],
      volume,
      area,
      triangles,
      ms: performance.now() - t0,
    },
  };
  return Comlink.transfer(result, [...parts, ...tools, ...local].flatMap((p) => [p.positions.buffer, p.indices.buffer]));
}

/** An image body's regions and their roles, for the region picker. */
async function imageRegions(shape: ImageShape): Promise<ImageRegionsResult> {
  const { M, track } = await loadManifold();
  let img: GrayImage | undefined;
  if (shape.src) {
    try {
      img = await decodeImage(shape.src);
    } catch {
      return { ok: false, error: '圖片無法解碼' };
    }
  }
  let result: ImageRegionsResult = { ok: false, error: '' };
  const created = track(() => {
    try {
      result = { ok: true, layout: imageLayout(M, img, shape) };
    } catch (e) {
      result = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  freeAll(created);
  return result;
}

/** Parts cut into colour-by-height bands, one part per band (for 3MF). */
async function bandParts(parts: BandInput[], plan: ColorPlan): Promise<MeshPart[]> {
  const { M, track } = await loadManifold();
  const out: MeshPart[] = [];
  let error: string | null = null;
  const created = track(() => {
    try {
      // Each print object is split on its own, so its bands stay one placeable item.
      const groups = new Map<string, { objectName: string; solids: Manifold[] }>();
      for (const p of parts) {
        const key = p.object ?? DEFAULT_OBJECT;
        if (!groups.has(key)) groups.set(key, { objectName: p.objectName ?? key, solids: [] });
        groups.get(key)!.solids.push(M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: p.positions, triVerts: p.indices })));
      }
      for (const [object, g] of groups) {
        for (const { band, index, solid } of splitBands(M, g.solids, plan)) {
          const lo = Number.isFinite(band.z0) ? band.z0.toFixed(2) : '0';
          const hi = Number.isFinite(band.z1) ? band.z1.toFixed(2) : '頂';
          const seg = `第 ${index + 1} 段（Z ${lo}–${hi}）`;
          out.push({ name: groups.size > 1 ? `${g.objectName}・${seg}` : seg, color: band.color, object, objectName: g.objectName, ...meshArrays(solid), volume: solid.volume(), area: solid.surfaceArea() });
        }
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  });
  freeAll(created);
  if (error) throw new Error(error);
  return Comlink.transfer(out, out.flatMap((p) => [p.positions.buffer, p.indices.buffer]));
}

/** Parts joined into one solid: faces shared by neighbouring parts disappear, so an STL of it is one closed body. */
async function mergeParts(parts: BandInput[], name: string): Promise<MeshPart> {
  const { M, track } = await loadManifold();
  let out: MeshPart | null = null;
  let error: string | null = null;
  const created = track(() => {
    try {
      const solids = parts.map((p) => M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: p.positions, triVerts: p.indices })));
      const all = solids.length > 1 ? M.Manifold.union(solids) : solids[0];
      if (all.status() !== 'NoError') throw new Error(`合併後幾何錯誤：${all.status()}`);
      out = { name, color: '#cccccc', object: name, ...meshArrays(all), volume: all.volume(), area: all.surfaceArea() };
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  });
  freeAll(created);
  if (error || !out) throw new Error(error ?? '合併失敗');
  const done = out as MeshPart;
  return Comlink.transfer(done, [done.positions.buffer, done.indices.buffer]);
}

const api: GeometryApi = { build, analyze, buildScene, imageRegions, bandParts, mergeParts };
Comlink.expose(api);
