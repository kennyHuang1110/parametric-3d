/*
 * Sketches: closed outlines drawn on the body's XY plane. Each point carries a
 * corner radius, so arcs come from rounding corners (a square whose corners
 * are rounded by half its side is a circle). Loops combine even-odd: a loop
 * inside another becomes a hole.
 */
import type { CrossSection, ManifoldToplevel } from 'manifold-3d';

/** x, y in mm, and the corner radius at this point. */
export type SketchPt = [number, number, number];
export type Loop = SketchPt[];
type P2 = [number, number];

/** Polygon of a loop with its corners rounded (arc segments every ~6°). */
export function roundLoop(loop: Loop, segPerTurn = 64): P2[] {
  const n = loop.length;
  if (n < 3) return loop.map(([x, y]) => [x, y]);
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const [px, py, r] = loop[i];
    const a = loop[(i + n - 1) % n], b = loop[(i + 1) % n];
    const ux = a[0] - px, uy = a[1] - py, vx = b[0] - px, vy = b[1] - py;
    const la = Math.hypot(ux, uy), lb = Math.hypot(vx, vy);
    if (!(r > 0) || la < 1e-9 || lb < 1e-9) {
      out.push([px, py]);
      continue;
    }
    const cos = (ux * vx + uy * vy) / (la * lb);
    const theta = Math.acos(Math.max(-1, Math.min(1, cos))); // angle between the edges
    if (theta < 1e-3 || theta > Math.PI - 1e-3) {
      out.push([px, py]);
      continue;
    }
    // Tangent distance from the corner; never past half of either edge (so
    // neighbouring roundings can't overlap). The radius shrinks to fit.
    const half = Math.tan(theta / 2);
    const t = Math.min(r / half, la / 2, lb / 2);
    const rr = t * half;
    const ax = px + (ux / la) * t, ay = py + (uy / la) * t; // tangent point on edge to a
    const bx = px + (vx / lb) * t, by = py + (vy / lb) * t; // tangent point on edge to b
    // Centre lies along the bisector at distance rr / sin(theta/2).
    const bisx = ux / la + vx / lb, bisy = uy / la + vy / lb;
    const bl = Math.hypot(bisx, bisy);
    const d = rr / Math.sin(theta / 2);
    const cx = px + (bisx / bl) * d, cy = py + (bisy / bl) * d;
    const a0 = Math.atan2(ay - cy, ax - cx);
    const a1 = Math.atan2(by - cy, bx - cx);
    let sweep = a1 - a0;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const steps = Math.max(2, Math.ceil((Math.abs(sweep) / (2 * Math.PI)) * segPerTurn));
    for (let k = 0; k <= steps; k++) {
      const ang = a0 + (sweep * k) / steps;
      out.push([cx + rr * Math.cos(ang), cy + rr * Math.sin(ang)]);
    }
  }
  // Drop consecutive duplicates (two roundings meeting at an edge's midpoint).
  return out.filter((p, i) => {
    const q = out[(i + out.length - 1) % out.length];
    return i === 0 || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6;
  });
}

/**
 * maxSeg: split long edges (a twisted extrusion only turns the vertices, so a
 * long straight edge would otherwise cut the corner).
 */
export function sketchSection(M: ManifoldToplevel, loops: Loop[], maxSeg = 0): CrossSection {
  let polys = loops.filter((l) => l.length >= 3).map((l) => roundLoop(l));
  if (maxSeg > 0) polys = polys.map((p) => densify(p, maxSeg));
  if (!polys.length) throw new Error('草圖至少要有一個三個點以上的輪廓');
  return new M.CrossSection(polys, 'EvenOdd');
}

function densify(poly: P2[], maxSeg: number): P2[] {
  const out: P2[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const n = Math.min(200, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxSeg));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  return out;
}

/* ---------- Presets for the editor ---------- */

const r2 = (v: number) => Math.round(v * 100) / 100;

export function rectLoop(w: number, h: number, cx = 0, cy = 0, r = 0): Loop {
  return [
    [cx - w / 2, cy - h / 2, r],
    [cx + w / 2, cy - h / 2, r],
    [cx + w / 2, cy + h / 2, r],
    [cx - w / 2, cy + h / 2, r],
  ];
}

export function circleLoop(d: number, cx = 0, cy = 0): Loop {
  return rectLoop(d, d, cx, cy, d / 2);
}

export function polygonLoop(n: number, d: number, cx = 0, cy = 0): Loop {
  return Array.from({ length: n }, (_, i) => {
    const a = Math.PI / 2 + (2 * Math.PI * i) / n;
    return [r2(cx + (d / 2) * Math.cos(a)), r2(cy + (d / 2) * Math.sin(a)), 0] as SketchPt;
  });
}

