'use client';

import * as Comlink from 'comlink';
import type { BuildResult, GeometryApi } from './geometry-types';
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
