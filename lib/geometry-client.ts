'use client';

import * as Comlink from 'comlink';
import type { CheckOptions } from './analysis';
import type { AnalysisResult, BuildResult, GeometryApi, SceneResult } from './geometry-types';
import type { Project } from './studio/types';
import type { Values } from './template';

let api: Comlink.Remote<GeometryApi> | null = null;

function getApi() {
  if (!api) {
    const worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' });
    api = Comlink.wrap<GeometryApi>(worker);
  }
  return api;
}

/**
 * Latest-wins build queue: while a build runs, newer requests replace each
 * other, so dragging a slider never piles up stale work in the worker.
 */
export function createBuilder(onResult: (r: BuildResult) => void) {
  let running = false;
  let pending: { id: string; values: Values } | null = null;

  async function pump() {
    if (running || !pending) return;
    running = true;
    const job = pending;
    pending = null;
    try {
      const r = await getApi().build(job.id, job.values);
      // Builds run one at a time, so results always arrive in order; show each
      // one so the preview keeps moving while a slider is dragged.
      onResult(r);
    } catch (e) {
      onResult({ ok: false, error: e instanceof Error ? e.message : String(e) });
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

/** Latest-wins queue for free-form design builds (same idea as createBuilder). */
export function createSceneBuilder(onResult: (r: SceneResult) => void) {
  let running = false;
  let pending: { project: Project; focus: string | null } | null = null;
  async function pump() {
    if (running || !pending) return;
    running = true;
    const job = pending;
    pending = null;
    try {
      onResult(await getApi().buildScene(job.project, job.focus));
    } catch (e) {
      onResult({ ok: false, error: e instanceof Error ? e.message : String(e) });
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
  return getApi().analyze(buildId, opts);
}

/** One-off build that leaves the preview's cached mesh alone (batch export). */
export function buildOnce(id: string, values: Values): Promise<BuildResult> {
  return getApi().build(id, values, { cache: false });
}