export function lLoop(w: number, h: number, t: number): Loop {
  return [
    [0, 0, 0],
    [w, 0, 0],
    [w, t, 0],
    [t, t, 0],
    [t, h, 0],
    [0, h, 0],
  ];
}

export function starLoop(n: number, d: number, inner = 0.45): Loop {
  return Array.from({ length: n * 2 }, (_, i) => {
    const a = Math.PI / 2 + (Math.PI * i) / n;
    const rad = (d / 2) * (i % 2 ? inner : 1);
    return [r2(rad * Math.cos(a)), r2(rad * Math.sin(a)), 0] as SketchPt;
  });
}

/** Signed area (positive = counter-clockwise) of the raw points. */
export function loopArea(loop: Loop) {
  let s = 0;
  for (let i = 0; i < loop.length; i++) {
    const [x0, y0] = loop[i], [x1, y1] = loop[(i + 1) % loop.length];
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
}

/** Closest point on segment ab to p, and its parameter t in [0, 1]. */
export function closestOnSegment(p: P2, a: P2, b: P2) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  const q: P2 = [a[0] + dx * t, a[1] + dy * t];
  return { q, t, dist: Math.hypot(p[0] - q[0], p[1] - q[1]) };
}

/* ---------- Dimensions & constraints ---------- */

/**
 * A point of a loop. Loop −1 is the sketch origin (0, 0), which never moves;
 * point −1 (CENTER) is the centre of the loop's bounding box (a circle's centre).
 */
export type PtRef = { loop: number; pt: number };
export const CENTER = -1;
/** Edge `edge` of a loop runs from point edge to point edge + 1 (wrapping). */
export type EdgeRef = { loop: number; edge: number };

/** A locked edge length (the first kind there was, so `kind` may be missing). */
export type LenDim = { kind?: 'len'; loop: number; edge: number; len: number };
export type Dim =
  | LenDim
  /** Edge kept horizontal / vertical. */
  | { kind: 'h' | 'v'; loop: number; edge: number }
  /** Inside angle at a corner, in degrees (0–360, more than 180 = reflex). */
  | { kind: 'angle'; loop: number; pt: number; deg: number }
  /** Two edges parallel, perpendicular or the same length. */
  | { kind: 'par' | 'perp' | 'eq'; a: EdgeRef; b: EdgeRef }
  /** b − a along X (dx) or Y (dy), signed; or the straight distance (dist). */
  | { kind: 'dx' | 'dy' | 'dist'; a: PtRef; b: PtRef; val: number }
  /**
   * a and b mirror each other across the Y axis (axis 'y': left–right) or the
   * X axis ('x': top–bottom). a = b puts that point on the axis.
   */
  | { kind: 'sym'; a: PtRef; b: PtRef; axis: 'x' | 'y' }
  /** a and b mirror each other across the line through an edge; a = b puts that point on the line. */
  | { kind: 'symL'; a: PtRef; b: PtRef; line: EdgeRef }
  /** Signed distance of a point from the line through an edge (+ = left of the edge's direction). */
  | { kind: 'dline'; a: PtRef; line: EdgeRef; val: number }
  /**
   * A circle (loop whose centre is `a`) touching the line through an edge, or
   * touching another circle `b` (from outside, or from inside when `inside`).
   */
  | { kind: 'tan'; a: PtRef; line?: EdgeRef; b?: PtRef; inside?: boolean };
export type DimKind = NonNullable<Dim['kind']>;

export const dimKind = (d: Dim): DimKind => d.kind ?? 'len';
/** mm left over after solving above which constraints are said to fight. */
export const CONFLICT = 0.02;
const EPS_AXIS = 1e-6;
const ORIGIN: SketchPt = [0, 0, 0];

/** Number of edges of a loop of n points (a 2-point loop is one segment). */
export const edgeCount = (n: number) => (n < 2 ? 0 : n === 2 ? 1 : n);
const edgePts = (e: EdgeRef, n: number): [PtRef, PtRef] => [
  { loop: e.loop, pt: e.edge },
  { loop: e.loop, pt: (e.edge + 1) % n },
];

