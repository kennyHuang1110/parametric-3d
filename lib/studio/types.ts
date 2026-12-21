/*
 * Free-form design ("自由設計"): a project is an ordered list of bodies, like
 * a CAD timeline. Each body is a shape placed by position / rotation / scale
 * and combined with what came before it: add, cut or intersect.
 *
 * Every shape's local origin is the centre of its footprint at its bottom
 * (z = 0), so a new body sits on the bed and rotates about its base.
 */
import type { VarDef } from '../expr';
import { DEFAULT_FONT, isFontId } from '../fonts';
import { cleanParams, type ExposedParam } from './params';
import { DEFAULT_FASTENER, type FastenerShape } from '../hardware';
import { DEFAULT_SPLIT, type SplitShape } from './split';
import { normalizeValues, type Values } from '../template';
import { SHAPE_SCHEMAS } from './schemas';
import { cleanDims, rectLoop, type Dim, type Loop } from './sketch';
import { ROLE_LABELS, type ImageShape, type RegionPick, LAYER_ROLE_LABELS, type LayerRole, type LayerSetting } from './image-body';
import { cleanColors, type ColorPlan } from './colors';
import type { SweepProfile } from './sweep';

export type Vec3 = [number, number, number];
export type Op = 'add' | 'cut' | 'intersect';

export type Shape =
  | FastenerShape
  | SplitShape
  | { kind: 'box'; w: number; d: number; h: number; r: number }
  | { kind: 'cylinder'; d: number; h: number; sides: number }
  | { kind: 'cone'; d1: number; d2: number; h: number }
  | { kind: 'sphere'; d: number }
  | { kind: 'torus'; D: number; d: number }
  | {
      kind: 'text';
      text: string;
      size: number;
      depth: number;
      /** Built-in font id or an imported font value (font:<hash>/<name>). */
      font: string;
      /** Extra space between characters (mm). */
      spacing: number;
      /** Thicken strokes by this much (mm; negative thins). */
      bold: number;
      /** Bend along a circle of this radius (0 = straight), reading along its top or bottom, turned by arcTurn degrees. */
      arcR: number;
      arcSide: 'top' | 'bottom';
      arcTurn: number;
      /** Shrink to fit this width (0 = off): spacing first, then size down to minSize. */
      fitW: number;
      minSize: number;
    }
  | {
      kind: 'sketch';
      loops: Loop[];
      /** Dimensions and constraints (editor only; the geometry is the points). */
      dims: Dim[];
      /** sweep: the first outline is a path, a section runs along it. */
      mode: 'extrude' | 'revolve' | 'sweep';
      h: number;
      /** Extrude along +Z, −Z (into the face it was drawn on) or both ways. */
      dir: 'up' | 'down' | 'both';
      /** Top size in % of the bottom (about the sketch origin). */
      taper: number;
      twist: number;
      /** Revolve angle around the sketch's Y axis. */
      angle: number;
      /** Sweep: the section that runs along the path, its width (or diameter), height and wall. */
      profile: SweepProfile;
      pw: number;
      ph: number;
      pwall: number;
      /** Sweep: leave out the edge from the last point back to the first (a rail, not a ring). */
      open: boolean;
      /** Outline moved outward (+) or inward (−) by this many mm before extruding: a clearance around a traced shape. */
      grow: number;
    }
  | { kind: 'mesh'; ref: string; repair: 'auto' | 'rebuild'; detail: number }
  | { kind: 'template'; templateId: string; values: Values }
  | ImageShape;

export type ShapeKind = Shape['kind'];

export type Pattern =
  | { kind: 'none' }
  | { kind: 'linear'; n: number; step: Vec3 }
  | { kind: 'circular'; n: number; angle: number; center: [number, number] }
  | { kind: 'grid'; nx: number; ny: number; dx: number; dy: number };

/** Hollow to a wall (0 = solid) and round / chamfer the top and bottom edges. */
export interface Finish {
  shell: number;
  open: 'none' | 'top' | 'bottom';
  edge: 'none' | 'round' | 'chamfer';
  edgeSize: number;
  edgeWhere: 'top' | 'bottom' | 'both';
}

export const NO_FINISH: Finish = { shell: 0, open: 'none', edge: 'none', edgeSize: 1, edgeWhere: 'top' };

export interface Body {
  id: string;
  name: string;
  op: Op;
  color: string;
  hidden: boolean;
  shape: Shape;
  pos: Vec3;
  /** Degrees, applied X then Y then Z (as Manifold.rotate). */
  rot: Vec3;
  scale: Vec3;
  /** Extra copies of the body, merged into it. */
  pattern: Pattern;
  /** Also add a mirror image across this plane through the origin. */
  mirror: 'none' | 'x' | 'y' | 'z';
  /** Missing in projects saved before it existed. */
  finish?: Finish;
  /** Fields bound to formulas of the project's variables: "section:key" → formula. */
  exprs?: Record<string, string>;
  /** The print object (Project.objects) this body's parts belong to; missing = the default object. */
  object?: string;
  /** For cut / intersect: which earlier parts it acts on. Missing = every part before it. */
  targets?: Targets;
  /** Editing group: dragging one member in the preview moves them all. */
  group?: string;
}

