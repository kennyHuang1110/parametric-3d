'use client';

import * as Comlink from 'comlink';
import type { CheckOptions } from './analysis';
import type { AnalysisResult, BandInput, BuildResult, GeometryApi, ImageRegionsResult, MeshPart, SceneResult } from './geometry-types';
import type { ImageShape } from './studio/image-body';
import type { ColorPlan } from './studio/colors';
import type { Project } from './studio/types';
import type { Values } from './template';

let api: Comlink.Remote<GeometryApi> | null = null;
let worker: Worker | null = null;
/** Rejects when the current worker dies, so calls in flight don't wait forever. */
let dead: Promise<never> = new Promise(() => {});
let kill: (e: Error) => void = () => {};

function resetWorker(reason: Error) {
  worker?.terminate();
  worker = null;
  api = null;
  kill(reason);
}

function getApi() {
  if (!api) {
    const w = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' });
    worker = w;
    dead = new Promise<never>((_, reject) => (kill = reject));
    dead.catch(() => {});
    const fail = () => worker === w && resetWorker(new Error('計算程序意外停止，已重新啟動，請再試一次'));
    w.addEventListener('error', fail);
    w.addEventListener('messageerror', fail);
    api = Comlink.wrap<GeometryApi>(w);
  }
  return api;
}

/**
 * Run a worker call; if the worker dies (or the WASM runtime aborts, e.g. out
 * of memory, which leaves it unusable) the call fails and the next one starts
 * a fresh worker.
 */
async function call<T>(fn: (a: Comlink.Remote<GeometryApi>) => Promise<T>): Promise<T> {
  const a = getApi();
  try {
    return await Promise.race([fn(a), dead]);
  } catch (e) {
    const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
    if (api === a && /RuntimeError|Aborted|unreachable|out of memory|memory access/i.test(msg)) resetWorker(e instanceof Error ? e : new Error(msg));
    throw e;
  }
}

/**
 * Latest-wins build queue: while a build runs, newer requests replace each
 * other, so dragging a slider never piles up stale work in the worker.
 */
/** `more`: a newer request is already queued, so this result is not for the latest values. */
export function createBuilder(onResult: (r: BuildResult, more: boolean) => void) {
  let running = false;
  let pending: { id: string; values: Values } | null = null;

  async function pump() {
    if (running || !pending) return;
    running = true;
    const job = pending;
    pending = null;
    try {
      const r = await call<BuildResult>((a) => a.build(job.id, job.values));
      // Builds run one at a time, so results always arrive in order; show each
      // one so the preview keeps moving while a slider is dragged.
      onResult(r, pending !== null);
    } catch (e) {
      onResult({ ok: false, error: e instanceof Error ? e.message : String(e) }, pending !== null);
    } finally {
      running = false;
      void pump();
    }
  }

  return (id: string, values: Values) => {
    pending = { id, values };
    void pump();
  };
}

/**
 * Latest-wins queue for free-form design builds (same idea as createBuilder).
 * `more` is true when a newer request is already waiting, so this result is
 * not the latest project: show it, but don't treat the scene as settled.
 */
export function createSceneBuilder(onResult: (r: SceneResult, more: boolean) => void) {
  let running = false;
  let pending: { project: Project; focus: string | null } | null = null;
  async function pump() {
    if (running || !pending) return;
    running = true;
    const job = pending;
    pending = null;
    try {
      const r = await call<SceneResult>((a) => a.buildScene(job.project, job.focus));
      onResult(r, pending !== null);
    } catch (e) {
      onResult({ ok: false, error: e instanceof Error ? e.message : String(e) }, pending !== null);
    } finally {
      running = false;
      void pump();
    }
  }
  return (project: Project, focus: string | null = null) => {
    pending = { project, focus };
    void pump();
  };
}

/** Printability checks for a preview build (null if it is no longer the latest). */
export function analyzeBuild(buildId: number, opts: CheckOptions): Promise<AnalysisResult | null> {
  return call<AnalysisResult | null>((a) => a.analyze(buildId, opts));
}

/** One-off build that leaves the preview's cached mesh alone (batch export). */
export function buildOnce(id: string, values: Values): Promise<BuildResult> {
  return call<BuildResult>((a) => a.build(id, values, { cache: false }));
}

/** An image body's regions for the region picker. */
export function imageRegions(shape: ImageShape): Promise<ImageRegionsResult> {
  return call<ImageRegionsResult>((a) => a.imageRegions(shape));
}

/** Parts cut into colour-by-height bands (copies are sent: the caller keeps its parts). */
export function bandParts(parts: BandInput[], plan: ColorPlan): Promise<MeshPart[]> {
  return call<MeshPart[]>((a) => a.bandParts(parts.map((p) => ({ positions: p.positions.slice(), indices: p.indices.slice(), object: p.object, objectName: p.objectName })), plan));
}

/** Parts joined into one solid, for a single-colour STL (copies are sent: the caller keeps its parts). */
export function mergeParts(parts: BandInput[], name: string): Promise<MeshPart> {
  return call<MeshPart>((a) => a.mergeParts(parts.map((p) => ({ positions: p.positions.slice(), indices: p.indices.slice() })), name));
}

/** One-off scene build that leaves the preview's cached mesh alone (studio batch). */
export function buildSceneOnce(project: Project): Promise<SceneResult> {
  return call<SceneResult>((a) => a.buildScene(project, null, { cache: false }));
}
