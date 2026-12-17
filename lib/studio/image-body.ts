/*
 * Image bodies: a picture traced into regions that each get a job. The
 * outline (all ink, holes filled, grown by a margin) is the base plate; every
 * ink area and every enclosed light area (a leaf's veins, the inside of an
 * "O") is a region that can stay flat, be raised (same colour or as its own
 * part in a second colour), be engraved into the plate or be cut through.
 *
 * Regions are picked by a point in the picture (0–1 across, 0–1 down), not by
 * number, so a pick survives a change of threshold or size.
 *
 * Colour mode (`colors` ≥ 2): the picture is split into flat colours instead
 * of one ink; each colour is a layer with its own job, filament colour and
 * height, and the plate is the outline of every layer that is not skipped.
 */
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { inkField, labelField, quantize, sampleLeaf, traceContours, type GrayImage } from '../image';

export type RegionRole = 'flat' | 'raise' | 'part' | 'engrave' | 'cut';
/** A colour layer can also be left out entirely (the background). */
export type LayerRole = RegionRole | 'skip';
export interface RegionPick {
  at: [number, number];
  role: RegionRole;
}

export const ROLE_LABELS: Record<RegionRole, string> = {
  flat: '平的（只當底板）',
  raise: '凸起（同色）',
  part: '凸起・另一色（獨立成件）',
  engrave: '凹刻',
  cut: '挖穿（刪除）',
};
export const LAYER_ROLE_LABELS: Record<LayerRole, string> = { ...ROLE_LABELS, skip: '不要（背景）' };

/** How one colour layer is treated; missing entries get defaults. */
export interface LayerSetting {
  role: LayerRole;
  /** Filament colour of the part (defaults to the picture's colour). */
  color: string;
  /** Raised height (mm) for part / raise; engrave depth uses engraveD. */
  h: number;
}

export interface ImageShape {
  kind: 'image';
  /** PNG data URL ('' = the built-in leaf). */
  src: string;
  threshold: number;
  invert: boolean;
  smooth: number;
  /** Width of the whole picture in mm (height follows). */
  width: number;
  base: 'outline' | 'none';
  margin: number;
  baseH: number;
  reliefH: number;
  engraveD: number;
  /** Hanging-ring hole diameter (0 = none), above the top of the outline. */
  hole: number;
  /** Role of dark areas nobody picked (light enclosed areas default to flat). */
  inkRole: RegionRole;
  reliefColor: string;
  regions: RegionPick[];
  /** 0 = one ink by threshold; 2–8 = split into that many flat colours. */
  colors: number;
  /** Pieces smaller than this (mm²) are dropped in colour mode. */
  minArea: number;
  /** Per colour layer (keyed by the layer's #rrggbb). */
  layers: Record<string, LayerSetting>;
}

type Poly = [number, number][];
export interface ImageRegion {
  kind: 'ink' | 'hole';
  role: RegionRole;
  /** mm, y up, picture centred on the origin; EvenOdd. */
  polys: Poly[];
  area: number;
}
export interface ImageLayer {
  /** #rrggbb from the picture; the key in `layers`. */
  key: string;
  role: LayerRole;
  color: string;
  h: number;
  polys: Poly[];
  area: number;
  /** Share of the picture's opaque pixels. */
  share: number;
  /** Detected as the background (defaults to skip). */
  background: boolean;
  /** Pieces dropped as smaller than minArea. */
  dropped: number;
}
export interface ImageLayout {
  /** Picture size in mm. */
  w: number;
  h: number;
  regions: ImageRegion[];
  /** Outer outlines of all ink (holes filled). */
  outers: Poly[];
  /** Colour mode only. */
  layers?: ImageLayer[];
}