/** Every point a constraint reads (edge ends included); origin excluded. */
export function dimPts(d: Dim, loops: Loop[]): PtRef[] {
  const n = (l: number) => loops[l]?.length ?? 0;
  switch (d.kind) {
    case undefined:
    case 'len':
    case 'h':
    case 'v':
      return edgePts(d, n(d.loop));
    case 'angle': {
      const m = n(d.loop);
      return [{ loop: d.loop, pt: (d.pt + m - 1) % m }, { loop: d.loop, pt: d.pt }, { loop: d.loop, pt: (d.pt + 1) % m }];
    }
    case 'par':
    case 'perp':
    case 'eq':
      return [...edgePts(d.a, n(d.a.loop)), ...edgePts(d.b, n(d.b.loop))];
    case 'symL':
      return [...expandRef(d.a, loops), ...expandRef(d.b, loops), ...edgePts(d.line, n(d.line.loop))];
    case 'dline':
      return [...expandRef(d.a, loops), ...edgePts(d.line, n(d.line.loop))];
    case 'tan':
      return [...expandRef(d.a, loops), ...(d.line ? edgePts(d.line, n(d.line.loop)) : []), ...(d.b ? expandRef(d.b, loops) : [])];
    default:
      return [...expandRef(d.a, loops), ...expandRef(d.b, loops)];
  }
}
const expandRef = (r: PtRef, loops: Loop[]): PtRef[] => (r.loop < 0 ? [] : r.pt === CENTER ? (loops[r.loop] ?? []).map((_, pt) => ({ loop: r.loop, pt })) : [r]);

/** Where a point reference is now (origin, a loop point, or a loop's centre). */
export function refAt(loops: Loop[], r: PtRef): [number, number] {
  if (r.loop < 0) return [0, 0];
  const lp = loops[r.loop];
  if (!lp?.length) return [0, 0];
  if (r.pt !== CENTER) return [lp[r.pt]?.[0] ?? 0, lp[r.pt]?.[1] ?? 0];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of lp) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

/**
 * Is this loop a circle: four corners whose radius is half the side (the
 * circle preset, or any square rounded all the way)? Its radius is half its width.
 */
export function isCircle(lp: Loop | undefined): boolean {
  if (!lp || lp.length !== 4) return false;
  const xs = lp.map((p) => p[0]), ys = lp.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  return w > 1e-6 && Math.abs(w - h) <= 0.01 * w + 1e-6 && lp.every((p) => p[2] >= w / 2 - 0.01 * w - 1e-6);
}
export const circleRadius = (lp: Loop) => (Math.max(...lp.map((p) => p[0])) - Math.min(...lp.map((p) => p[0]))) / 2;

/** Loops a constraint ties together. */
export const dimLoops = (d: Dim, loops: Loop[]) => [...new Set(dimPts(d, loops).map((r) => r.loop))];

/** Does the constraint point at things that exist? */
export function dimValid(d: Dim, loops: Loop[]): boolean {
  const okEdge = (e: EdgeRef) => Number.isInteger(e?.loop) && Number.isInteger(e?.edge) && e.edge >= 0 && e.edge < edgeCount(loops[e.loop]?.length ?? 0);
  const okPt = (r: PtRef) =>
    !!r &&
    ((r.loop === -1 && r.pt === 0) ||
      (Number.isInteger(r.pt) && r.pt >= 0 && r.pt < (loops[r.loop]?.length ?? 0)) ||
      (r.pt === CENTER && (loops[r.loop]?.length ?? 0) >= 2));
  const same = (a: PtRef, b: PtRef) => a.loop === b.loop && a.pt === b.pt;
  const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  switch (d?.kind) {
    case undefined:
    case 'len':
      return okEdge(d) && fin(d.len) && d.len > 0;
    case 'h':
    case 'v':
      return okEdge(d);
    case 'angle':
      return (loops[d.loop]?.length ?? 0) >= 3 && okPt(d) && fin(d.deg) && d.deg > 0 && d.deg < 360;
    case 'par':
    case 'perp':
    case 'eq':
      return okEdge(d.a) && okEdge(d.b) && !(d.a.loop === d.b.loop && d.a.edge === d.b.edge);
    case 'dx':
    case 'dy':
    case 'dist':
      return okPt(d.a) && okPt(d.b) && !same(d.a, d.b) && fin(d.val) && (d.kind !== 'dist' || d.val > 0);
    case 'sym':
      return okPt(d.a) && okPt(d.b) && d.a.loop >= 0 && d.b.loop >= 0 && (d.axis === 'x' || d.axis === 'y');
    case 'symL':
      return okPt(d.a) && okPt(d.b) && d.a.loop >= 0 && d.b.loop >= 0 && okEdge(d.line);
    case 'dline':
      return okPt(d.a) && okEdge(d.line) && fin(d.val);
    case 'tan': {
      const circ = (r?: PtRef) => !!r && r.pt === CENTER && isCircle(loops[r.loop]);
      if (!circ(d.a)) return false;
      if (d.line) return !d.b && okEdge(d.line) && d.line.loop !== d.a.loop;
      return circ(d.b) && d.b!.loop !== d.a.loop;
    }
    default:
      return false;
  }
}

