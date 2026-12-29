/**
 * Layer plan of an art relief (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-03 / AI-04):
 * plate and relief thickness in whole layers, the height of each grey level,
 * and where the filament changes.
 *
 * Layer n (from 1) ends at firstLayer + (n − 1) × layerHeight. Thicknesses
 * are moved to the nearest layer top and say so; a colour change the user
 * typed is never moved: when it is not on a layer top the plan keeps it and
 * warns, naming the nearest layer.
 */
import type { Note } from '../notes';

export interface LayerSpec {
  /** First layer height, mm. */
  first: number;
  /** Height of every later layer, mm. */
  layer: number;
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const mm = (v: number) => String(Math.round(v * 100) / 100);

/** Top of layer n (n from 1). */
export const layerTop = (s: LayerSpec, n: number) => r4(s.first + (Math.max(1, Math.round(n)) - 1) * s.layer);

/** The number of the layer whose top is nearest z (at least 1). */
export const nearestLayer = (s: LayerSpec, z: number) => Math.max(1, Math.round((z - s.first) / s.layer) + 1);

/** True when z is a layer top. */
export const onLayerTop = (s: LayerSpec, z: number) => Math.abs(layerTop(s, nearestLayer(s, z)) - z) < 1e-3;

/** Layer heights each nozzle can print (Bambu Studio's ranges for its standard profiles). */
export const NOZZLE_LAYERS: Record<string, [number, number]> = { '0.2': [0.06, 0.14], '0.4': [0.08, 0.28], '0.6': [0.18, 0.42] };

/** null when the layer heights suit the nozzle, else what to change. */
export function nozzleProblem(nozzle: number, s: LayerSpec): string | null {
  const range = NOZZLE_LAYERS[String(nozzle)];
  if (!range) return `不支援的噴嘴：${nozzle} mm`;
  const [lo, hi] = range;
  if (s.layer < lo - 1e-6 || s.layer > hi + 1e-6) return `${nozzle} mm 噴嘴的層高要在 ${lo}–${hi} mm 之間（現在是 ${s.layer} mm）`;
  if (s.first < lo - 1e-6 || s.first > Math.max(hi, nozzle * 0.75) + 1e-6) return `${nozzle} mm 噴嘴的首層高度要在 ${lo}–${Math.max(hi, nozzle * 0.75)} mm 之間（現在是 ${s.first} mm）`;
  return null;
}

export interface ReliefPlanInput extends LayerSpec {
  /** Plate thickness asked for, mm. */
  base: number;
  /** Relief depth asked for, mm. */
  relief: number;
  /** Grey levels asked for (2 … 32), the plate surface included. */
  levels: number;
  /** Filaments, bottom up (2 … 4). */
  colors: string[];
  /** Heights (mm from the bed) where the next filament starts; omitted = spread evenly over the relief. */
  changes?: number[];
}

export interface PlanChange {
  /** 1 = the first change. */
  n: number;
  /** mm from the bed. */
  z: number;
  /** The first layer printed in the new colour; null when z is not a layer top. */
  layer: number | null;
  from: string;
  to: string;
}

export interface PlanBand {
  z0: number;
  z1: number;
  color: string;
  /** Which of the chosen filaments (0 = the first). */
  index: number;
}

export interface ReliefPlan extends LayerSpec {
  /** Top of the plate, mm (a layer top). */
  baseTop: number;
  baseLayers: number;
  reliefLayers: number;
  /** Levels actually used. */
  levels: number;
  /** Top of each level, mm; levelZ[0] is the plate. */
  levelZ: number[];
  /** Overall thickness, mm. */
  total: number;
  layers: number;
  changes: PlanChange[];
  bands: PlanBand[];
}

export function planRelief(input: ReliefPlanInput): { plan: ReliefPlan; notes: Note[] } {
  const notes: Note[] = [];
  const s: LayerSpec = { first: input.first, layer: input.layer };
  const baseLayers = nearestLayer(s, input.base);
  const baseTop = layerTop(s, baseLayers);
  const reliefLayers = Math.max(1, Math.round(input.relief / s.layer));
  const total = r4(baseTop + reliefLayers * s.layer);
  if (Math.abs(baseTop - input.base) > 1e-3) {
    notes.push({ code: 'relief.base-aligned', level: 'info', field: 'base', text: `底板 ${mm(input.base)} mm 對齊層高後是 ${mm(baseTop)} mm（${baseLayers} 層）`, data: { asked: input.base, used: baseTop, layers: baseLayers } });
  }
  if (Math.abs(reliefLayers * s.layer - input.relief) > 1e-3) {
    notes.push({ code: 'relief.depth-aligned', level: 'info', field: 'relief', text: `浮雕 ${mm(input.relief)} mm 對齊層高後是 ${mm(reliefLayers * s.layer)} mm（${reliefLayers} 層）`, data: { asked: input.relief, used: r4(reliefLayers * s.layer), layers: reliefLayers } });
  }
  const asked = Math.max(2, Math.min(32, Math.round(input.levels)));
  const levels = Math.min(asked, reliefLayers + 1);
  if (levels < asked) {
    notes.push({ code: 'relief.levels-limited', level: 'info', field: 'levels', text: `浮雕只有 ${reliefLayers} 層，色階 ${asked} 級改用 ${levels} 級；要更多級請加深浮雕或降低層高`, data: { asked, used: levels, layers: reliefLayers } });
  }
  const levelZ = Array.from({ length: levels }, (_, i) => r4(baseTop + Math.round((i * reliefLayers) / (levels - 1)) * s.layer));

  const colors = input.colors.slice(0, 4);
  let zs: number[];
  if (input.changes) {
    zs = input.changes.slice(0, colors.length - 1).map(r4);
  } else {
    // The plate in the first filament, the relief shared evenly by the others.
    zs = colors.slice(1).map((_, i) => r4(baseTop + Math.round((i * reliefLayers) / (colors.length - 1)) * s.layer));
  }
  const changes: PlanChange[] = [];
  const bands: PlanBand[] = [];
  let z0 = 0, index = 0;
  zs.forEach((z, i) => {
    const to = colors[i + 1];
    if (!(z > z0 + 1e-6) || !(z < total - 1e-6)) {
      // No room for this filament: a manual height outside the model or not above the previous one, or fewer layers than colours.
      notes.push({
        code: 'relief.color-unused',
        level: 'warn',
        field: input.changes ? `change${i + 1}` : 'colors',
        text: input.changes ? `第 ${i + 1} 次換色的高度 ${mm(z)} mm 不在前一次換色（${mm(z0)} mm）和頂面（${mm(total)} mm）之間，第 ${i + 2} 個顏色沒有用到` : `浮雕只有 ${reliefLayers} 層，不夠分給 ${colors.length} 個顏色，第 ${i + 2} 個顏色沒有用到`,
        data: { z, color: i + 2 },
      });
      return;
    }
    const aligned = onLayerTop(s, z);
    if (!aligned) {
      const n = nearestLayer(s, z);
      notes.push({
        code: 'relief.change-off-layer',
        level: 'warn',
        field: `change${i + 1}`,
        text: `第 ${i + 1} 次換色的高度 ${mm(z)} mm 不在層的交界上（最近的是 ${mm(layerTop(s, n))} mm，第 ${n} 層頂）：切片時會落在哪一層不一定，建議改成 ${mm(layerTop(s, n))} mm`,
        data: { z, nearest: layerTop(s, n), layer: n },
      });
    }
    bands.push({ z0, z1: z, color: colors[index], index });
    changes.push({ n: changes.length + 1, z, layer: aligned ? nearestLayer(s, z) + 1 : null, from: colors[index], to });
    z0 = z;
    index = i + 1;
  });
  bands.push({ z0, z1: total, color: colors[index], index });
  const plan: ReliefPlan = { ...s, baseTop, baseLayers, reliefLayers, levels, levelZ, total, layers: baseLayers + reliefLayers, changes, bands };
  return { plan, notes };
}

/** The change table as remarks (code relief.change): the editor shows them as a table and offers a download. */
export function changeNotes(plan: ReliefPlan): Note[] {
  return plan.changes.map((c) => ({
    code: 'relief.change',
    level: 'info' as const,
    text: `第 ${c.n} 次換色：Z ${c.z.toFixed(2)} mm${c.layer ? `，第 ${c.layer} 層開始` : ''}，${c.from} → ${c.to}`,
    data: { n: c.n, z: c.z, layer: c.layer ?? 0, from: parseInt(c.from.slice(1), 16), to: parseInt(c.to.slice(1), 16), first: plan.first, layerH: plan.layer },
  }));
}

const hexOf = (n: number) => '#' + Math.max(0, Math.min(0xffffff, Math.round(n))).toString(16).padStart(6, '0');

export interface ChangeRow {
  n: number;
  z: number;
  /** 0 when the height is not a layer top. */
  layer: number;
  from: string;
  to: string;
}

/** The rows back out of the remarks (what the editor and the CSV use). */
export function changeRows(notes: { code: string; data?: Record<string, number> }[]): ChangeRow[] {
  return notes
    .filter((n) => n.code === 'relief.change' && n.data)
    .map((n) => ({ n: n.data!.n, z: n.data!.z, layer: n.data!.layer, from: hexOf(n.data!.from), to: hexOf(n.data!.to) }))
    .sort((a, b) => a.n - b.n);
}

/** The table as CSV, for when the slicer does not keep the colours of the parts. */
export function changeCsv(rows: ChangeRow[], s: LayerSpec): string {
  const lines = ['order,z_mm,from_layer,from_color,to_color,note'];
  for (const r of rows) lines.push([r.n, r.z.toFixed(2), r.layer || '', r.from, r.to, r.layer ? '' : 'not on a layer top'].join(','));
  lines.push(`# first layer ${s.first} mm; layer height ${s.layer} mm; layer n ends at first + (n - 1) * layer`);
  return lines.join('\n') + '\n';
}
