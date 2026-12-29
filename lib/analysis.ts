/**
 * Printability checks on triangle meshes (mm, Z-up, already resting on z = 0).
 * Pure functions: run in the geometry worker, testable in Node.
 */

export interface CheckOptions {
  /** Faces steeper than this from vertical (degrees) count as overhangs. */
  overhangDeg: number;
  /** Walls thinner than this (mm) are flagged. */
  minWall: number;
  /** Least material (mm) left beside a hanging hole. */
  minRing?: number;
  /**
   * The parts are layers of one solid that meet on shared faces (colour bands):
   * a wall is measured through the neighbouring part, so a thin band lying on
   * the band below is not reported as a thin wall.
   */
  joined?: boolean;
}

export interface MeshLike {
  positions: Float32Array;
  indices: Uint32Array;
}

export interface PartAnalysis {
  /** Triangle indices of unsupported sloped overhang faces (may need support). */
  overhang: Uint32Array;
  /** Unsupported flat ceilings (within 3° of horizontal): slicers bridge these. */
  bridge: Uint32Array;
  /** Triangle indices of faces whose wall is thinner than minWall. */
  thin: Uint32Array;
  /** Wall thickness at each triangle of `thin` (same order). */
  thinDepth: Float32Array;
  overhangArea: number;
  bridgeArea: number;
  thinArea: number;
  /** Thinnest wall found below minWall, or null when none is. */
  minThickness: number | null;
}

/* ---------- BVH over triangles ---------- */

interface Bvh {
  P: Float32Array;
  I: Uint32Array;
  /** Per node: minX minY minZ maxX maxY maxZ. */
  bounds: Float32Array;
  /** Per node: leaf → first index into `order`; inner → right child. */
  a: Uint32Array;
  /** Per node: leaf → triangle count; inner → 0 (left child is node + 1). */
  count: Uint32Array;
  order: Uint32Array;
}

const LEAF = 4;

export function buildBvh({ positions: P, indices: I }: MeshLike): Bvh {
  const n = I.length / 3;
  const tb = new Float32Array(n * 6); // triangle bounds
  const cen = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    for (let ax = 0; ax < 3; ax++) {
      const a = P[I[t * 3] * 3 + ax], b = P[I[t * 3 + 1] * 3 + ax], c = P[I[t * 3 + 2] * 3 + ax];
      tb[t * 6 + ax] = Math.min(a, b, c);
      tb[t * 6 + 3 + ax] = Math.max(a, b, c);
      cen[t * 3 + ax] = (a + b + c) / 3;
    }
  }
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;

  // Median splits leave leaves of 2–4 triangles; at most n leaves → under 2n nodes.
  const maxNodes = Math.max(1, 2 * n);
  const bounds = new Float32Array(maxNodes * 6);
  const a = new Uint32Array(maxNodes);
  const count = new Uint32Array(maxNodes);
  let nodes = 0;

  const build = (lo: number, hi: number): number => {
    const node = nodes++;
    const b = node * 6;
    bounds.fill(Infinity, b, b + 3);
    bounds.fill(-Infinity, b + 3, b + 6);
    const cmin = [Infinity, Infinity, Infinity];
    const cmax = [-Infinity, -Infinity, -Infinity];
    for (let i = lo; i < hi; i++) {
      const t = order[i];
      for (let ax = 0; ax < 3; ax++) {
        bounds[b + ax] = Math.min(bounds[b + ax], tb[t * 6 + ax]);
        bounds[b + 3 + ax] = Math.max(bounds[b + 3 + ax], tb[t * 6 + 3 + ax]);
        cmin[ax] = Math.min(cmin[ax], cen[t * 3 + ax]);
        cmax[ax] = Math.max(cmax[ax], cen[t * 3 + ax]);
      }
    }
    if (hi - lo <= LEAF) {
      a[node] = lo;
      count[node] = hi - lo;
      return node;
    }
    let axis = 0;
    if (cmax[1] - cmin[1] > cmax[axis] - cmin[axis]) axis = 1;
    if (cmax[2] - cmin[2] > cmax[axis] - cmin[axis]) axis = 2;
    const sub = Array.from(order.subarray(lo, hi)).sort((p, q) => cen[p * 3 + axis] - cen[q * 3 + axis]);
    order.set(sub, lo);
    const mid = (lo + hi) >> 1;
    build(lo, mid); // left child is node + 1
    a[node] = build(mid, hi);
    count[node] = 0;
    return node;
  };
  if (n > 0) build(0, n);
  return { P, I, bounds, a, count, order };
}