/** Same target (so a new one replaces the old): kind plus what it points at. */
export function dimKey(d: Dim): string {
  const e = (r: EdgeRef) => `${r.loop}.${r.edge}`;
  const p = (r: PtRef) => `${r.loop}.${r.pt === CENTER ? 'c' : r.pt}`;
  switch (d.kind) {
    case undefined:
    case 'len':
      return `len:${e(d)}`;
    case 'h':
    case 'v':
      return `hv:${e(d)}`; // horizontal replaces vertical and back
    case 'angle':
      return `angle:${p(d)}`;
    case 'par':
    case 'perp':
    case 'eq':
      return `${d.kind === 'eq' ? 'eq' : 'dir'}:${[e(d.a), e(d.b)].sort().join('|')}`;
    case 'symL':
      return `symL:${[p(d.a), p(d.b)].sort().join('|')}`;
    case 'dline':
      return `dline:${p(d.a)}|${e(d.line)}`;
    case 'tan':
      return `tan:${d.line ? `${p(d.a)}|${e(d.line)}` : [p(d.a), p(d.b!)].sort().join('|')}`;
    default:
      return `${d.kind}:${[p(d.a), p(d.b)].sort().join('|')}`;
  }
}

/**
 * Edges that are exactly horizontal / vertical now; a solve keeps them so
 * (a rectangle stays a rectangle). Edges touching `skip` are left free.
 */
export function axisEdges(loops: Loop[], skip?: PtRef) {
  const out: { loop: number; a: number; b: number; axis: 'h' | 'v' }[] = [];
  loops.forEach((lp, l) => {
    const n = lp.length;
    for (let i = 0; i < edgeCount(n); i++) {
      const j = (i + 1) % n;
      if (skip && skip.loop === l && (skip.pt === i || skip.pt === j)) continue;
      const [ax, ay] = lp[i], [bx, by] = lp[j];
      if (Math.hypot(bx - ax, by - ay) < EPS_AXIS) continue;
      if (Math.abs(by - ay) < EPS_AXIS) out.push({ loop: l, a: i, b: j, axis: 'h' });
      else if (Math.abs(bx - ax) < EPS_AXIS) out.push({ loop: l, a: i, b: j, axis: 'v' });
    }
  });
  return out;
}
export type AxisEdge = ReturnType<typeof axisEdges>[number];

export function edgeLength(lp: Loop, edge: number) {
  const a = lp[edge], b = lp[(edge + 1) % lp.length];
  return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
}

const TAU = Math.PI * 2;
/** Wrap to [−π, π). */
const wrapPi = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU);
/** Wrap to [−π/2, π/2) (a direction, either way along it). */
const wrapHalf = (a: number) => a - Math.PI * Math.floor((a + Math.PI / 2) / Math.PI);
const orientOf = (lp: Loop) => (loopArea(lp) >= 0 ? 1 : -1);

/**
 * One constraint linearised: residual f (0 = satisfied), its gradient per
 * point, and mm per unit of f (to report the error in mm).
 */
type Term = { refs: PtRef[]; g: [number, number][]; f: number; mm: number };

