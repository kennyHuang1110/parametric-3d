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

/* ---------- Dimensions ---------- */

/** A locked length of edge `edge` (from point edge to point edge + 1, wrapping) of a loop. */
export interface Dim {
  loop: number;
  edge: number;
  len: number;
}

type PtRef = { loop: number; pt: number };
const EPS_AXIS = 1e-6;

/**
 * Edges that are exactly horizontal / vertical now; a solve keeps them so
 * (a rectangle stays a rectangle). Edges touching `skip` are left free.
 */
export function axisEdges(loops: Loop[], skip?: PtRef) {
  const out: { loop: number; a: number; b: number; axis: 'h' | 'v' }[] = [];
  loops.forEach((lp, l) => {
    const n = lp.length;
    if (n < 2) return;
    for (let i = 0; i < (n === 2 ? 1 : n); i++) {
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

export function edgeLength(lp: Loop, edge: number) {
  const a = lp[edge], b = lp[(edge + 1) % lp.length];
  return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
}

/**
 * Move points as little as possible so every locked length holds and the
 * given edges stay horizontal / vertical; pinned points don't move. Iterative
 * projection (fine for sketches of tens of points). Returns the new loops and
 * the largest remaining error in mm (above ~0.01 means the dimensions fight).
 */
export function solveSketch(loops: Loop[], dims: Dim[], pinned: PtRef[], axis: ReturnType<typeof axisEdges>) {
  const P = loops.map((lp) => lp.map((p) => [p[0], p[1], p[2]] as SketchPt));
  const w = loops.map((lp) => lp.map(() => 1));
  for (const p of pinned) if (w[p.loop]?.[p.pt] !== undefined) w[p.loop][p.pt] = 0;
  const valid = dims.filter((d) => P[d.loop] && P[d.loop].length >= 2 && d.edge < P[d.loop].length && d.len > 0);
  let err = 0;
  for (let it = 0; it < 2000; it++) {
    err = 0;
    for (const d of valid) {
      const lp = P[d.loop], i = d.edge, j = (d.edge + 1) % lp.length;
      const wa = w[d.loop][i], wb = w[d.loop][j];
      const a = lp[i], b = lp[j];
      let dx = b[0] - a[0], dy = b[1] - a[1];
      let len = Math.hypot(dx, dy);
      if (len < 1e-9) { dx = 1; dy = 0; len = 1e-9; }
      const c = len - d.len;
      err = Math.max(err, Math.abs(c));
      if (wa + wb === 0) continue;
      const ux = dx / Math.max(len, 1e-9), uy = dy / Math.max(len, 1e-9);
      a[0] += (ux * c * wa) / (wa + wb); a[1] += (uy * c * wa) / (wa + wb);
      b[0] -= (ux * c * wb) / (wa + wb); b[1] -= (uy * c * wb) / (wa + wb);
    }
    for (const e of axis) {
      const lp = P[e.loop];
      if (!lp?.[e.a] || !lp[e.b]) continue;
      const k = e.axis === 'h' ? 1 : 0;
      const wa = w[e.loop][e.a], wb = w[e.loop][e.b];
      const c = lp[e.b][k] - lp[e.a][k];
      err = Math.max(err, Math.abs(c));
      if (wa + wb === 0) continue;
      lp[e.a][k] += (c * wa) / (wa + wb);
      lp[e.b][k] -= (c * wb) / (wa + wb);
    }
    if (err < 1e-6) break;
  }
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return { loops: P.map((lp) => lp.map(([x, y, rr]) => [r(x), r(y), rr] as SketchPt)), err };
}

/* Keep dimensions pointing at the same edges when points come and go. */

/** A point was inserted at index `at` of `loop` (splitting edge at − 1). */
export function dimsAfterInsert(dims: Dim[], loop: number, at: number, oldLen: number): Dim[] {
  const split = (at - 1 + oldLen) % Math.max(1, oldLen);
  return dims
    .filter((d) => !(d.loop === loop && d.edge === split))
    .map((d) => (d.loop === loop && d.edge >= at ? { ...d, edge: d.edge + 1 } : d));
}

/** Point `pt` of `loop` was removed (its two edges merge into one). */
export function dimsAfterDelete(dims: Dim[], loop: number, pt: number, oldLen: number): Dim[] {
  const before = (pt - 1 + oldLen) % oldLen;
  return dims
    .filter((d) => !(d.loop === loop && (d.edge === pt || d.edge === before)))
    .map((d) => (d.loop === loop && d.edge > pt ? { ...d, edge: d.edge - 1 } : d))
    .filter((d) => d.loop !== loop || d.edge < oldLen - 1);
}

export function dimsAfterLoopDelete(dims: Dim[], loop: number): Dim[] {
  return dims.filter((d) => d.loop !== loop).map((d) => (d.loop > loop ? { ...d, loop: d.loop - 1 } : d));
}
