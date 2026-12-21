/**
 * Sweep a fixed section along a sketch path (roadmap phase 8).
 *
 * The path is a sketch outline in the XY plane: closed (a frame, a gasket) or
 * open (the closing edge left out: a cable channel, a rail). The section
 * stands upright on the path: u across, v up from the path's plane.
 *
 * Built from straight pieces: each path segment is the section extruded along
 * it, made a little longer at both ends and cut on the plane that bisects the
 * corner, so neighbours meet in a mitre. Their union is always a closed
 * solid, for any section shape. Where the path is too tight for the section
 * the solid is still valid but the inside of the bend folds over itself:
 * `sweepIssues` says where.
 */
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { roundLoop, type Loop } from './sketch';

type P2 = [number, number];

export type SweepProfile = 'rect' | 'round' | 'channel' | 'tube';

export const PROFILE_LABELS: Record<SweepProfile, string> = {
  rect: '長方形（實心條）',
  round: '圓形（圓條）',
  channel: 'U 形槽（上面開口，理線槽）',
  tube: '圓管',
};

/** The path as points: rounded corners and arcs flattened. Open: the edge from the last point back to the first is left out. */
export function pathPoints(loop: Loop, open: boolean): P2[] {
  if (loop.length < 2) return [];
  if (!open) return roundLoop(loop);
  if (loop.length === 2) return loop.map(([x, y]) => [x, y]);
  // The two ends are not corners, and the closing edge is not part of the path.
  const n = loop.length;
  const cut: Loop = loop.map((p, i) => (i === 0 ? [p[0], p[1], 0, p[3]] : i === n - 1 ? [p[0], p[1], 0] : p)) as Loop;
  // A corner next to an arc edge stays sharp in roundLoop; the first point's own arc edge is kept.
  return roundLoop(cut);
}

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const len = (a: P2) => Math.hypot(a[0], a[1]);

/** Drop repeated points; a path needs two distinct points (three when closed). */
export function cleanPath(pts: P2[], closed: boolean): P2[] {
  const out = pts.filter((p, i) => i === 0 || len(sub(p, pts[i - 1])) > 1e-6);
  if (closed) while (out.length > 1 && len(sub(out[0], out[out.length - 1])) <= 1e-6) out.pop();
  return out;
}

export interface SweepIssue {
  kind: 'cross' | 'tight';
  /** Where on the path, mm (sketch coordinates). */
  at: P2;
  text: string;
}

function segmentsCross(a: P2, b: P2, c: P2, d: P2): P2 | null {
  const r = sub(b, a), s = sub(d, c);
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  const e = 1e-9;
  return t > e && t < 1 - e && u > e && u < 1 - e ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
}

/**
 * What is wrong with sweeping a section of this half-width along the path:
 * the path crossing itself, and bends tighter than the section is wide (the
 * inside of the bend would fold over). At most one of each kind is reported,
 * the worst first.
 */
export function sweepIssues(path: P2[], closed: boolean, halfWidth: number): SweepIssue[] {
  const pts = cleanPath(path, closed);
  const n = pts.length;
  const out: SweepIssue[] = [];
  const segs = closed ? n : n - 1;
  // The path crossing itself (neighbouring segments share a point and are skipped).
  cross: for (let i = 0; i < segs; i++) {
    for (let j = i + 2; j < segs; j++) {
      if (closed && i === 0 && j === segs - 1) continue;
      const x = segmentsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n]);
      if (x) {
        out.push({ kind: 'cross', at: x, text: `路徑在 (${x[0].toFixed(1)}, ${x[1].toFixed(1)}) 自己交叉，掃出來的形狀會疊在一起` });
        break cross;
      }
    }
  }
  // Bends: the local turning radius from each point and its neighbours (circle through three points).
  let worst: { r: number; at: P2 } | null = null;
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
    const ab = len(sub(b, a)), bc = len(sub(c, b)), ca = len(sub(a, c));
    const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    if (area2 < 1e-9) continue; // straight on
    const cos = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (ab * bc);
    // A sharp corner (more than 30° at one point) is a mitre, not a bend: fine as long as both edges are long enough.
    const turn = Math.acos(Math.max(-1, Math.min(1, cos)));
    const r = turn > Math.PI / 6 ? Math.min(ab, bc) / Math.tan(turn / 2) : (ab * bc * ca) / (2 * area2);
    if (r < halfWidth - 1e-6 && (!worst || r < worst.r)) worst = { r, at: b };
  }
  if (worst) {
    out.push({
      kind: 'tight',
      at: worst.at,
      text: `路徑在 (${worst.at[0].toFixed(1)}, ${worst.at[1].toFixed(1)}) 轉得太急：內側只有 ${worst.r.toFixed(1)} mm，比截面的一半（${halfWidth.toFixed(1)} mm）還小，內側會擠在一起。把轉角放大或把截面縮窄`,
    });
  }
  return out;
}