function term(d: Dim, P: SketchPt[][], orient: number[]): Term | null {
  const at = (r: PtRef): SketchPt => (r.loop < 0 ? ORIGIN : r.pt === CENTER ? [...refAt(P, r), 0] : P[r.loop][r.pt]);
  const n = (l: number) => P[l].length;
  /** Angle of a vector and its gradient w.r.t. the vector's tip. */
  const ang = (x: number, y: number) => {
    const l2 = x * x + y * y;
    return { a: Math.atan2(y, x), gx: -y / l2, gy: x / l2, len: Math.sqrt(l2) };
  };
  switch (d.kind) {
    case 'sym':
      return null; // two equations: see terms()
    case undefined:
    case 'len':
    case 'h':
    case 'v': {
      const [ra, rb] = edgePts(d, n(d.loop));
      const a = at(ra), b = at(rb);
      if (d.kind === 'h') return { refs: [ra, rb], g: [[0, -1], [0, 1]], f: b[1] - a[1], mm: 1 };
      if (d.kind === 'v') return { refs: [ra, rb], g: [[-1, 0], [1, 0]], f: b[0] - a[0], mm: 1 };
      let dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 1e-9) { dx = 1; dy = 0; len = 1e-9; }
      const ux = dx / Math.max(len, 1e-9), uy = dy / Math.max(len, 1e-9);
      return { refs: [ra, rb], g: [[-ux, -uy], [ux, uy]], f: len - (d as LenDim).len, mm: 1 };
    }
    case 'dist': {
      const a = at(d.a), b = at(d.b);
      let dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 1e-9) { dx = 1; dy = 0; len = 1e-9; }
      const ux = dx / Math.max(len, 1e-9), uy = dy / Math.max(len, 1e-9);
      return { refs: [d.a, d.b], g: [[-ux, -uy], [ux, uy]], f: len - d.val, mm: 1 };
    }
    case 'dx':
    case 'dy': {
      const k = d.kind === 'dx' ? 0 : 1;
      const g: [number, number] = k === 0 ? [1, 0] : [0, 1];
      return { refs: [d.a, d.b], g: [[-g[0], -g[1]], g], f: at(d.b)[k] - at(d.a)[k] - d.val, mm: 1 };
    }
    case 'angle': {
      const m = n(d.loop);
      const rA = { loop: d.loop, pt: (d.pt + m - 1) % m }, rC = { loop: d.loop, pt: d.pt }, rB = { loop: d.loop, pt: (d.pt + 1) % m };
      const A = at(rA), B = at(rB), C = at(rC);
      const ux = A[0] - C[0], uy = A[1] - C[1], vx = B[0] - C[0], vy = B[1] - C[1];
      if (Math.hypot(ux, uy) < 1e-9 || Math.hypot(vx, vy) < 1e-9) return null;
      const s = orient[d.loop];
      const u = ang(ux, uy), v = ang(vx, vy);
      // Inside angle of a counter-clockwise loop: from the next edge round to the previous one.
      let cur = s * (u.a - v.a);
      cur -= TAU * Math.floor(cur / TAU);
      const gA: [number, number] = [s * u.gx, s * u.gy], gB: [number, number] = [-s * v.gx, -s * v.gy];
      return { refs: [rA, rB, rC], g: [gA, gB, [-gA[0] - gB[0], -gA[1] - gB[1]]], f: wrapPi(cur - (d.deg * Math.PI) / 180), mm: (u.len + v.len) / 2 };
    }
    case 'par':
    case 'perp': {
      const [a0, a1] = edgePts(d.a, n(d.a.loop)), [b0, b1] = edgePts(d.b, n(d.b.loop));
      const A0 = at(a0), A1 = at(a1), B0 = at(b0), B1 = at(b1);
      const ax = A1[0] - A0[0], ay = A1[1] - A0[1], bx = B1[0] - B0[0], by = B1[1] - B0[1];
      if (Math.hypot(ax, ay) < 1e-9 || Math.hypot(bx, by) < 1e-9) return null;
      const u = ang(ax, ay), v = ang(bx, by);
      const f = wrapHalf(u.a - v.a - (d.kind === 'perp' ? Math.PI / 2 : 0));
      return {
        refs: [a0, a1, b0, b1],
        g: [[-u.gx, -u.gy], [u.gx, u.gy], [v.gx, v.gy], [-v.gx, -v.gy]],
        f,
        mm: (u.len + v.len) / 2,
      };
    }
    case 'eq': {
      const [a0, a1] = edgePts(d.a, n(d.a.loop)), [b0, b1] = edgePts(d.b, n(d.b.loop));
      const A0 = at(a0), A1 = at(a1), B0 = at(b0), B1 = at(b1);
      const ax = A1[0] - A0[0], ay = A1[1] - A0[1], bx = B1[0] - B0[0], by = B1[1] - B0[1];
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la < 1e-9 || lb < 1e-9) return null;
      return {
        refs: [a0, a1, b0, b1],
        g: [[-ax / la, -ay / la], [ax / la, ay / la], [bx / lb, by / lb], [-bx / lb, -by / lb]],
        f: la - lb,
        mm: 1,
      };
    }
  }
  return null;
}

/** All equations of a constraint (symmetry has two: one per axis). */
function terms(d: Dim, P: SketchPt[][], orient: number[]): Term[] {
  if (d.kind === 'symL' || d.kind === 'dline' || d.kind === 'tan') return lineTerms(d, P);
  if (d.kind !== 'sym') {
    const t = term(d, P, orient);
    return t ? [t] : [];
  }
  const A = refAt(P, d.a), B = refAt(P, d.b);
  // Mirror across Y: x adds to 0, y equal. Across X: x equal, y adds to 0.
  const m = d.axis === 'y' ? 0 : 1, e = 1 - m;
  const gm: [number, number] = m === 0 ? [1, 0] : [0, 1], ge: [number, number] = e === 0 ? [1, 0] : [0, 1];
  return [
    { refs: [d.a, d.b], g: [gm, gm], f: A[m] + B[m], mm: 1 },
    { refs: [d.a, d.b], g: [[-ge[0], -ge[1]], ge], f: B[e] - A[e], mm: 1 },
  ];
}

