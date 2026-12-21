/**
 * Print problems as places you can go to: flagged triangles grouped into
 * connected patches, plus checks on horizontal slices for fine strokes and
 * for how much material is left around a hole (a key ring's hanging hole).
 */
import type { ManifoldToplevel } from 'manifold-3d';
import type { MeshLike, PartAnalysis } from './analysis';

export type IssueKind = 'overhang' | 'bridge' | 'thin' | 'narrow' | 'ring' | 'overlap';

export interface Issue {
  kind: IssueKind;
  /** Index into the build's parts. */
  part: number;
  center: [number, number, number];
  min: [number, number, number];
  max: [number, number, number];
  /** mm²: patch area (overhang, bridge, thin) or stroke area (narrow). */
  area: number;
  /** mm: thinnest wall (thin), stroke width (narrow) or material left beside the hole (ring); mm³ shared (overlap). */
  size?: number;
  /** overlap: the other part. */
  other?: number;
}

export interface FeatureOptions {
  /** Strokes narrower than this (mm) are flagged. */
  minWall: number;
  /** Least material (mm) between a hanging hole and the nearest edge. */
  minRing: number;
}

/** Patches smaller than this (mm²) are specks: glyph tips, wedge edges. */
const MIN_PATCH = 4;
const MAX_PER_KIND = 12;
const MAX_SLICE_TRIS = 300_000;

/** Flagged triangles → connected patches (sharing a vertex), biggest first. */
export function patches(part: MeshLike, tris: Uint32Array, kind: IssueKind, partIndex: number, depth?: Float32Array): Issue[] {
  if (!tris.length) return [];
  const { positions: P, indices: I } = part;
  const parent = new Int32Array(tris.length).map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // Vertices by position too: patches split across a seam of duplicated vertices still join.
  const owner = new Map<string, number>();
  tris.forEach((t, k) => {
    for (let v = 0; v < 3; v++) {
      const vi = I[t * 3 + v] * 3;
      const key = `${Math.round(P[vi] * 1000)},${Math.round(P[vi + 1] * 1000)},${Math.round(P[vi + 2] * 1000)}`;
      const o = owner.get(key);
      if (o === undefined) owner.set(key, k);
      else parent[find(k)] = find(o);
    }
  });
  const groups = new Map<number, Issue>();
  tris.forEach((t, k) => {
    const root = find(k);
    let g = groups.get(root);
    if (!g) groups.set(root, (g = { kind, part: partIndex, center: [0, 0, 0], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], area: 0 }));
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    g.area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    for (const vi of [a, b, c])
      for (let ax = 0; ax < 3; ax++) {
        g.min[ax] = Math.min(g.min[ax], P[vi + ax]);
        g.max[ax] = Math.max(g.max[ax], P[vi + ax]);
      }
    if (depth) g.size = Math.min(g.size ?? Infinity, depth[k]);
  });
  return [...groups.values()]
    .filter((g) => g.area >= MIN_PATCH)
    .sort((p, q) => q.area - p.area)
    .slice(0, MAX_PER_KIND)
    .map((g) => ({ ...g, center: [0, 1, 2].map((ax) => (g.min[ax] + g.max[ax]) / 2) as Issue['center'] }));
}

/** All patches of one build's analysis. */
export function markIssues(parts: MeshLike[], analysis: PartAnalysis[]): Issue[] {
  return parts.flatMap((p, i) => [
    ...patches(p, analysis[i].thin, 'thin', i, analysis[i].thinDepth),
    ...patches(p, analysis[i].overhang, 'overhang', i),
    ...patches(p, analysis[i].bridge, 'bridge', i),
  ]);
}

type Pt = [number, number];

/** Heights to slice a part at: the middle of each flat band between distinct vertex heights (at most 10). */
export function sliceLevels(P: Float32Array): number[] {
  const zs = new Set<number>();
  for (let i = 2; i < P.length; i += 3) zs.add(Math.round(P[i] * 100) / 100);
  const sorted = [...zs].sort((a, b) => a - b);
  let bands: number[] = [];
  for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] >= 0.15) bands.push((sorted[i] + sorted[i - 1]) / 2);
  if (bands.length > 10) bands = Array.from({ length: 10 }, (_, k) => bands[Math.round((k * (bands.length - 1)) / 9)]);
  return bands;
}