/** Section outlines in (u across, v up), sitting on v = 0, centred on u = 0. Outer first, then holes. */
export function profilePolys(profile: SweepProfile, w: number, h: number, wall: number): P2[][] {
  const circle = (d: number, cy: number, seg = 48): P2[] => Array.from({ length: seg }, (_, i) => [(d / 2) * Math.cos((2 * Math.PI * i) / seg), cy + (d / 2) * Math.sin((2 * Math.PI * i) / seg)] as P2);
  switch (profile) {
    case 'rect':
      return [[[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]];
    case 'round':
      return [circle(w, w / 2)];
    case 'tube': {
      const t = Math.min(wall, w / 2 - 0.2);
      return [circle(w, w / 2), circle(w - 2 * t, w / 2)];
    }
    case 'channel': {
      const t = Math.min(wall, w / 2 - 0.2, h - 0.2);
      return [[[-w / 2, 0], [w / 2, 0], [w / 2, h], [w / 2 - t, h], [w / 2 - t, t], [-w / 2 + t, t], [-w / 2 + t, h], [-w / 2, h]]];
    }
  }
}

/** Half of the section's width across the path (what a bend has to make room for). */
export const profileHalfWidth = (profile: SweepProfile, w: number) => (profile === 'round' || profile === 'tube' ? w / 2 : w / 2);

export function profileSection(M: ManifoldToplevel, profile: SweepProfile, w: number, h: number, wall: number): CrossSection {
  return M.CrossSection.ofPolygons(profilePolys(profile, w, h, wall), 'EvenOdd');
}

/** Neighbouring pieces overlap by this much at a corner, so the union never has to join two faces that only touch. */
const SEAM = 0.004;

/** Longest mitre allowed, in half-widths: sharper corners than this are cut short instead of growing a spike. */
const MITRE_LIMIT = 4;

/**
 * The swept solid. `path` in sketch XY, the section's v axis along +Z.
 * Throws when the path is too short to sweep.
 */
export function sweepSolid(M: ManifoldToplevel, path: P2[], closed: boolean, section: CrossSection, halfWidth: number): Manifold {
  const pts = cleanPath(path, closed);
  const n = pts.length;
  if (n < 2 || (closed && n < 3)) throw new Error('路徑至少要兩個不同的點（封閉路徑要三個）');
  const segs = closed ? n : n - 1;
  const dir = (i: number): P2 => {
    const d = sub(pts[(i + 1) % n], pts[i]);
    const l = len(d);
    return [d[0] / l, d[1] / l];
  };
  const pieces: Manifold[] = [];
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const d = dir(i);
    const L = len(sub(b, a));
    const prev = closed || i > 0 ? dir((i + segs - 1) % segs) : null;
    const next = closed || i < segs - 1 ? dir((i + 1) % segs) : null;
    // How far the mitre reaches past the corner on the outside of the bend.
    const reach = (o: P2 | null) => {
      if (!o) return 0;
      const turn = Math.acos(Math.max(-1, Math.min(1, o[0] * d[0] + o[1] * d[1])));
      return Math.min(MITRE_LIMIT * halfWidth, halfWidth * Math.tan(turn / 2)) + 0.01;
    };
    const e0 = reach(prev), e1 = reach(next);
    // Local axes of the extrusion: x = u (left of travel), y = v (up), z = along the segment.
    const ox = a[0] - d[0] * e0, oy = a[1] - d[1] * e0;
    // prettier-ignore
    let m = section.extrude(L + e0 + e1).transform([
      -d[1], d[0], 0, 0,
      0, 0, 1, 0,
      d[0], d[1], 0, 0,
      ox, oy, 0, 1,
    ]);
    // Cut on the planes that bisect the corners (a straight continuation needs no cut).
    const bisect = (o: P2): P2 | null => {
      const s: P2 = [o[0] + d[0], o[1] + d[1]];
      const l = len(s);
      return l < 1e-6 ? null : [s[0] / l, s[1] / l];
    };
    if (prev) {
      const k = bisect(prev);
      if (k) m = m.trimByPlane([k[0], k[1], 0], k[0] * a[0] + k[1] * a[1] - SEAM);
    }
    if (next) {
      const k = bisect(next);
      if (k) m = m.trimByPlane([-k[0], -k[1], 0], -(k[0] * b[0] + k[1] * b[1]) - SEAM);
    }
    if (!m.isEmpty()) pieces.push(m);
  }
  if (!pieces.length) throw new Error('掃掠結果是空的');
  return M.Manifold.union(pieces);
}

/** Length of the path, mm. */
export function pathLength(path: P2[], closed: boolean): number {
  const pts = cleanPath(path, closed);
  let s = 0;
  for (let i = 0; i < (closed ? pts.length : pts.length - 1); i++) s += len(sub(pts[(i + 1) % pts.length], pts[i]));
  return s;
}