/**
 * Signed distance of point p from the line a0→a1 (+ = left), with its
 * gradient w.r.t. p, a0 and a1. null if the edge has no length.
 */
function lineDist(p: [number, number], a0: [number, number], a1: [number, number]) {
  const dx = a1[0] - a0[0], dy = a1[1] - a0[1], L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  const wx = p[0] - a0[0], wy = p[1] - a0[1];
  const f = (dx * wy - dy * wx) / L;
  // d(cross)/d(point) = (−dy, dx); d/d(a1) = (wy, −wx) − f·d/L; d/d(a0) = −(both).
  const gp: [number, number] = [-dy / L, dx / L];
  const g1: [number, number] = [wy / L - (f * dx) / (L * L), -wx / L - (f * dy) / (L * L)];
  const g0: [number, number] = [-gp[0] - g1[0], -gp[1] - g1[1]];
  return { f, gp, g0, g1, ux: dx / L, uy: dy / L, L };
}

/** Equations of the constraints measured against an edge's line, and tangency. */
function lineTerms(d: Extract<Dim, { kind: 'symL' | 'dline' | 'tan' }>, P: SketchPt[][]): Term[] {
  const at = (r: PtRef) => refAt(P, r);
  if (d.kind === 'tan' && !d.line) {
    // Circle to circle: centres r1 + r2 apart (outside) or |r1 − r2| (inside).
    const A = at(d.a), B = at(d.b!);
    const r1 = circleRadius(P[d.a.loop]), r2 = circleRadius(P[d.b!.loop]);
    let dx = B[0] - A[0], dy = B[1] - A[1], D = Math.hypot(dx, dy);
    if (D < 1e-9) { dx = 1; dy = 0; D = 1e-9; }
    const ux = dx / Math.max(D, 1e-9), uy = dy / Math.max(D, 1e-9);
    return [{ refs: [d.a, d.b!], g: [[-ux, -uy], [ux, uy]], f: D - (d.inside ? Math.abs(r1 - r2) : r1 + r2), mm: 1 }];
  }
  const line = d.line!;
  const n = P[line.loop].length;
  const [r0, r1] = edgePts(line, n);
  const A0 = at(r0), A1 = at(r1);
  if (d.kind === 'dline' || d.kind === 'tan') {
    const q = lineDist(at(d.a), A0, A1);
    if (!q) return [];
    if (d.kind === 'dline') return [{ refs: [d.a, r0, r1], g: [q.gp, q.g0, q.g1], f: q.f - d.val, mm: 1 }];
    // Tangent to the line: the centre sits one radius from it, on the side it is on now.
    const sg = q.f >= 0 ? 1 : -1;
    const neg = (g: [number, number]): [number, number] => [sg * g[0], sg * g[1]];
    return [{ refs: [d.a, r0, r1], g: [neg(q.gp), neg(q.g0), neg(q.g1)], f: Math.abs(q.f) - circleRadius(P[d.a.loop]), mm: 1 }];
  }
  // Mirror across the line: the midpoint lies on it, and a→b crosses it at a right angle.
  const A = at(d.a), B = at(d.b);
  const q = lineDist([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], A0, A1);
  if (!q) return [];
  const half: [number, number] = [q.gp[0] / 2, q.gp[1] / 2];
  const bx = B[0] - A[0], by = B[1] - A[1];
  const f2 = bx * q.ux + by * q.uy;
  // d(f2)/d(a1) = (b − a)/L − f2·u/L ; d/d(a0) the negative.
  const h1: [number, number] = [bx / q.L - (f2 * q.ux) / q.L, by / q.L - (f2 * q.uy) / q.L];
  return [
    { refs: [d.a, d.b, r0, r1], g: [half, half, q.g0, q.g1], f: q.f, mm: 1 },
    { refs: [d.a, d.b, r0, r1], g: [[-q.ux, -q.uy], [q.ux, q.uy], [-h1[0], -h1[1]], h1], f: f2, mm: 1 },
  ];
}

/** How far (mm) a constraint is from holding now; null if it points at nothing. */
export function dimResidual(d: Dim, loops: Loop[]): number | null {
  if (!dimValid(d, loops)) return null;
  return terms(d, loops, loops.map(orientOf)).reduce((m, t) => Math.max(m, Math.abs(t.f) * t.mm), 0);
}

