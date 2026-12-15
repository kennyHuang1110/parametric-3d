/*
 * Free-form design ("自由設計"): a project is an ordered list of bodies, like
 * a CAD timeline. Each body is a shape placed by position / rotation / scale
 * and combined with what came before it: add, cut or intersect.
 *
 * Every shape's local origin is the centre of its footprint at its bottom
 * (z = 0), so a new body sits on the bed and rotates about its base.
 */
import type { Values } from '../template';
import { cleanDims, rectLoop, type Dim, type Loop } from './sketch';

export type Vec3 = [number, number, number];
export type Op = 'add' | 'cut' | 'intersect';

export type Shape =
  | { kind: 'box'; w: number; d: number; h: number; r: number }
  | { kind: 'cylinder'; d: number; h: number; sides: number }
  | { kind: 'cone'; d1: number; d2: number; h: number }
  | { kind: 'sphere'; d: number }
  | { kind: 'torus'; D: number; d: number }
  | { kind: 'text'; text: string; size: number; depth: number }
  | {
      kind: 'sketch';
      loops: Loop[];
      /** Dimensions and constraints (editor only; the geometry is the points). */
      dims: Dim[];
      mode: 'extrude' | 'revolve';
      h: number;
      /** Extrude along +Z, −Z (into the face it was drawn on) or both ways. */
      dir: 'up' | 'down' | 'both';
      /** Top size in % of the bottom (about the sketch origin). */
      taper: number;
      twist: number;
      /** Revolve angle around the sketch's Y axis. */
      angle: number;
    }
  | { kind: 'mesh'; ref: string; repair: 'auto' | 'rebuild'; detail: number }
  | { kind: 'template'; templateId: string; values: Values };

export type ShapeKind = Shape['kind'];

export type Pattern =
  | { kind: 'none' }
  | { kind: 'linear'; n: number; step: Vec3 }
  | { kind: 'circular'; n: number; angle: number; center: [number, number] };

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
}

export interface Project {
  version: 1;
  bodies: Body[];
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
};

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
      return { kind, text: '你好', size: 10, depth: 2 };
    case 'sketch':
      return { kind, loops: [rectLoop(30, 20)], dims: [], mode: 'extrude', h: 10, dir: 'up', taper: 100, twist: 0, angle: 360 };
    case 'mesh':
      return { kind, ref: '', repair: 'auto', detail: 160 };
    case 'template':
      return { kind, templateId: 'storage-box', values: {} };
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
    op: 'add',
    color: PALETTE[existing.length % PALETTE.length],
    hidden: false,
    shape: defaultShape(kind),
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    scale: [1, 1, 1],
    pattern: { kind: 'none' },
    mirror: 'none',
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
    if (!b || typeof b !== 'object' || !b.shape || !(b.shape.kind in SHAPE_LABELS)) continue;
    const base = makeBody(b.shape.kind, bodies);
    const vec = (v: unknown, d: Vec3): Vec3 =>
      Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n)) ? (v as Vec3) : d;
    bodies.push({
      ...base,
      ...b,
      id: typeof b.id === 'string' ? b.id : base.id,
      op: b.op in OP_LABELS ? b.op : 'add',
      shape: cleanShape({ ...defaultShape(b.shape.kind), ...b.shape } as Shape),
      pos: vec(b.pos, [0, 0, 0]),
      rot: vec(b.rot, [0, 0, 0]),
      scale: vec(b.scale, [1, 1, 1]),
      pattern: b.pattern && ['none', 'linear', 'circular'].includes(b.pattern.kind) ? b.pattern : { kind: 'none' },
      mirror: ['none', 'x', 'y', 'z'].includes(b.mirror) ? b.mirror : 'none',
    });
  }
  return { version: 1, bodies };
}

function cleanShape(s: Shape): Shape {
  if (s.kind !== 'sketch') return s;
  const loops = (Array.isArray(s.loops) ? s.loops : [])
    .filter(Array.isArray)
    .map((l) =>
      l
        .filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map((p) => {
          const r = Number.isFinite(p[2]) && p[2] > 0 ? p[2] : 0;
          // Arc edges: a bulge, kept within ±4 (an arc of about 300°).
          const b = Number.isFinite(p[3]) && p[3] !== 0 ? Math.max(-4, Math.min(4, p[3])) : 0;
          return (b ? [p[0], p[1], r, b] : [p[0], p[1], r]) as Loop[number];
        }),
    )
    .filter((l) => l.length > 0);
  const ok = loops.length > 0;
  const dims = ok ? cleanDims(s.dims, loops) : [];
  return { ...s, loops: ok ? loops : [rectLoop(30, 20)], dims };
}