/** What a cut or intersect acts on: chosen bodies, or every body of a print object. */
export type Targets = { kind: 'bodies'; ids: string[] } | { kind: 'object'; id: string };

/** One placeable item in the 3MF: the parts of the bodies that name it. */
export interface PrintObject {
  id: string;
  name: string;
}

export interface Project {
  version: 1;
  bodies: Body[];
  /** Named values (each may be a formula of the others) that fields can use. */
  vars?: VarDef[];
  /** Colour by part (default) or by height. */
  colors?: ColorPlan;
  /** Named print objects; bodies refer to them by id. */
  objects?: PrintObject[];
  /** Exposed fields: the few things this design is meant to be changed by (panel + batch columns). */
  params?: ExposedParam[];
}

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  box: '方塊',
  cylinder: '圓柱',
  cone: '圓錐',
  sphere: '球',
  torus: '圓環',
  text: '文字',
  sketch: '草圖',
  mesh: '匯入模型',
  template: '模板',
  image: '圖片',
  fastener: '螺絲孔／磁鐵',
  split: '分割',
};

/** Sweep fields of a sketch at their defaults (spread into sketch shapes written by code). */
export const SWEEP_DEFAULTS = { profile: 'rect' as SweepProfile, pw: 6, ph: 4, pwall: 1.2, open: false };

export const OP_LABELS: Record<Op, string> = { add: '加', cut: '挖', intersect: '交集' };

const PALETTE = ['#e8e2d6', '#4f8fd8', '#e67e22', '#27ae60', '#c0392b', '#8e6cc9', '#f1c40f'];

export function defaultShape(kind: ShapeKind): Shape {
  switch (kind) {
    case 'box':
      return { kind, w: 30, d: 20, h: 10, r: 0 };
    case 'cylinder':
      return { kind, d: 20, h: 20, sides: 64 };
    case 'cone':
      return { kind, d1: 20, d2: 0, h: 20 };
    case 'sphere':
      return { kind, d: 20 };
    case 'torus':
      return { kind, D: 30, d: 6 };
    case 'text':
      return { kind, text: '你好', size: 10, depth: 2, font: DEFAULT_FONT, spacing: 0, bold: 0, arcR: 0, arcSide: 'top', arcTurn: 0, fitW: 0, minSize: 4 };
    case 'sketch':
      return { kind, loops: [rectLoop(30, 20)], dims: [], mode: 'extrude', h: 10, dir: 'up', taper: 100, twist: 0, angle: 360, grow: 0, ...SWEEP_DEFAULTS };
    case 'fastener':
      return { ...DEFAULT_FASTENER };
    case 'split':
      return { ...DEFAULT_SPLIT };
    case 'mesh':
      return { kind, ref: '', repair: 'auto', detail: 160 };
    case 'template':
      return { kind, templateId: 'storage-box', values: {} };
    case 'image':
      return {
        kind, src: '', threshold: 50, invert: false, smooth: 0.1, width: 50,
        base: 'outline', margin: 2.5, baseH: 2.4, reliefH: 1.2, engraveD: 0.6, hole: 4,
        inkRole: 'part', reliefColor: '#f2c14e', regions: [], colors: 0, minArea: 1, layers: {},
      };
  }
}

export function newId() {
  return Math.random().toString(36).slice(2, 10);
}

export function makeBody(kind: ShapeKind, existing: Body[], patch: Partial<Body> = {}): Body {
  const n = existing.filter((b) => b.shape.kind === kind).length + 1;
  return {
    id: newId(),
    name: `${SHAPE_LABELS[kind]} ${n}`,
    // Pockets and splits are cuts by nature.
    op: kind === 'fastener' || kind === 'split' ? 'cut' : 'add',
    color: PALETTE[existing.length % PALETTE.length],
    hidden: false,
    shape: defaultShape(kind),
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    scale: [1, 1, 1],
    pattern: { kind: 'none' },
    mirror: 'none',
    finish: { ...NO_FINISH },
    ...patch,
  };
}

export function emptyProject(): Project {
  return { version: 1, bodies: [] };
}