/** The constraint's measured value now: mm, degrees, signed mm for dx/dy; null for h/v/par/perp/eq. */
export function dimMeasure(d: Dim, loops: Loop[]): number | null {
  if (!dimValid({ ...d, ...valueOf(d, 1) } as Dim, loops)) return null;
  const at = (r: PtRef) => refAt(loops, r);
  switch (d.kind) {
    case undefined:
    case 'len':
      return edgeLength(loops[d.loop], d.edge);
    case 'angle': {
      const t = term({ ...d, deg: 180 }, loops, loops.map(orientOf));
      return t ? ((t.f + Math.PI) * 180) / Math.PI : null;
    }
    case 'dx':
      return at(d.b)[0] - at(d.a)[0];
    case 'dy':
      return at(d.b)[1] - at(d.a)[1];
    case 'dist':
      return Math.hypot(at(d.b)[0] - at(d.a)[0], at(d.b)[1] - at(d.a)[1]);
    case 'dline': {
      const [r0, r1] = edgePts(d.line, loops[d.line.loop].length);
      return lineDist(at(d.a), at(r0), at(r1))?.f ?? null;
    }
    default:
      return null;
  }
}
/** A stand-in value, so dimValid can check refs of a constraint still being made. */
function valueOf(d: Dim, v: number): Partial<Dim> {
  switch (d.kind) {
    case undefined:
    case 'len':
      return { len: v } as Partial<Dim>;
    case 'angle':
      return { deg: 90 } as Partial<Dim>;
    case 'dx':
    case 'dy':
    case 'dist':
    case 'dline':
      return { val: v } as Partial<Dim>;
    default:
      return {};
  }
}

/** A pinned point (weight 0, default) or one that moves reluctantly (small weight). */
export type Pin = PtRef & { w?: number };

/**
 * Move points as little as possible so every constraint holds and the given
 * edges stay horizontal / vertical; pinned points don't move. Position-based
 * projection (fine for sketches of tens of points). Returns the new loops and
 * the largest remaining error in mm (above CONFLICT means constraints fight).
 */
export function solveSketch(loops: Loop[], dims: Dim[], pinned: Pin[], axis: AxisEdge[]) {
  const P = loops.map((lp) => lp.map((p) => [p[0], p[1], p[2]] as SketchPt));
  const W = loops.map((lp) => lp.map(() => 1));
  for (const p of pinned) if (W[p.loop]?.[p.pt] !== undefined) W[p.loop][p.pt] = p.w ?? 0;
  const orient = loops.map(orientOf);
  const all: Dim[] = [
    ...dims.filter((d) => dimValid(d, loops)),
    ...axis.filter((e) => P[e.loop]?.[e.a] && P[e.loop][e.b] && (e.b === (e.a + 1) % P[e.loop].length)).map((e) => ({ kind: e.axis, loop: e.loop, edge: e.a }) as Dim),
  ];
  const wOf = (r: PtRef) => (r.loop < 0 ? 0 : W[r.loop][r.pt]);
  const pt = (r: PtRef) => (r.loop < 0 ? null : P[r.loop][r.pt]);
  const ts: Term[] = [];
  let err = 0, last = Infinity;
  for (let it = 0; it < 3000; it++) {
    err = 0;
    for (const d of all) {
     ts.length = 0;
     ts.push(...terms(d, P, orient));
     for (const t of ts) {
      err = Math.max(err, Math.abs(t.f) * t.mm);
      // A loop's centre moves when the whole loop moves: spread its pull over
      // every point. Then merge repeated points (edges sharing a corner).
      const refs: PtRef[] = [], g: [number, number][] = [];
      const push = (r: PtRef, gx: number, gy: number) => {
        const k = refs.findIndex((q) => q.loop === r.loop && q.pt === r.pt);
        if (k < 0) { refs.push(r); g.push([gx, gy]); }
        else { g[k][0] += gx; g[k][1] += gy; }
      };
      t.refs.forEach((r, i) => {
        if (r.loop >= 0 && r.pt === CENTER) {
          const n = P[r.loop].length;
          for (let j = 0; j < n; j++) push({ loop: r.loop, pt: j }, t.g[i][0] / n, t.g[i][1] / n);
        } else push(r, t.g[i][0], t.g[i][1]);
      });
      let den = 0;
      refs.forEach((r, i) => (den += wOf(r) * (g[i][0] ** 2 + g[i][1] ** 2)));
      if (den < 1e-12) continue;
      const lam = t.f / den;
      refs.forEach((r, i) => {
        const p = pt(r), w = wOf(r);
        if (!p || !w) return;
        p[0] -= lam * w * g[i][0];
        p[1] -= lam * w * g[i][1];
      });
     }
    }
    if (err < 1e-6) break;
    // Stuck (constraints that fight): stop rather than spin.
    if (it % 100 === 99) {
      if (err > last * 0.98) break;
      last = err;
    }
  }
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return { loops: P.map((lp) => lp.map(([x, y, rr]) => [r(x), r(y), rr] as SketchPt)), err };
}

