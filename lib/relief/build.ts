/**
 * Art relief geometry (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-03 / AI-04).
 *
 * The height field is cut into levels; each level is a flat step whose top is
 * a layer top, so what is modelled is what gets printed. A level's outline is
 * always inside the one below it, so every step rests on plastic. The steps
 * are then grouped into colour bands by height: each band is one part, the
 * parts share faces but no volume, and each layer has one filament.
 */
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { traceContours } from '../image';
import type { ReliefField } from './field';
import type { ReliefPlan } from './plan';
import type { ReliefExtras } from './shape';
import { measureLevels, summarize, type Complexity, type LevelStats } from './complexity';

export interface ReliefSize {
  /** Model width and height, mm. */
  w: number;
  h: number;
}

export interface ReliefBuild {
  parts: { color: string; index: number; z0: number; z1: number; solid: Manifold }[];
  /** Outline loops left out because they enclose less than `speck` mm² (islands and pinholes). */
  dropped: number;
  /** Loops kept although they enclose less than the smallest printable feature. */
  tiny: number;
  /** Levels that ended up with no area at all. */
  emptyLevels: number;
  /** Outline measures, level by level and summed (AI-06). */
  stats: { levels: LevelStats[]; total: Complexity };
}

/** The region of each level, bottom up: regions[0] is the plate, regions[k] is where the relief reaches level k or higher. */
export function levelRegions(M: ManifoldToplevel, f: ReliefField, size: ReliefSize, levels: number, speck: number, tinyArea = 0, clean = 0, extras: ReliefExtras | null = null): { regions: CrossSection[]; dropped: number; tiny: number } {
  const dx = size.w / f.nx, dy = size.h / f.ny;
  const minPx = Math.max(0, speck) / (dx * dy), tinyPx = Math.max(0, tinyArea) / (dx * dy);
  let dropped = 0, tiny = 0;
  // The grid is traced with one extra ring of cells repeating its edge, so a region that reaches the
  // picture's edge runs past the plate (and is clipped to it) instead of stopping half a cell short.
  const W = f.nx + 2, H = f.ny + 2;
  const padded = (field: Float32Array) => {
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const sy = Math.min(f.ny - 1, Math.max(0, y - 1));
      for (let x = 0; x < W; x++) out[y * W + x] = field[sy * f.nx + Math.min(f.nx - 1, Math.max(0, x - 1))];
    }
    return out;
  };
  const section = (field: Float32Array, level: number): CrossSection => {
    const loops = traceContours(field, W, H, level, 0);
    const kept: [number, number][][] = [];
    for (const loop of loops) {
      let a = 0;
      for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) a += (loop[j][0] - loop[i][0]) * (loop[j][1] + loop[i][1]);
      const area = Math.abs(a / 2);
      // Under a quarter of a cell is tracing noise, not a feature: never counted.
      if (area < 0.25) continue;
      if (area < minPx) {
        dropped++;
        continue;
      }
      if (area < tinyPx) tiny++;
      // Pixel centres sit at integers (minus the extra ring); rows grow downward, the model's y grows upward.
      kept.push(loop.map(([x, y]) => [(x - 0.5) * dx - size.w / 2, size.h / 2 - (y - 0.5) * dy] as [number, number]));
    }
    return kept.length ? new M.CrossSection(kept, 'EvenOdd') : M.CrossSection.compose([]);
  };
  const rect = M.CrossSection.square([size.w, size.h], true);
  const cut = f.solid.some((v) => v < 0.5);
  // The picture shows inside the window; a shaped plate adds its frame, text strip and tab, and loses its hole.
  const window = extras?.window ?? rect;
  let plate = cut ? section(padded(f.solid), 0.5).intersect(window) : window;
  if (extras) plate = plate.add(extras.fixed).subtract(extras.holes);
  tiny = 0;
  const masked = padded(cut ? f.height.map((v, i) => (f.solid[i] < 0.5 ? 0 : v)) : f.height);
  const regions: CrossSection[] = [plate];
  for (let k = 1; k < levels; k++) {
    // Thresholds are exact fractions; the tiny offset keeps a flat picture's values (exactly k / levels) on the high side.
    let r = section(masked, k / levels - 1e-6);
    if (clean > 0.01 && !r.isEmpty()) {
      // Strokes narrower than `clean` go, gaps narrower than `clean` close (the outline is opened, then closed).
      const h = clean / 2;
      r = r.offset(-h, 'Round', 2, 12).offset(2 * h, 'Round', 2, 12).offset(-h, 'Round', 2, 12);
    }
    r = r.intersect(regions[k - 1]);
    // Keeping inside the level below can leave slivers along its edge: opened once more (which only removes).
    if (clean > 0.01 && !r.isEmpty()) r = r.offset(-clean / 2, 'Round', 2, 12).offset(clean / 2, 'Round', 2, 12).intersect(regions[k - 1]);
    // Frame and text stand at every level (after the clean-up, which would thin the letters).
    if (extras) r = r.intersect(window).add(extras.raised).subtract(extras.holes).intersect(regions[k - 1]);
    regions.push(r.simplify(Math.min(dx, dy) * 0.02));
  }
  return { regions, dropped, tiny };
}

/** The stepped relief cut into its colour bands. */
export function buildRelief(M: ManifoldToplevel, f: ReliefField, size: ReliefSize, plan: ReliefPlan, speck: number, tinyArea = 0, clean = 0, feature = 0.48, extras: ReliefExtras | null = null): ReliefBuild {
  const { regions, dropped, tiny } = levelRegions(M, f, size, plan.levels, speck, tinyArea, clean, extras);
  const measured = measureLevels(M, regions, plan, feature);
  // Slabs, bottom up: the plate, then one per level.
  const slabs = regions.map((region, k) => ({ region, z0: k === 0 ? 0 : plan.levelZ[k - 1], z1: plan.levelZ[k] }));
  // The plate slab runs 0 … baseTop; level k runs levelZ[k − 1] … levelZ[k].
  slabs[0].z1 = plan.levelZ[0];
  let emptyLevels = 0;
  for (const s of slabs) if (s.region.isEmpty()) emptyLevels++;
  const parts: ReliefBuild['parts'] = [];
  for (const band of plan.bands) {
    const pieces: Manifold[] = [];
    for (const s of slabs) {
      const z0 = Math.max(s.z0, band.z0), z1 = Math.min(s.z1, band.z1);
      if (!(z1 > z0 + 1e-6) || s.region.isEmpty()) continue;
      pieces.push(s.region.extrude(z1 - z0).translate([0, 0, z0]));
    }
    if (!pieces.length) continue;
    const solid = pieces.length > 1 ? M.Manifold.union(pieces) : pieces[0];
    if (!solid.isEmpty()) parts.push({ color: band.color, index: band.index, z0: band.z0, z1: band.z1, solid });
  }
  return { parts, dropped, tiny, emptyLevels, stats: { levels: measured.levels, total: summarize(measured.levels, measured.overhang, plan) } };
}