/** Trace once per picture and settings; the result is plain arrays (WASM objects are freed after each build). */
const traced = new Map<string, { w: number; h: number; regions: { kind: 'ink' | 'hole'; polys: Poly[]; area: number }[]; outers: Poly[] }>();
const tracedColor = new Map<string, { w: number; h: number; layers: Omit<ImageLayer, 'role' | 'color' | 'h'>[] }>();

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + s.length;
}

const signedArea = (p: Poly) => {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[i][1] - p[j][1]);
  return a / 2;
};

/** Even-odd point test over a set of loops. */
export function pointInPolys(polys: Poly[], x: number, y: number): boolean {
  let inside = false;
  for (const p of polys)
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i], [xj, yj] = p[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}

/** Which region a picture point (0–1, 0–1 down) falls in: ink first (an island in a hole wins), −1 if none. */
export function regionAt(layout: Pick<ImageLayout, 'w' | 'h' | 'regions'>, at: [number, number]): number {
  const x = (at[0] - 0.5) * layout.w, y = (0.5 - at[1]) * layout.h;
  let hole = -1;
  for (let i = 0; i < layout.regions.length; i++) {
    if (!pointInPolys(layout.regions[i].polys, x, y)) continue;
    if (layout.regions[i].kind === 'ink') return i;
    if (hole < 0) hole = i;
  }
  return hole;
}

export const isColorMode = (s: Pick<ImageShape, 'colors'>) => Number(s.colors) >= 2;

/** The picture's regions (or colour layers) and the job each one has now. */
export function imageLayout(M: ManifoldToplevel, img: GrayImage | undefined, s: ImageShape): ImageLayout {
  const pic = img ?? sampleLeaf();
  if (isColorMode(s)) {
    const key = `${s.src ? hash(s.src) : 'leaf'}|c${s.colors}|${s.smooth}|${s.width}|${s.minArea}`;
    let t = tracedColor.get(key);
    if (!t) {
      t = traceColors(M, pic, s);
      tracedColor.set(key, t);
      while (tracedColor.size > 8) tracedColor.delete(tracedColor.keys().next().value!);
    }
    const layers: ImageLayer[] = t.layers.map((l) => {
      const set = s.layers?.[l.key];
      return { ...l, role: set?.role ?? (l.background ? 'skip' : 'part'), color: set?.color ?? l.key, h: set?.h ?? s.reliefH };
    });
    // The plate outline: everything that is not skipped, holes filled.
    const kept = layers.filter((l) => l.role !== 'skip' && l.polys.length);
    const outers: Poly[] = [];
    if (kept.length) {
      const all = M.CrossSection.union(kept.map((l) => M.CrossSection.ofPolygons(l.polys, 'EvenOdd')));
      for (const p of all.toPolygons().map((q) => q.map(([x, y]) => [x, y] as [number, number]))) if (signedArea(p) > 0) outers.push(p);
    }
    return { w: t.w, h: t.h, regions: [], outers, layers };
  }
  const key = `${s.src ? hash(s.src) : 'leaf'}|${s.threshold}|${s.invert}|${s.smooth}|${s.width}`;
  let t = traced.get(key);
  if (!t) {
    t = trace(M, pic, s);
    traced.set(key, t);
    while (traced.size > 8) traced.delete(traced.keys().next().value!);
  }
  const regions: ImageRegion[] = t.regions.map((r) => ({ ...r, role: r.kind === 'ink' ? s.inkRole : 'flat' }));
  for (const pick of s.regions) {
    const i = regionAt({ w: t.w, h: t.h, regions }, pick.at);
    if (i >= 0) regions[i].role = pick.role;
  }
  return { w: t.w, h: t.h, regions, outers: t.outers };
}