/** Accept a parsed project file, filling gaps; null if it isn't one. */
export function normalizeProject(x: unknown): Project | null {
  if (!x || typeof x !== 'object' || !Array.isArray((x as Project).bodies)) return null;
  const bodies: Body[] = [];
  for (const b of (x as Project).bodies) {
    if (!b || typeof b !== 'object' || !b.shape || typeof b.shape !== 'object' || !own(SHAPE_LABELS, b.shape.kind)) continue;
    const base = makeBody(b.shape.kind, bodies);
    bodies.push({
      ...base,
      ...b,
      id: typeof b.id === 'string' ? b.id : base.id,
      name: typeof b.name === 'string' ? b.name : base.name,
      color: typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : base.color,
      hidden: b.hidden === true,
      op: own(OP_LABELS, b.op) ? b.op : 'add',
      shape: cleanShape(b.shape),
      pos: vec(b.pos, [0, 0, 0]),
      rot: vec(b.rot, [0, 0, 0]),
      scale: vec(b.scale, [1, 1, 1]),
      pattern: cleanPattern(b.pattern),
      mirror: ['none', 'x', 'y', 'z'].includes(b.mirror) ? b.mirror : 'none',
      finish: cleanFinish(b.finish),
      exprs: cleanExprs(b.exprs),
      object: typeof b.object === 'string' ? b.object.slice(0, 40) : undefined,
      targets: cleanTargets(b.targets),
      group: typeof b.group === 'string' && b.group ? b.group.slice(0, 40) : undefined,
    });
  }
  const rawVars = (x as Project).vars;
  const vars = Array.isArray(rawVars)
    ? rawVars
        .filter((v) => v && typeof v === 'object' && typeof v.name === 'string' && typeof v.expr === 'string')
        .slice(0, 200)
        .map((v) => ({ name: v.name.slice(0, 40), expr: v.expr.slice(0, 200) }))
    : [];
  const colors = cleanColors((x as Project).colors);
  const rawObjs = (x as Project).objects;
  const objects: PrintObject[] = Array.isArray(rawObjs)
    ? rawObjs
        .filter((o) => o && typeof o === 'object' && typeof o.id === 'string' && o.id && typeof o.name === 'string')
        .slice(0, 200)
        .map((o) => ({ id: o.id.slice(0, 40), name: o.name.slice(0, 40) }))
    : [];
  // A body pointing at an object that is not there belongs to the default one.
  const ids = new Set(objects.map((o) => o.id));
  for (const b of bodies) if (b.object === undefined || !ids.has(b.object)) delete b.object;
  const out: Project = { version: 1, bodies, vars };
  if (colors) out.colors = colors;
  if (objects.length) out.objects = objects;
  const params = cleanParams((x as Project).params, { bodies, vars });
  if (params) out.params = params;
  return out;
}

/** Own keys only ("toString" is in every object). */
const own = (o: object, k: unknown): boolean => typeof k === 'string' && Object.hasOwn(o, k);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const vec = (v: unknown, d: Vec3): Vec3 => (Array.isArray(v) && v.length === 3 && v.every(fin) ? (v as Vec3) : d);

function cleanExprs(e: unknown): Record<string, string> | undefined {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(e)) if (/^(shape|place|finish|copy|tpl):[\w-]{1,40}$/.test(k) && typeof v === 'string' && v.length <= 200) out[k] = v;
  return Object.keys(out).length ? out : undefined;
}

function cleanFinish(f: unknown): Finish {
  const q = (f ?? {}) as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  return {
    shell: fin(q.shell) ? Math.min(50, Math.max(0, q.shell)) : 0,
    open: pick(q.open, ['none', 'top', 'bottom'], 'none'),
    edge: pick(q.edge, ['none', 'round', 'chamfer'], 'none'),
    edgeSize: fin(q.edgeSize) ? Math.min(100, Math.max(0.1, q.edgeSize)) : 1,
    edgeWhere: pick(q.edgeWhere, ['top', 'bottom', 'both'], 'top'),
  };
}

/** Copies: every field checked (a missing step or centre would break the build), counts kept sane. */
function cleanPattern(p: unknown): Pattern {
  const q = (p ?? {}) as Record<string, unknown>;
  const n = fin(q.n) ? Math.round(Math.min(100, Math.max(2, q.n))) : 3;
  if (q.kind === 'linear') return { kind: 'linear', n, step: vec(q.step, [20, 0, 0]) };
  if (q.kind === 'grid') {
    const cnt = (v: unknown) => (fin(v) ? Math.round(Math.min(50, Math.max(1, v as number))) : 2);
    return { kind: 'grid', nx: cnt(q.nx), ny: cnt(q.ny), dx: fin(q.dx) ? (q.dx as number) : 20, dy: fin(q.dy) ? (q.dy as number) : 20 };
  }
  if (q.kind === 'circular') {
    const c = Array.isArray(q.center) && q.center.length === 2 && q.center.every(fin) ? (q.center as [number, number]) : [0, 0];
    return { kind: 'circular', n, angle: fin(q.angle) ? Math.min(360, Math.max(-360, q.angle)) : 360, center: c as [number, number] };
  }
  return { kind: 'none' };
}