const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** Closest approach of two loops (vertex to edge both ways). */
function loopDist(a: Pt[], b: Pt[]): number {
  let d = Infinity;
  for (const [p, q] of [[a, b], [b, a]])
    for (const v of p) for (let i = 0, j = q.length - 1; i < q.length; j = i++) d = Math.min(d, segDist(v, q[j], q[i]));
  return d;
}
const loopArea = (p: Pt[]) => {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[i][1] - p[j][1]);
  return a / 2;
};
/** Even-odd point test. */
function pointIn(polys: Pt[][], x: number, y: number) {
  let inside = false;
  for (const p of polys)
    for (let i = 0, j = p.length - 1; i < p.length; j = i++)
      if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
  return inside;
}
const loopLength = (p: Pt[]) => p.reduce((n, v, i) => n + Math.hypot(v[0] - p[(i + 1) % p.length][0], v[1] - p[(i + 1) % p.length][1]), 0);

/**
 * Slice checks with Manifold: strokes narrower than minWall (what an opening
 * by minWall/2 removes), and round holes (≥ 2 mm, like a key ring's) with
 * less than minRing of material to the nearest other edge. Same-place finds
 * on several slices merge into one issue.
 */
export function featureIssues(M: ManifoldToplevel, parts: MeshLike[], opts: FeatureOptions): Issue[] {
  const found: Issue[] = [];
  // Huge meshes (lithophanes, scans): the triangle checks are enough, keep analysis quick.
  if (parts.reduce((n, p) => n + p.indices.length / 3, 0) > MAX_SLICE_TRIS) return [];
  // Every part's slices first: a hole only counts if nothing covers it at any height (a
  // letter's counter on a plate is not a hole through the object).
  const slices = parts.map((part) => {
    try {
      const man = M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: part.positions, triVerts: part.indices }));
      return sliceLevels(part.positions).map((z) => ({ z, cs: man.slice(z) }));
    } catch {
      return []; // not a closed mesh: the triangle checks still apply
    }
  });
  const polysOf = slices.map((ls) => ls.map((l) => l.cs.toPolygons() as Pt[][]));
  const covered = (x: number, y: number) => polysOf.some((ls) => ls.some((polys) => pointIn(polys, x, y)));
  // A stroke exactly minWall wide passes.
  const r = opts.minWall / 2 - 0.01;
  slices.forEach((levels, pi) => {
    for (const { z, cs } of levels) {
      if (cs.isEmpty()) continue;
      // Narrow strokes: what doesn't survive shrinking by r and growing back.
      const narrow = cs.subtract(cs.offset(-r, 'Miter', 2).offset(r, 'Miter', 2));
      for (const piece of narrow.decompose()) {
        const area = piece.area();
        if (area < 0.3) continue;
        const polys = piece.toPolygons() as Pt[][];
        const per = polys.reduce((n, p) => n + loopLength(p), 0);
        const b = piece.bounds();
        found.push({ kind: 'narrow', part: pi, area, size: per ? (2 * area) / per : undefined, min: [b.min[0], b.min[1], z], max: [b.max[0], b.max[1], z], center: [0, 0, 0] });
      }
      // Hanging holes: round inner loops; material to the nearest other loop of the same piece.
      for (const comp of cs.decompose()) {
        const loops = comp.toPolygons() as Pt[][];
        loops.forEach((hole, k) => {
          const a = -loopArea(hole);
          if (a <= 0) return; // outer loop
          const per = loopLength(hole);
          if ((4 * Math.PI * a) / (per * per) < 0.75 || a < Math.PI) return; // not round, or under 2 mm across
          let d = Infinity;
          loops.forEach((other, j) => j !== k && (d = Math.min(d, loopDist(hole, other))));
          if (!(d < opts.minRing)) return;
          const xs = hole.map((p) => p[0]), ys = hole.map((p) => p[1]);
          if (covered((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)) return;
          found.push({ kind: 'ring', part: pi, area: a, size: d, min: [Math.min(...xs), Math.min(...ys), z], max: [Math.max(...xs), Math.max(...ys), z], center: [0, 0, 0] });
        });
      }
    }
  });
  // The same find on other slices (pieces on one slice are separate already): mostly the same footprint.
  const samePlace = (f: Issue, g: Issue) => {
    if (f.min[2] >= g.min[2] && f.min[2] <= g.max[2]) return false;
    const ov = [0, 1].map((ax) => Math.min(f.max[ax], g.max[ax]) - Math.max(f.min[ax], g.min[ax]));
    if (ov[0] < 0 || ov[1] < 0) return false;
    const ar = (i: Issue) => Math.max(1e-6, (i.max[0] - i.min[0]) * (i.max[1] - i.min[1]));
    return ov[0] * ov[1] >= 0.5 * Math.min(ar(f), ar(g));
  };
  const merged: Issue[] = [];
  for (const f of found) {
    const m = merged.find((g) => g.kind === f.kind && g.part === f.part && samePlace(f, g));
    if (!m) {
      merged.push({ ...f, min: [...f.min], max: [...f.max] });
      continue;
    }
    for (let ax = 0; ax < 3; ax++) {
      m.min[ax] = Math.min(m.min[ax], f.min[ax]);
      m.max[ax] = Math.max(m.max[ax], f.max[ax]);
    }
    m.area = Math.max(m.area, f.area);
    if (f.size !== undefined) m.size = Math.min(m.size ?? Infinity, f.size);
  }
  const out: Issue[] = merged.map((g) => ({ ...g, center: [0, 1, 2].map((ax) => (g.min[ax] + g.max[ax]) / 2) as Issue['center'] }));
  // Thinnest first; keep the list short.
  return [
    ...out.filter((g) => g.kind === 'ring').sort((p, q) => (p.size ?? 0) - (q.size ?? 0)).slice(0, MAX_PER_KIND),
    ...out.filter((g) => g.kind === 'narrow').sort((p, q) => q.area - p.area).slice(0, MAX_PER_KIND),
  ];
}