function trace(M: ManifoldToplevel, img: GrayImage, s: ImageShape) {
  const { CrossSection } = M;
  if (!(s.width > 0)) throw new Error('寬度要大於 0');
  const scale = s.width / img.width;
  const loops = traceContours(inkField(img, s.invert), img.width, img.height, s.threshold / 100, 4).map((loop) =>
    loop.map(([x, y]): [number, number] => [(x + 0.5 - img.width / 2) * scale, (img.height / 2 - y - 0.5) * scale]),
  );
  let ink = CrossSection.ofPolygons(loops, 'EvenOdd');
  if (s.smooth > 0) ink = ink.simplify(s.smooth);
  if (ink.isEmpty()) throw new Error('圖片裡找不到輪廓：試著調整門檻或反轉');
  const regions: { kind: 'ink' | 'hole'; polys: Poly[]; area: number }[] = [];
  const outers: Poly[] = [];
  for (const comp of ink.decompose()) {
    const polys = comp.toPolygons().map((p) => p.map(([x, y]) => [x, y] as [number, number]));
    regions.push({ kind: 'ink', polys, area: comp.area() });
    for (const p of polys) {
      if (signedArea(p) > 0) outers.push(p);
      else {
        // An enclosed light area: the hole, minus any ink islands inside it.
        const hole = CrossSection.ofPolygons([[...p].reverse()], 'Positive').subtract(ink);
        if (hole.area() < 4 * scale * scale) continue;
        regions.push({ kind: 'hole', polys: hole.toPolygons().map((q) => q.map(([x, y]) => [x, y] as [number, number])), area: hole.area() });
      }
    }
  }
  return { w: img.width * scale, h: img.height * scale, regions, outers };
}

/** Colour mode: one layer per flat colour, each traced on its own. */
function traceColors(M: ManifoldToplevel, img: GrayImage, s: ImageShape) {
  const { CrossSection } = M;
  if (!(s.width > 0)) throw new Error('寬度要大於 0');
  const scale = s.width / img.width;
  const pal = quantize(img, s.colors);
  if (!pal.colors.length) throw new Error('圖片是全透明的');
  const opaque = pal.counts.reduce((a, b) => a + b, 0);
  const layers: Omit<ImageLayer, 'role' | 'color' | 'h'>[] = [];
  pal.colors.forEach((key, i) => {
    const loops = traceContours(labelField(pal.labels, i), img.width, img.height, 0.5, 4).map((loop) =>
      loop.map(([x, y]): [number, number] => [(x + 0.5 - img.width / 2) * scale, (img.height / 2 - y - 0.5) * scale]),
    );
    let cs = loops.length ? CrossSection.ofPolygons(loops, 'EvenOdd') : CrossSection.compose([]);
    if (s.smooth > 0 && !cs.isEmpty()) cs = cs.simplify(s.smooth);
    // Drop specks: pieces smaller than minArea.
    let dropped = 0;
    if (s.minArea > 0 && !cs.isEmpty()) {
      const pieces = cs.decompose();
      const big = pieces.filter((p) => p.area() >= s.minArea);
      dropped = pieces.length - big.length;
      cs = big.length ? CrossSection.union(big) : CrossSection.compose([]);
    }
    layers.push({
      key,
      polys: cs.isEmpty() ? [] : cs.toPolygons().map((p) => p.map(([x, y]) => [x, y] as [number, number])),
      area: cs.isEmpty() ? 0 : cs.area(),
      share: pal.counts[i] / opaque,
      background: i === pal.background,
      dropped,
    });
  });
  return { w: img.width * scale, h: img.height * scale, layers };
}

export interface ImageSolids {
  /** The plate (and same-colour raises) in the body's colour. */
  main: Manifold | null;
  /** Each raised part in its own colour. */
  reliefs: { name: string; color: string; solid: Manifold }[];
}

/**
 * The body's solids in its own frame (bottom at z = 0, picture centred):
 * `main` in the body's colour, `reliefs` in their own colours. At least one
 * is present.
 */