/** A saved shape with every field checked against its schema (numbers in range, known options). */
type TextShapeFields = Extract<Shape, { kind: 'text' }>;

function cleanTargets(t: unknown): Targets | undefined {
  if (!t || typeof t !== 'object') return undefined;
  const x = t as Partial<Targets>;
  if (x.kind === 'bodies') {
    const ids = Array.isArray((x as { ids?: unknown }).ids) ? ((x as { ids: unknown[] }).ids.filter((v): v is string => typeof v === 'string') as string[]).slice(0, 500) : [];
    return { kind: 'bodies', ids };
  }
  if (x.kind === 'object' && typeof (x as { id?: unknown }).id === 'string') return { kind: 'object', id: (x as { id: string }).id.slice(0, 40) };
  return undefined;
}

function cleanShape(raw: Shape): Shape {
  const kind = raw.kind;
  if (kind === 'template') {
    const r = raw as Partial<Extract<Shape, { kind: 'template' }>>;
    const values = r.values && typeof r.values === 'object' && !Array.isArray(r.values) ? r.values : {};
    return { kind, templateId: typeof r.templateId === 'string' ? r.templateId : 'storage-box', values };
  }
  // The colour count is a select of strings in the schema but a number in files written by code.
  const rawFields = kind === 'image' && (raw as Partial<ImageShape>).colors !== undefined ? { ...raw, colors: String((raw as Partial<ImageShape>).colors) } : raw;
  const fields = normalizeValues(SHAPE_SCHEMAS[kind], rawFields as unknown as Partial<Values>);
  const s = { ...defaultShape(kind), ...fields } as Shape;
  // The font is not a schema field (its options are dynamic): keep it only when it is a font id.
  if (s.kind === 'text') return { ...s, font: isFontId((raw as Partial<TextShapeFields>).font) ? (raw as TextShapeFields).font : DEFAULT_FONT };
  if (s.kind === 'image') {
    // Colour-layer settings are keyed by the layer's colour (not a schema field).
    const rawLayers = (raw as Partial<ImageShape>).layers;
    const layers: ImageShape['layers'] = {};
    if (rawLayers && typeof rawLayers === 'object' && !Array.isArray(rawLayers)) {
      for (const [k, v] of Object.entries(rawLayers).slice(0, 64)) {
        if (!/^#[0-9a-f]{6}$/i.test(k) || !v || typeof v !== 'object') continue;
        const x = v as Partial<LayerSetting>;
        layers[k.toLowerCase()] = {
          role: own(LAYER_ROLE_LABELS, x.role) ? (x.role as LayerRole) : 'part',
          color: typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color.toLowerCase() : k.toLowerCase(),
          h: fin(x.h) && (x.h as number) > 0 ? Math.min(50, x.h as number) : s.reliefH,
        };
      }
    }
    s.layers = layers;
    s.colors = Number(s.colors) || 0; // the schema select hands back a string
    const picks = (raw as Partial<ImageShape>).regions;
    const regions: RegionPick[] = (Array.isArray(picks) ? picks : [])
      .filter((r) => r && Array.isArray(r.at) && r.at.length === 2 && r.at.every((c) => fin(c) && c >= 0 && c <= 1) && own(ROLE_LABELS, r.role))
      .slice(0, 500)
      .map((r) => ({ at: [r.at[0], r.at[1]], role: r.role }));
    return { ...s, regions };
  }
  if (s.kind !== 'sketch') return s;
  const r = raw as Partial<Extract<Shape, { kind: 'sketch' }>>;
  // Dropping a bad point or loop renumbers the rest: then the constraints can't be trusted.
  let dropped = !Array.isArray(r.loops);
  const loops = (Array.isArray(r.loops) ? r.loops : [])
    .filter((l) => Array.isArray(l) || !(dropped = true))
    .map((l) =>
      l
        .filter((p) => (Array.isArray(p) && p.length >= 2 && fin(p[0]) && fin(p[1])) || !(dropped = true))
        .map((p) => {
          const r = fin(p[2]) && p[2] > 0 ? p[2] : 0;
          // Arc edges: a bulge, kept within ±4 (an arc of about 300°).
          const b = fin(p[3]) && p[3] !== 0 ? Math.max(-4, Math.min(4, p[3])) : 0;
          return (b ? [p[0], p[1], r, b] : [p[0], p[1], r]) as Loop[number];
        }),
    )
    .filter((l) => l.length > 0 || !(dropped = true));
  const ok = loops.length > 0;
  const dims = ok && !dropped ? cleanDims(r.dims, loops) : [];
  return { ...s, loops: ok ? loops : [rectLoop(30, 20)], dims };
}
