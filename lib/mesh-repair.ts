/*
 * Turn an imported triangle soup into a printable Manifold.
 *
 * 1. Exact: weld, let Manifold merge open edges, and accept the result if it
 *    is a closed solid (flipping it if it was inside out).
 * 2. Rebuild: otherwise voxelise it and take a level set. The surface is
 *    marked on a voxel grid and thickened a voxel so small holes close, the
 *    outside is flood-filled from the border, and everything it can't reach
 *    is inside. Overlapping shells and inner faces merge for free. Detail
 *    below the voxel size is lost; holes wider than a few voxels let the
 *    flood in.
 */
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { RawMesh } from './template';

/** Taubin smoothing passes on the rebuilt surface. */
const SMOOTH_PASSES = 2;
/** Voxel grid cap for the rebuild (see rebuild). */
const MAX_CELLS = 16e6;

export type RepairMode = 'auto' | 'rebuild';

export interface RepairResult {
  solid: Manifold;
  /** How it was made, for the panel. */
  method: 'exact' | 'rebuilt';
}

export function repairMesh(M: ManifoldToplevel, raw: RawMesh, mode: RepairMode, voxels: number): RepairResult {
  if (mode === 'auto') {
    const exact = tryExact(M, raw);
    if (exact) return { solid: exact, method: 'exact' };
  }
  return { solid: rebuild(M, raw, voxels), method: 'rebuilt' };
}

function tryExact(M: ManifoldToplevel, raw: RawMesh): Manifold | null {
  const attempt = (tri: Uint32Array) => {
    try {
      const mesh = new M.Mesh({ numProp: 3, vertProperties: raw.positions, triVerts: tri });
      mesh.merge();
      const m = M.Manifold.ofMesh(mesh);
      return m.status() === 'NoError' && !m.isEmpty() ? m : null;
    } catch {
      return null;
    }
  };
  const m0 = attempt(raw.indices);
  if (!m0) return null;
  const m = unionShells(M, m0);
  if (m.volume() > 0) return m;
  // Inside out: reverse every triangle.
  const flipped = raw.indices.slice();
  for (let i = 0; i < flipped.length; i += 3) [flipped[i + 1], flipped[i + 2]] = [flipped[i + 2], flipped[i + 1]];
  const f = attempt(flipped);
  return f && f.volume() > 0 ? unionShells(M, f) : null;
}

/**
 * Separate closed shells that overlap (common in models glued from parts)
 * count their shared space twice; union them. Shells inside out (cavities)
 * are left alone.
 */
function unionShells(M: ManifoldToplevel, m: Manifold) {
  const pieces = m.decompose();
  if (pieces.length < 2 || pieces.some((p) => p.volume() <= 0)) return m;
  return M.Manifold.union(pieces);
}

