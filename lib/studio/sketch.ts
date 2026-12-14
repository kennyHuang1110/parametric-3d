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