/** Loops linked to `start` through constraints (a hole dimensioned from the outline moves with it). */
export function linkedLoops(dims: Dim[], loops: Loop[], start: number[]): Set<number> {
  const seen = new Set(start.filter((l) => l >= 0));
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of dims) {
      const ls = dimLoops(d, loops);
      if (ls.some((l) => seen.has(l)) && ls.some((l) => !seen.has(l))) {
        ls.forEach((l) => seen.add(l));
        grew = true;
      }
    }
  }
  return seen;
}

/* Keep constraints pointing at the same points / edges when points come and go. */

type MapPt = (r: PtRef) => PtRef | null;
type MapEdge = (r: EdgeRef) => EdgeRef | null;
function mapDim(d: Dim, fp: MapPt, fe: MapEdge): Dim | null {
  switch (d.kind) {
    case undefined:
    case 'len':
    case 'h':
    case 'v': {
      const e = fe({ loop: d.loop, edge: d.edge });
      return e && { ...d, loop: e.loop, edge: e.edge };
    }
    case 'angle': {
      const p = fp({ loop: d.loop, pt: d.pt });
      return p && { ...d, loop: p.loop, pt: p.pt };
    }
    case 'par':
    case 'perp':
    case 'eq': {
      const a = fe(d.a), b = fe(d.b);
      return a && b && { ...d, a, b };
    }
    case 'symL': {
      const a = fp(d.a), b = fp(d.b), line = fe(d.line);
      return a && b && line && { ...d, a, b, line };
    }
    case 'dline': {
      const a = d.a.loop < 0 ? d.a : fp(d.a), line = fe(d.line);
      return a && line && { ...d, a, line };
    }
    case 'tan': {
      const a = fp(d.a);
      if (!a) return null;
      if (d.line) {
        const line = fe(d.line);
        return line && { ...d, a, line };
      }
      const b = fp(d.b!);
      return b && { ...d, a, b };
    }
    default: {
      // Centres (pt −1) pass through the maps unchanged except for loop renumbering.
      const a = d.a.loop < 0 ? d.a : fp(d.a), b = d.b.loop < 0 ? d.b : fp(d.b);
      return a && b && { ...d, a, b };
    }
  }
}
const mapDims = (dims: Dim[], fp: MapPt, fe: MapEdge) => dims.map((d) => mapDim(d, fp, fe)).filter((d): d is Dim => d !== null);

/** A point was inserted at index `at` of `loop` (splitting edge at − 1). */
export function dimsAfterInsert(dims: Dim[], loop: number, at: number, oldLen: number): Dim[] {
  const split = (at - 1 + oldLen) % Math.max(1, oldLen);
  return mapDims(
    dims,
    (r) => (r.loop !== loop ? r : { loop, pt: r.pt >= at ? r.pt + 1 : r.pt }),
    (r) => (r.loop !== loop ? r : r.edge === split ? null : { loop, edge: r.edge >= at ? r.edge + 1 : r.edge }),
  );
}

/** Point `pt` of `loop` was removed (its two edges merge into one). */
export function dimsAfterDelete(dims: Dim[], loop: number, pt: number, oldLen: number): Dim[] {
  const before = (pt - 1 + oldLen) % oldLen;
  const edges = edgeCount(oldLen - 1);
  return mapDims(
    dims,
    (r) => (r.loop !== loop ? r : r.pt === pt ? null : { loop, pt: r.pt > pt ? r.pt - 1 : r.pt }),
    (r) => {
      if (r.loop !== loop) return r;
      if (r.edge === pt || r.edge === before) return null;
      const e = r.edge > pt ? r.edge - 1 : r.edge;
      return e < edges ? { loop, edge: e } : null;
    },
  );
}

export function dimsAfterLoopDelete(dims: Dim[], loop: number): Dim[] {
  const f = <T extends { loop: number }>(r: T): T | null => (r.loop === loop ? null : r.loop > loop ? { ...r, loop: r.loop - 1 } : r);
  return mapDims(dims, f, f);
}

/** Drop constraints that no longer hold (or point at nothing) after a free edit. */
export const keepSatisfied = (dims: Dim[], loops: Loop[]) =>
  dims.filter((d) => {
    const r = dimResidual(d, loops);
    return r !== null && r <= CONFLICT;
  });

/** Validate constraints read from a saved project. */
export function cleanDims(raw: unknown, loops: Loop[]): Dim[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((d): d is Dim => !!d && typeof d === 'object' && dimValid(d as Dim, loops));
}