/** Voxelise, flood-fill the inside, then a level set of the signed distance. */
export function rebuild(M: ManifoldToplevel, raw: RawMesh, voxels: number): Manifold {
  const P = raw.positions, I = raw.indices;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], P[i + k]);
      hi[k] = Math.max(hi[k], P[i + k]);
    }
  const maxDim = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  if (!(maxDim > 0)) throw new Error('模型沒有體積');
  const pad = 10; // room for the widest closing
  // A chunky model at full detail (340³ ≈ 39 M cells) peaked near 2.5 GB with
  // the mesh it makes; past MAX_CELLS the voxels coarsen (long models keep full detail).
  const cells = (vx: number) => [0, 1, 2].reduce((p, k) => p * (Math.max(1, Math.ceil(((hi[k] - lo[k]) * vx) / maxDim)) + 2 * pad), 1);
  let vox = voxels;
  while (vox > 40 && cells(vox) > MAX_CELLS) vox *= 0.97;
  const h = maxDim / vox;
  const n = [0, 1, 2].map((k) => Math.max(1, Math.ceil((hi[k] - lo[k]) / h)) + 2 * pad);
  const o = [0, 1, 2].map((k) => lo[k] - pad * h); // grid origin; voxel centre i → o + (i + 0.5) h
  const [nx, ny, nz] = n;
  const N = nx * ny * nz;
  const at = (x: number, y: number, z: number) => (z * ny + y) * nx + x;

  // 1. Voxels the surface passes through: sample every triangle at under
  //    half a voxel spacing.
  const wall = new Uint8Array(N);
  for (let t = 0; t < I.length; t += 3) {
    const A = I[t] * 3, B = I[t + 1] * 3, C = I[t + 2] * 3;
    const e = Math.max(
      Math.hypot(P[B] - P[A], P[B + 1] - P[A + 1], P[B + 2] - P[A + 2]),
      Math.hypot(P[C] - P[A], P[C + 1] - P[A + 1], P[C + 2] - P[A + 2]),
      Math.hypot(P[C] - P[B], P[C + 1] - P[B + 1], P[C + 2] - P[B + 2]),
    );
    const steps = Math.max(1, Math.ceil(e / (0.5 * h)));
    for (let a = 0; a <= steps; a++)
      for (let b = 0; a + b <= steps; b++) {
        const s = a / steps, r = b / steps;
        const x = Math.floor((P[A] + s * (P[B] - P[A]) + r * (P[C] - P[A]) - o[0]) / h);
        const y = Math.floor((P[A + 1] + s * (P[B + 1] - P[A + 1]) + r * (P[C + 1] - P[A + 1]) - o[1]) / h);
        const z = Math.floor((P[A + 2] + s * (P[B + 2] - P[A + 2]) + r * (P[C + 2] - P[A + 2]) - o[2]) / h);
        if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz) wall[at(x, y, z)] = 1;
      }
  }
  // 2-4. Thicken the wall by r voxels, flood the outside from the border,
  //      call the rest inside and shrink it back by r. Holes up to about 2r
  //      voxels close. Start small and widen while that encloses clearly
  //      more (a hole let the flood in); stop once it no longer does.
  const inside = (() => {
    const queue = new Int32Array(N); // shared by every flood, freed after
    let best = floodInside(wall, nx, ny, nz, 1, queue);
    for (const r of [2, 3, 5, 8]) {
      if (r + 2 > pad) break;
      const next = floodInside(wall, nx, ny, nz, r, queue);
      if (next.count < best.count * 1.1) break;
      best = next;
    }
    return best.inside;
  })();

  // 5. Signed distance near the surface: exact distance to the nearest
  //    triangle, sign from the flood (inside / outside). Right at the
  //    boundary the flood is only good to a voxel, so there the side of the
  //    nearest triangle decides, if the mesh's normals agree with the flood
  //    overall. Away from the surface the field is just ±CAP.
  const CAP = 1.5; // voxels; only the sign matters further out
  const field = new Float32Array(N);
  for (let i = 0; i < N; i++) field[i] = inside[i] ? CAP : -CAP;
  const sz = nx * ny;
  const edge = new Uint8Array(N); // inside/outside differs from a neighbour
  for (let i = 0; i < N; i++) {
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / sz);
    if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) continue;
    const v = inside[i];
    if (inside[i - 1] !== v || inside[i + 1] !== v || inside[i - nx] !== v || inside[i + nx] !== v || inside[i - sz] !== v || inside[i + sz] !== v) edge[i] = 1;
  }
  let band = edge;
  band = grow(band, nx, ny, nz);

  // Triangles binned into cells of BIN voxels, each grown by the band reach.
  const BIN = 2;
  const bx = Math.ceil(nx / BIN), by = Math.ceil(ny / BIN), bz = Math.ceil(nz / BIN);
  const reach = (CAP + 1) * h;
  const cellRange = (t: number) => {
    const A = I[t] * 3, B = I[t + 1] * 3, C = I[t + 2] * 3;
    const r = [0, 1, 2].map((k) => {
      const mn = Math.min(P[A + k], P[B + k], P[C + k]) - reach, mx = Math.max(P[A + k], P[B + k], P[C + k]) + reach;
      const lim = [bx, by, bz][k] - 1;
      return [Math.max(0, Math.floor((mn - o[k]) / h / BIN)), Math.min(lim, Math.floor((mx - o[k]) / h / BIN))];
    });
    return r;
  };
  const count = new Uint32Array(bx * by * bz + 1);
  for (let t = 0; t < I.length; t += 3) {
    const [[x0, x1], [y0, y1], [z0, z1]] = cellRange(t);
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) count[(z * by + y) * bx + x + 1]++;
  }
  for (let i = 0; i < bx * by * bz; i++) count[i + 1] += count[i];
  const cellTris = new Uint32Array(count[bx * by * bz]);
  const fillAt = count.slice(0, bx * by * bz);
  for (let t = 0; t < I.length; t += 3) {
    const [[x0, x1], [y0, y1], [z0, z1]] = cellRange(t);
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cellTris[fillAt[(z * by + y) * bx + x]++] = t;
  }

  // Only the band near the surface needs distances: store them per band cell.
  let nb = 0;
  for (let i = 0; i < N; i++) nb += band[i];
  const cellsOf = new Int32Array(nb);
  for (let i = 0, k = 0; i < N; i++) if (band[i]) cellsOf[k++] = i;
  const q = [0, 0, 0];
  const near = new Float32Array(nb).fill(-1); // distance in voxels, -1 = not computed
  const side = new Int8Array(nb); // +1 in front of the nearest triangle's face
  for (let k = 0; k < nb; k++) {
    const i = cellsOf[k];
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / sz);
    const px = o[0] + (x + 0.5) * h, py = o[1] + (y + 0.5) * h, pz = o[2] + (z + 0.5) * h;
    const cell = (Math.floor(z / BIN) * by + Math.floor(y / BIN)) * bx + Math.floor(x / BIN);
    let best = Infinity, bestT = -1, bq0 = 0, bq1 = 0, bq2 = 0;
    for (let j = count[cell]; j < count[cell + 1]; j++) {
      const t = cellTris[j];
      const d2 = closestOnTriangle(P, I[t] * 3, I[t + 1] * 3, I[t + 2] * 3, px, py, pz, q);
      if (d2 < best) {
        best = d2;
        bestT = t;
        bq0 = q[0];
        bq1 = q[1];
        bq2 = q[2];
      }
    }
    if (bestT < 0) continue;
    near[k] = Math.sqrt(best) / h;
    const A = I[bestT] * 3, B = I[bestT + 1] * 3, C = I[bestT + 2] * 3;
    const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2];
    const vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2];
    const dot = (px - bq0) * (uy * vz - uz * vy) + (py - bq1) * (uz * vx - ux * vz) + (pz - bq2) * (ux * vy - uy * vx);
    side[k] = dot > 0 ? 1 : dot < 0 ? -1 : 0;
  }
  // Do the normals point outward? Vote where the flood is trustworthy.
  let agree = 0, disagree = 0;
  for (let k = 0; k < nb; k++) {
    if (near[k] < 0.9 || !side[k]) continue;
    if ((side[k] < 0) === (inside[cellsOf[k]] === 1)) agree++;
    else disagree++;
  }
  const orient = disagree > agree ? -1 : 1;
  for (let k = 0; k < nb; k++) {
    if (near[k] < 0) continue;
    const i = cellsOf[k];
    let s = inside[i] ? 1 : -1;
    if (edge[i] && near[k] < 0.9 && side[k]) s = -side[k] * orient;
    field[i] = s * Math.min(CAP, near[k]);
  }

  const sample = (x: number, y: number, z: number) => {
    // Trilinear between voxel centres; outside the grid is outside.
    const fx = (x - o[0]) / h - 0.5, fy = (y - o[1]) / h - 0.5, fz = (z - o[2]) / h - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
    const tx = fx - x0, ty = fy - y0, tz = fz - z0;
    let s = 0;
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const X = x0 + dx, Y = y0 + dy, Z = z0 + dz;
          const val = X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz ? -CAP : field[at(X, Y, Z)];
          s += val * (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
        }
    return s;
  };
  // The closing padding isn't needed here: model bounds plus two voxels.
  const bounds = { min: lo.map((v) => v - 2 * h), max: hi.map((v) => v + 2 * h) } as never;
  const m = M.Manifold.levelSet((p) => sample(p[0], p[1], p[2]), bounds, h);
  const mb = m.isEmpty() ? null : m.boundingBox();
  if (!mb || Math.min(mb.max[0] - mb.min[0], mb.max[1] - mb.min[1], mb.max[2] - mb.min[2]) < 3 * h) {
    throw new Error('重建後幾乎沒有厚度：模型可能只是一層面，沒有包成實體');
  }
  return smooth(M, m, SMOOTH_PASSES);
}