export function imageSolids(M: ManifoldToplevel, img: GrayImage | undefined, s: ImageShape): ImageSolids {
  const { CrossSection } = M;
  const layout = imageLayout(M, img, s);
  const pos = (v: number, what: string) => {
    if (!(v > 0)) throw new Error(`${what}要大於 0`);
    return v;
  };
  const cs = (polys: Poly[]) => CrossSection.ofPolygons(polys, 'EvenOdd');

  // What gets raised / engraved / cut, and in which colours.
  type Job = { cs: CrossSection; h: number };
  const raises: Job[] = [], engraves: CrossSection[] = [], cuts: CrossSection[] = [];
  const reliefJobs: { name: string; color: string; cs: CrossSection; h: number }[] = [];
  if (layout.layers) {
    for (const l of layout.layers) {
      if (!l.polys.length || l.role === 'skip' || l.role === 'flat') continue;
      const c = cs(l.polys);
      if (l.role === 'raise') raises.push({ cs: c, h: pos(l.h, '凸起高度') });
      else if (l.role === 'part') reliefJobs.push({ name: l.key, color: l.color, cs: c, h: pos(l.h, '凸起高度') });
      else if (l.role === 'engrave') engraves.push(c);
      else cuts.push(c);
    }
  } else {
    const relH = pos(s.reliefH, '浮雕高度');
    const group = (role: RegionRole): CrossSection | null => {
      const rs = layout.regions.filter((r) => r.role === role);
      if (!rs.length) return null;
      const u = CrossSection.union(rs.map((r) => cs(r.polys)));
      return u.isEmpty() ? null : u;
    };
    const raise = group('raise'), part = group('part'), engrave = group('engrave'), cut = group('cut');
    if (raise) raises.push({ cs: raise, h: relH });
    if (part) reliefJobs.push({ name: '另一色', color: s.reliefColor, cs: part, h: relH });
    if (engrave) engraves.push(engrave);
    if (cut) cuts.push(cut);
  }

  if (s.base === 'none') {
    const main = raises.length ? M.Manifold.union(raises.map((r) => r.cs.extrude(r.h))) : null;
    const reliefs = reliefJobs.map((r) => ({ name: r.name, color: r.color, solid: r.cs.extrude(r.h) }));
    if (!main && !reliefs.length) throw new Error('沒有任何凸起的區塊（沒有底板時，平的、凹刻、挖穿的區塊不會出現）');
    return { main, reliefs };
  }

  const T = pos(s.baseH, '底板厚');
  if (!layout.outers.length) throw new Error(layout.layers ? '沒有留下任何顏色層（都設成「不要」了？）' : '圖片裡找不到輪廓');
  let plate = CrossSection.ofPolygons(layout.outers, 'Positive');
  if (s.margin > 0) plate = plate.offset(s.margin, 'Round', 2, 48);
  if (s.hole > 0) {
    // Ring centred just above the highest point of the plate, overlapping it.
    const r = s.hole / 2, R = r + 2;
    let top: [number, number] = [0, -Infinity];
    for (const poly of plate.toPolygons()) for (const pt of poly) if (pt[1] > top[1]) top = [pt[0], pt[1]];
    const c: [number, number] = [top[0], top[1] + r + 0.5];
    plate = plate.add(CrossSection.circle(R, 48).translate(c)).subtract(CrossSection.circle(r, 48).translate(c));
  }
  for (const c of cuts) plate = plate.subtract(c);
  if (plate.isEmpty()) throw new Error('底板被挖穿的區塊整個去掉了');
  let main = plate.extrude(T);
  // Keep at least 0.4 mm of floor under an engraving.
  const depth = Math.min(s.engraveD, T - 0.4);
  if (depth > 0) for (const e of engraves) main = main.subtract(e.extrude(depth + 0.01).translate([0, 0, T - depth]));
  for (const r of raises) main = main.add(r.cs.extrude(r.h).translate([0, 0, T]));
  const reliefs = reliefJobs.map((r) => ({ name: r.name, color: r.color, solid: r.cs.extrude(r.h).translate([0, 0, T]) }));
  return { main, reliefs };
}
