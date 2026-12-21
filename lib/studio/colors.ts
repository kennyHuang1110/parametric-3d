/*
 * Colour by height: one filament up to a height, then another. Heights snap
 * to layer boundaries (first layer, then layer height), so the change lines
 * up with a layer and its layer number can be typed into the slicer.
 *
 * Export cuts the model into height bands, each its own part: with an AMS the
 * slicer then changes filament by part, no manual layer pause needed.
 */
import type { Manifold, ManifoldToplevel } from 'manifold-3d';

export interface ColorChange {
  /** Height (mm) where the new colour starts. */
  z: number;
  color: string;
}
export interface ColorPlan {
  mode: 'parts' | 'height';
  /** Colour from the bed up to the first change. */
  base: string;
  changes: ColorChange[];
  layerH: number;
  firstH: number;
}

export const DEFAULT_COLORS: ColorPlan = { mode: 'parts', base: '#2f3b52', changes: [], layerH: 0.2, firstH: 0.2 };

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);

export function cleanColors(x: unknown): ColorPlan | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const q = x as Record<string, unknown>;
  const changes = (Array.isArray(q.changes) ? q.changes : [])
    .filter((c) => c && typeof c === 'object' && fin(c.z) && c.z > 0 && c.z < 1000)
    .slice(0, 16)
    .map((c) => ({ z: c.z as number, color: hex(c.color, '#f2c14e') }));
  return {
    mode: q.mode === 'height' ? 'height' : 'parts',
    base: hex(q.base, DEFAULT_COLORS.base),
    changes,
    layerH: fin(q.layerH) ? Math.min(1, Math.max(0.04, q.layerH)) : 0.2,
    firstH: fin(q.firstH) ? Math.min(1, Math.max(0.04, q.firstH)) : 0.2,
  };
}

/** The layer boundary nearest z (never below the first layer's top). */
export function snapZ(plan: Pick<ColorPlan, 'layerH' | 'firstH'>, z: number): number {
  const k = Math.max(0, Math.round((z - plan.firstH) / plan.layerH));
  return Math.round((plan.firstH + k * plan.layerH) * 1e4) / 1e4;
}

/** 1-based number of the layer that starts at a snapped height. */
export function layerFrom(plan: Pick<ColorPlan, 'layerH' | 'firstH'>, z: number): number {
  return Math.round((snapZ(plan, z) - plan.firstH) / plan.layerH) + 2;
}

export interface Band {
  z0: number;
  z1: number;
  color: string;
}

/** Height bands, bottom up (the last one open-ended). Changes snapped, sorted, duplicates dropped. */
export function colorBands(plan: ColorPlan): Band[] {
  const zs = [...new Map(plan.changes.map((c) => [snapZ(plan, c.z), c.color])).entries()].sort((a, b) => a[0] - b[0]);
  const bands: Band[] = [];
  let z0 = -Infinity, color = plan.base;
  for (const [z, c] of zs) {
    bands.push({ z0, z1: z, color });
    z0 = z;
    color = c;
  }
  bands.push({ z0, z1: Infinity, color });
  return bands;
}

/** The model cut into its bands: one solid per band (empty bands left out). */
export function splitBands(M: ManifoldToplevel, solids: Manifold[], plan: ColorPlan): { band: Band; index: number; solid: Manifold }[] {
  const all = solids.length > 1 ? M.Manifold.union(solids) : solids[0];
  const out: { band: Band; index: number; solid: Manifold }[] = [];
  if (all.isEmpty()) return out;
  // Each band is the model minus what lies below it minus what lies above it (subtracting slabs), not
  // trimmed by planes or intersected with a slab: both of those keep a face lying exactly on the cut
  // (a plate top at the change height) as a zero-thickness sheet glued to the band above. Subtracting
  // treats the coplanar face as belonging to the removed side, so no sheet is left.
  const bb = all.boundingBox();
  const pad = 1;
  const lo = bb.min[2] - pad, hi = bb.max[2] + pad;
  const slab = (z0: number, z1: number) =>
    M.Manifold.cube([bb.max[0] - bb.min[0] + 2 * pad, bb.max[1] - bb.min[1] + 2 * pad, z1 - z0], false).translate([bb.min[0] - pad, bb.min[1] - pad, z0]);
  colorBands(plan).forEach((band, index) => {
    const z0 = Number.isFinite(band.z0) ? Math.max(lo, band.z0) : lo;
    const z1 = Number.isFinite(band.z1) ? Math.min(hi, band.z1) : hi;
    if (!(z1 > z0)) return;
    let m = all;
    if (z0 > lo) m = m.subtract(slab(lo - pad, z0));
    if (z1 < hi) m = m.subtract(slab(z1, hi + pad));
    if (!m.isEmpty()) out.push({ band, index, solid: m });
  });
  return out;
}

/** Heights worth offering as change points: tops of flat steps in the model (not its very bottom or top). */
export function suggestHeights(parts: { positions: Float32Array; indices: Uint32Array }[], plan: ColorPlan): number[] {
  const area = new Map<number, number>();
  let lo = Infinity, hi = -Infinity;
  for (const { positions: P, indices: I } of parts) {
    for (let i = 2; i < P.length; i += 3) (lo = Math.min(lo, P[i])), (hi = Math.max(hi, P[i]));
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      // Upward-facing flat triangles: the top of a step is where a colour change reads well.
      if (Math.abs(P[a + 2] - P[b + 2]) > 1e-3 || Math.abs(P[a + 2] - P[c + 2]) > 1e-3) continue;
      const nz = (P[b] - P[a]) * (P[c + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[c] - P[a]);
      if (nz <= 0) continue;
      const z = snapZ(plan, P[a + 2]);
      area.set(z, (area.get(z) ?? 0) + nz / 2);
    }
  }
  return [...area.entries()]
    .filter(([z, a]) => z > lo + 0.05 && z < hi - 0.05 && a >= 1)
    .sort((p, q) => q[1] - p[1])
    .slice(0, 6)
    .map(([z]) => z)
    .sort((a, b) => a - b);
}