/**
 * Taubin smoothing (alternating shrink / inflate steps) to take out the voxel
 * ripples without shrinking the model. Topology is unchanged.
 */
function smooth(M: ManifoldToplevel, m: Manifold, passes: number) {
  const g = m.getMesh();
  const np = g.numProp, nv = g.vertProperties.length / np;
  const pos = new Float64Array(nv * 3);
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = g.vertProperties[i * np + k];
  // Neighbour lists (CSR) from triangle edges; each edge appears in two triangles.
  const tri = g.triVerts;
  const deg = new Uint32Array(nv + 1);
  for (let t = 0; t < tri.length; t += 3) for (let c = 0; c < 3; c++) deg[tri[t + c] + 1] += 2;
  for (let i = 0; i < nv; i++) deg[i + 1] += deg[i];
  const nbr = new Uint32Array(deg[nv]);
  const fill = deg.slice(0, nv);
  for (let t = 0; t < tri.length; t += 3)
    for (let c = 0; c < 3; c++) {
      const a = tri[t + c], b = tri[t + ((c + 1) % 3)], d = tri[t + ((c + 2) % 3)];
      nbr[fill[a]++] = b;
      nbr[fill[a]++] = d;
    }
  const tmp = new Float64Array(nv * 3);
  const step = (lambda: number) => {
    for (let i = 0; i < nv; i++) {
      const s0 = deg[i], s1 = deg[i + 1], n = s1 - s0;
      let x = 0, y = 0, z = 0;
      for (let j = s0; j < s1; j++) {
        const q = nbr[j] * 3;
        x += pos[q];
        y += pos[q + 1];
        z += pos[q + 2];
      }
      const p = i * 3;
      tmp[p] = pos[p] + lambda * (x / n - pos[p]);
      tmp[p + 1] = pos[p + 1] + lambda * (y / n - pos[p + 1]);
      tmp[p + 2] = pos[p + 2] + lambda * (z / n - pos[p + 2]);
    }
    pos.set(tmp);
  };
  for (let k = 0; k < passes; k++) {
    step(0.5);
    step(-0.53);
  }
  const vert = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) vert[i] = pos[i];
  const out = M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: vert, triVerts: tri.slice() }));
  return out.status() === 'NoError' && !out.isEmpty() ? out : m;
}