/** Distance along the ray to the nearest triangle hit in [tMin, tMax], or Infinity. */
export function raycast(
  bvh: Bvh,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  tMin: number, tMax: number,
  skip: number,
): number {
  const { P, I, bounds, a, count, order } = bvh;
  if (order.length === 0) return Infinity;
  const O = [ox, oy, oz], D = [dx, dy, dz], INV = [1 / dx, 1 / dy, 1 / dz];
  let best = tMax;
  let hit = false;
  const stack = [0];
  while (stack.length) {
    const node = stack.pop()!;
    const b = node * 6;
    // Slab test; a zero direction component only needs the origin inside that slab.
    let t0 = tMin, t1 = best, miss = false;
    for (let ax = 0; ax < 3 && !miss; ax++) {
      const lo = bounds[b + ax], hi = bounds[b + 3 + ax];
      if (D[ax] === 0) {
        miss = O[ax] < lo || O[ax] > hi;
        continue;
      }
      let u = (lo - O[ax]) * INV[ax], v = (hi - O[ax]) * INV[ax];
      if (u > v) [u, v] = [v, u];
      if (u > t0) t0 = u;
      if (v < t1) t1 = v;
    }
    if (miss) continue;
    if (t0 > t1) continue;

    if (count[node] === 0) {
      stack.push(a[node], node + 1);
      continue;
    }
    for (let k = a[node]; k < a[node] + count[node]; k++) {
      const t = order[k];
      if (t === skip) continue;
      const p0 = I[t * 3] * 3, p1 = I[t * 3 + 1] * 3, p2 = I[t * 3 + 2] * 3;
      // Möller–Trumbore, two-sided.
      const e1x = P[p1] - P[p0], e1y = P[p1 + 1] - P[p0 + 1], e1z = P[p1 + 2] - P[p0 + 2];
      const e2x = P[p2] - P[p0], e2y = P[p2 + 1] - P[p0 + 1], e2z = P[p2 + 2] - P[p0 + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const sx = ox - P[p0], sy = oy - P[p0 + 1], sz = oz - P[p0 + 2];
      const bu = (sx * px + sy * py + sz * pz) * inv;
      if (bu < -1e-7 || bu > 1 + 1e-7) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const bv = (dx * qx + dy * qy + dz * qz) * inv;
      if (bv < -1e-7 || bu + bv > 1 + 1e-7) continue;
      const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (d >= tMin && d <= best) {
        best = d;
        hit = true;
      }
    }
  }
  return hit ? best : Infinity;
}

/* ---------- Checks ---------- */

const EPS = 1e-4;
/** A downward face this close above another surface (or the bed) is supported. */
const CONTACT = 0.05;
/** Faces pointing down within 3° of straight down are flat ceilings (bridges). */
/** Faces of two joined parts within this distance (mm) are the same face. */
const JOIN = 0.005;
const BRIDGE_NZ = Math.cos((3 * Math.PI) / 180);

export function analyzeParts(parts: MeshLike[], opts: CheckOptions): PartAnalysis[] {
  const bvhs = parts.map(buildBvh);
  // 0.1° of slack: faces designed at exactly the limit (45° teardrop roofs,
  // countersinks) pass even when float32 rounding tips them over.
  const sinLimit = Math.sin(((opts.overhangDeg + 0.1) * Math.PI) / 180);

  return parts.map(({ positions: P, indices: I }, pi) => {
    const overhang: number[] = [];
    const bridge: number[] = [];
    let bridgeArea = 0;
    const thin: number[] = [];
    const thinDepth: number[] = [];
    let overhangArea = 0;
    let thinArea = 0;
    let minThickness = Infinity;

    for (let t = 0; t < I.length / 3; t++) {
      const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-12) continue;
      const area = len / 2;
      nx /= len; ny /= len; nz /= len;
      const cx = (P[a] + P[b] + P[c]) / 3, cy = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, cz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;

      // Overhang: facing down more steeply than the limit, and not resting on
      // the bed or on another surface (e.g. raised text sitting on a plate).
      if (-nz > sinLimit && Math.max(P[a + 2], P[b + 2], P[c + 2]) > CONTACT) {
        const supported = bvhs.some((bvh, j) =>
          raycast(bvh, cx, cy, cz, 0, 0, -1, j === pi ? EPS : -CONTACT, CONTACT, j === pi ? t : -1) < Infinity,
        );
        if (supported) {
          // resting on something: fine
        } else if (-nz > BRIDGE_NZ) {
          bridge.push(t);
          bridgeArea += area;
        } else {
          overhang.push(t);
          overhangArea += area;
        }
      }

      // Wall thickness: shoot inward (against the outward normal) and see how
      // soon the ray leaves the solid again. A wall exactly at minWall passes.
      const d = raycast(bvhs[pi], cx - nx * EPS, cy - ny * EPS, cz - nz * EPS, -nx, -ny, -nz, EPS, opts.minWall - 2 * EPS, t);
      // Joined parts: a face lying on another part's face is inside the solid, and a wall that ends on one
      // carries on into that part. Either way this part alone does not give the wall's thickness.
      const touches = (at: number) => bvhs.some((bvh, j) => j !== pi && raycast(bvh, cx, cy, cz, -nx, -ny, -nz, at - JOIN, at + JOIN, -1) < Infinity);
      if (d < Infinity && !(opts.joined && (touches(0) || touches(d + EPS)))) {
        thin.push(t);
        thinDepth.push(d + EPS);
        thinArea += area;
        minThickness = Math.min(minThickness, d + EPS);
      }
    }

    return {
      overhang: Uint32Array.from(overhang),
      bridge: Uint32Array.from(bridge),
      bridgeArea,
      thin: Uint32Array.from(thin),
      thinDepth: Float32Array.from(thinDepth),
      overhangArea,
      thinArea,
      minThickness: Number.isFinite(minThickness) ? minThickness : null,
    };
  });
}
