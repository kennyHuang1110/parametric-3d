/**
 * How hard a relief is to print (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-06), level
 * by level: separate islands, outline length, strokes too thin for the line
 * width, gaps too narrow to fill cleanly, outline points.
 *
 * These are measures of the model's outlines, not of the slicer's tool path:
 * they compare two versions of the same picture well, and say nothing exact
 * about print time.
 */
import type { CrossSection, ManifoldToplevel } from 'manifold-3d';
import type { ReliefPlan } from './plan';

export interface LevelStats {
  /** 0 = the plate. */
  level: number;
  /** Layers printed with this outline. */
  layers: number;
  /** Separate pieces. */
  islands: number;
  holes: number;
  /** Outline length of one layer, mm. */
  length: number;
  /** Area in strokes narrower than the smallest feature, mm². */
  thin: number;
  /** Area of gaps narrower than the smallest feature, mm². */
  gaps: number;
  /** Outline points. */
  points: number;
}

export interface Complexity {
  /** Outline length over all layers, mm. */
  length: number;
  /** Islands summed over all layers (each one is a start, a stop and a travel move per layer). */
  islandLayers: number;
  /** Most islands in any one layer. */
  maxIslands: number;
  /** Thin-stroke area in the worst level, mm². */
  thin: number;
  /** Narrow-gap area in the worst level, mm². */
  gaps: number;
  /** Outline points over all levels. */
  points: number;
  /** Area with nothing under it, mm² (0 by construction; reported as a check). */
  overhang: number;
  levels: number;
  layers: number;
  changes: number;
}

type Pt = [number, number];
const loopLength = (p: Pt[]) => p.reduce((s, q, i) => s + Math.hypot(q[0] - p[(i + 1) % p.length][0], q[1] - p[(i + 1) % p.length][1]), 0);
const loopArea = (p: Pt[]) => p.reduce((s, q, i) => s + (q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1]), 0) / 2;

/** Outlines of each level measured against the smallest printable feature (mm). */
export function measureLevels(M: ManifoldToplevel, regions: CrossSection[], plan: ReliefPlan, feature: number): { levels: LevelStats[]; overhang: number } {
  // A stroke exactly as wide as the feature passes.
  const r = Math.max(0.02, feature / 2 - 0.01);
  const plate = regions[0];
  let overhang = 0;
  const levels = regions.map((region, k) => {
    const layers = k === 0 ? plan.baseLayers : Math.round((plan.levelZ[k] - plan.levelZ[k - 1]) / plan.layer);
    if (region.isEmpty()) return { level: k, layers, islands: 0, holes: 0, length: 0, thin: 0, gaps: 0, points: 0 };
    const loops = region.toPolygons() as Pt[][];
    const outer = loops.filter((l) => loopArea(l) > 0).length;
    // Strokes that do not survive shrinking by r and growing back; gaps that close when grown by r and shrunk back.
    const thin = k === 0 ? 0 : region.subtract(region.offset(-r, 'Miter', 2).offset(r, 'Miter', 2)).area();
    const gaps = k === 0 ? 0 : region.offset(r, 'Miter', 2).offset(-r, 'Miter', 2).intersect(plate).subtract(region).area();
    if (k > 0) overhang += region.subtract(regions[k - 1]).area();
    return { level: k, layers, islands: outer, holes: loops.length - outer, length: loops.reduce((s, l) => s + loopLength(l), 0), thin, gaps, points: loops.reduce((s, l) => s + l.length, 0) };
  });
  return { levels, overhang };
}

export function summarize(levels: LevelStats[], overhang: number, plan: ReliefPlan): Complexity {
  const used = levels.filter((l) => l.layers > 0);
  return {
    length: used.reduce((s, l) => s + l.length * l.layers, 0),
    islandLayers: used.reduce((s, l) => s + l.islands * l.layers, 0),
    maxIslands: used.reduce((m, l) => Math.max(m, l.islands), 0),
    thin: used.reduce((m, l) => Math.max(m, l.thin), 0),
    gaps: used.reduce((m, l) => Math.max(m, l.gaps), 0),
    points: used.reduce((s, l) => s + l.points, 0),
    overhang,
    levels: plan.levels,
    layers: plan.layers,
    changes: plan.changes.length,
  };
}