function floodInside(wall0: Uint8Array, nx: number, ny: number, nz: number, r: number, queue: Int32Array) {
  const N = nx * ny * nz, sz = nx * ny;
  let wall = wall0;
  for (let k = 0; k < r; k++) wall = grow(wall, nx, ny, nz);
  const outside = new Uint8Array(N);
  let qh = 0, qt = 0;
  const seed = (i: number) => {
    if (!wall[i] && !outside[i]) {
      outside[i] = 1;
      queue[qt++] = i;
    }
  };
  for (let i = 0; i < N; i++) {
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / sz);
    if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) seed(i);
  }
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / sz);
    if (x > 0) seed(i - 1);
    if (x < nx - 1) seed(i + 1);
    if (y > 0) seed(i - nx);
    if (y < ny - 1) seed(i + nx);
    if (z > 0) seed(i - sz);
    if (z < nz - 1) seed(i + sz);
  }
  let inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) inside[i] = outside[i] ? 0 : 1;
  for (let k = 0; k < r; k++) inside = shrink(inside, nx, ny, nz);
  let count = 0;
  for (let i = 0; i < N; i++) count += inside[i];
  return { inside, count };
}

/** 6-neighbour dilation. */
function grow(v: Uint8Array, nx: number, ny: number, nz: number) {
  const out = v.slice();
  const sz = nx * ny;
  for (let i = 0; i < v.length; i++) {
    if (!v[i]) continue;
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / sz);
    if (x > 0) out[i - 1] = 1;
    if (x < nx - 1) out[i + 1] = 1;
    if (y > 0) out[i - nx] = 1;
    if (y < ny - 1) out[i + nx] = 1;
    if (z > 0) out[i - sz] = 1;
    if (z < nz - 1) out[i + sz] = 1;
  }
  return out;
}