/**
 * Parts that share volume: a slicer can't tell which filament the shared part
 * gets, so colour by part goes wrong there. Touching (shared faces) is fine.
 */
export function overlapIssues(M: ManifoldToplevel, parts: MeshLike[]): Issue[] {
  if (parts.length < 2 || parts.length > 24) return [];
  const mans = parts.map((p) => {
    try {
      return M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: p.positions, triVerts: p.indices }));
    } catch {
      return null;
    }
  });
  const out: Issue[] = [];
  for (let i = 0; i < mans.length; i++)
    for (let j = i + 1; j < mans.length; j++) {
      const a = mans[i], b = mans[j];
      if (!a || !b) continue;
      const ba = a.boundingBox(), bb = b.boundingBox();
      if ([0, 1, 2].some((k) => ba.min[k] >= bb.max[k] || bb.min[k] >= ba.max[k])) continue;
      const both = a.intersect(b);
      const v = both.volume();
      if (v < 0.01) continue;
      const box = both.boundingBox();
      out.push({ kind: 'overlap', part: i, other: j, area: 0, size: v, min: [...box.min] as Issue['min'], max: [...box.max] as Issue['max'], center: [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2) as Issue['center'] });
    }
  return out.sort((p, q) => (q.size ?? 0) - (p.size ?? 0)).slice(0, MAX_PER_KIND);
}

/** The order problems are listed and walked in: what most needs fixing first. Bridges are notes, not listed. */
const ORDER: IssueKind[] = ['overlap', 'ring', 'thin', 'narrow', 'overhang'];
export function orderIssues(issues: Issue[]): Issue[] {
  return ORDER.flatMap((k) => issues.filter((i) => i.kind === k));
}

export const areaText = (mm2: number) => (mm2 >= 100 ? `${(mm2 / 100).toFixed(1)} cm²` : `${mm2.toFixed(0)} mm²`);

/** One line for a problem; `names` are the part names by index. */
export function issueText(it: Issue, names: string[]): string {
  const z = `Z ${it.center[2].toFixed(1)}`;
  switch (it.kind) {
    case 'ring':
      return `孔邊只剩 ${it.size?.toFixed(2)} mm（${z}）`;
    case 'thin':
      return `壁厚 ${it.size?.toFixed(2)} mm・${areaText(it.area)}`;
    case 'narrow':
      return `線條約 ${it.size?.toFixed(2)} mm 寬（${z}）`;
    case 'overhang':
      return `懸空 ${areaText(it.area)}（${z}）`;
    case 'bridge':
      return `架橋 ${areaText(it.area)}（${z}）`;
    case 'overlap':
      return `和「${names[it.other ?? 0] ?? '?'}」重疊 ${(it.size ?? 0).toFixed(1)} mm³`;
  }
}

/** Step through a list of `n` problems, wrapping round. */
export function stepIssue(at: number, by: 1 | -1, n: number): number {
  return n <= 0 ? 0 : (((at + by) % n) + n) % n;
}