/** Table rows for a remark: [level, layers, islands, holes, length, thin, gaps, points]. */
export const levelRows = (levels: LevelStats[]): number[][] => levels.map((l) => [l.level, l.layers, l.islands, l.holes, Math.round(l.length * 10) / 10, Math.round(l.thin * 100) / 100, Math.round(l.gaps * 100) / 100, l.points]);

/* ---------- Optimising ---------- */

export type OptimizeMode = 'fine' | 'balanced' | 'fast';
export const MODES: { id: OptimizeMode; label: string; note: string }[] = [
  { id: 'fine', label: '精緻優先', note: '照你的設定，不動任何細節' },
  { id: 'balanced', label: '平衡', note: '抹掉印不出來的細線和碎塊，其餘保留' },
  { id: 'fast', label: '快速列印', note: '輪廓更簡單、級數更少，細節會少一些' },
];

/** The values an optimising mode reads and may change. */
export interface TunableValues {
  nozzle: string;
  smooth: number;
  speck: number;
  clean: number;
  levels: number;
  detail: number;
}

const up = (v: number, step: number) => Math.round(Math.round(v / step) * step * 100) / 100;

/**
 * The parameter changes a mode proposes. Only ever makes the picture simpler
 * than it is now (a value already past the mode's target is left alone), and
 * 'fine' proposes nothing. Nothing is applied here: the editor shows the
 * result beside the current model and the user decides.
 */
export function suggest(v: TunableValues, mode: OptimizeMode): Partial<TunableValues> {
  if (mode === 'fine') return {};
  const nozzle = Number(v.nozzle) || 0.4;
  const feature = nozzle * 1.2;
  const want: TunableValues =
    mode === 'balanced'
      ? { nozzle: v.nozzle, smooth: up(nozzle * 0.75, 0.05), speck: up(feature * feature * 2, 0.1), clean: up(feature, 0.02), levels: v.levels, detail: v.detail }
      : { nozzle: v.nozzle, smooth: up(nozzle * 1.5, 0.05), speck: up(feature * feature * 6, 0.1), clean: up(nozzle * 2, 0.02), levels: Math.min(v.levels, 5), detail: Math.max(v.detail, up(nozzle, 0.05)) };
  const out: Partial<TunableValues> = {};
  if (want.smooth > v.smooth + 1e-9) out.smooth = want.smooth;
  if (want.speck > v.speck + 1e-9) out.speck = want.speck;
  if (want.clean > v.clean + 1e-9) out.clean = want.clean;
  if (want.levels < v.levels) out.levels = want.levels;
  if (want.detail > v.detail + 1e-9) out.detail = want.detail;
  return out;
}

export interface CompareRow {
  key: keyof Complexity;
  label: string;
  unit: string;
  before: number;
  after: number;
  /** Percent change (negative = less), null when there was nothing before. */
  change: number | null;
}

const ROWS: { key: keyof Complexity; label: string; unit: string; scale?: number }[] = [
  { key: 'length', label: '輪廓總長', unit: 'm', scale: 1 / 1000 },
  { key: 'islandLayers', label: '孤島 × 層數', unit: '次' },
  { key: 'maxIslands', label: '單層最多孤島', unit: '個' },
  { key: 'thin', label: '過細線條', unit: 'mm²' },
  { key: 'gaps', label: '狹窄縫隙', unit: 'mm²' },
  { key: 'points', label: '輪廓點數', unit: '點' },
  { key: 'levels', label: '高度級數', unit: '級' },
  { key: 'changes', label: '換色次數', unit: '次' },
];

/** The two versions side by side, one row per measure. */
export function compare(before: Complexity, after: Complexity): CompareRow[] {
  return ROWS.map(({ key, label, unit, scale = 1 }) => {
    const b = before[key] * scale, a = after[key] * scale;
    return { key, label, unit, before: b, after: a, change: Math.abs(b) > 1e-9 ? ((a - b) / b) * 100 : null };
  });
}

/** One version's measures as display rows. */
export function describe(c: Complexity): { key: keyof Complexity; label: string; unit: string; value: number }[] {
  return ROWS.map(({ key, label, unit, scale = 1 }) => ({ key, label, unit, value: c[key] * scale }));
}