/** 6-neighbour erosion (the grid border counts as empty). */
function shrink(v: Uint8Array, nx: number, ny: number, nz: number) {
  const out = new Uint8Array(v.length);
  const sz = nx * ny;
  for (let i = 0; i < v.length; i++) {
    if (!v[i]) continue;
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / sz);
    if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) continue;
    if (v[i - 1] && v[i + 1] && v[i - nx] && v[i + nx] && v[i - sz] && v[i + sz]) out[i] = 1;
  }
  return out;
}

/**
 * Closest point on triangle ABC (offsets into P) to p, written into out;
 * returns the squared distance. Ericson, Real-Time Collision Detection 5.1.5.
 */
function closestOnTriangle(P: Float32Array, A: number, B: number, C: number, px: number, py: number, pz: number, out: number[]) {
  const ax = P[A], ay = P[A + 1], az = P[A + 2];
  const abx = P[B] - ax, aby = P[B + 1] - ay, abz = P[B + 2] - az;
  const acx = P[C] - ax, acy = P[C + 1] - ay, acz = P[C + 2] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let u: number, w: number; // out = A + u·AB + w·AC
  if (d1 <= 0 && d2 <= 0) (u = 0), (w = 0);
  else {
    const bpx = px - P[B], bpy = py - P[B + 1], bpz = pz - P[B + 2];
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    const cpx = px - P[C], cpy = py - P[C + 1], cpz = pz - P[C + 2];
    const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
    const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) (u = 1), (w = 0);
    else if (d6 >= 0 && d5 <= d6) (u = 0), (w = 1);
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) (u = d1 / (d1 - d3)), (w = 0);
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) (u = 0), (w = d2 / (d2 - d6));
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const t = (d4 - d3) / (d4 - d3 + (d5 - d6));
      u = 1 - t;
      w = t;
    } else {
      const den = 1 / (va + vb + vc);
      u = vb * den;
      w = vc * den;
    }
  }
  out[0] = ax + u * abx + w * acx;
  out[1] = ay + u * aby + w * acy;
  out[2] = az + u * abz + w * acz;
  const dx = px - out[0], dy = py - out[1], dz = pz - out[2];
  return dx * dx + dy * dy + dz * dz;
}

/** Drop loose crumbs: pieces under `frac` of the largest piece's volume. */
export function dropCrumbs(M: ManifoldToplevel, m: Manifold, frac: number) {
  const pieces = m.decompose();
  if (pieces.length < 2) return { solid: m, dropped: 0 };
  const vols = pieces.map((p) => p.volume());
  const big = Math.max(...vols);
  const keep = pieces.filter((_, i) => vols[i] >= big * frac);
  return { solid: M.Manifold.compose(keep), dropped: pieces.length - keep.length };
}
