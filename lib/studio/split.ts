import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';

/*
 * Splitting a part along a plane into two printable halves that locate on
 * each other: pins on the lower half with matching holes in the upper, or
 * magnet pockets in both. Pin positions come from the cut face, so they
 * follow when the parent's size changes.
 */
export type SplitJoin = 'none' | 'pins' | 'magnets';
export const SPLIT_JOIN_LABELS: Record<SplitJoin, string> = { none: '只切開', pins: '定位柱＋孔', magnets: '兩邊都留磁鐵槽' };

export interface SplitShape {
  kind: 'split';
  /** Cut plane normal; the plane passes through the body's position. */
  axis: 'x' | 'y' | 'z';
  join: SplitJoin;
  /** How many pins / magnets along the cut face. */
  count: number;
  pinD: number;
  /** Pin height above the cut (the hole in the other half is as deep, plus clearance). */
  pinH: number;
  /** Per-side clearance of the hole around the pin / magnet (mm). */
  clearance: number;
  magnetD: number;
  magnetH: number;
  /** Keep pins this far in from the face's edge (mm). */
  inset: number;
}

export const DEFAULT_SPLIT: SplitShape = { kind: 'split', axis: 'z', join: 'pins', count: 2, pinD: 3, pinH: 4, clearance: 0.15, magnetD: 6, magnetH: 2, inset: 4 };

export interface SplitResult {
  lower: Manifold;
  upper: Manifold;
  /** Where the pins / magnets went (world, on the plane), for notes and tests. */
  spots: [number, number, number][];
  notes: string[];
}

const SEG = 48;

/** Rotate so that `axis` becomes +Z (and back). */
function toZ(M: ManifoldToplevel, m: Manifold, axis: SplitShape['axis'], back = false): Manifold {
  if (axis === 'z') return m;
  // x → z: rotate about Y by −90 (x axis to z); y → z: rotate about X by 90.
  const r: [number, number, number] = axis === 'x' ? [0, -90, 0] : [90, 0, 0];
  const inv: [number, number, number] = axis === 'x' ? [0, 90, 0] : [-90, 0, 0];
  return m.rotate(back ? inv : r);
}

/**
 * Split `part` by the plane through `at` (world) with normal along `axis`.
 * Returns the two halves with their locating features, or null when the plane misses the part.
 */
export function splitPart(M: ManifoldToplevel, part: Manifold, s: SplitShape, at: [number, number, number]): SplitResult | null {
  const { Manifold } = M;
  const axis = s.axis;
  const k = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  const bb = part.boundingBox();
  const z0 = at[k];
  if (z0 <= bb.min[k] + 1e-6 || z0 >= bb.max[k] - 1e-6) return null;
  // Work with the cut normal along Z: rotate the part, cut, then rotate back.
  const p = toZ(M, part, axis);
  const zc = toZ(M, Manifold.cube([1, 1, 1], true).translate(at), axis).boundingBox();
  const z = (zc.min[2] + zc.max[2]) / 2;
  let lower = p.trimByPlane([0, 0, -1], -z);
  let upper = p.trimByPlane([0, 0, 1], z);
  const notes: string[] = [];
  const spots: [number, number, number][] = [];
  if (s.join !== 'none' && s.count > 0) {
    // The cut face: the lower half's top; pins go along its longer side, inset from the edge.
    const face: CrossSection = p.slice(z);
    const inset = face.offset(-Math.max(0, s.inset), 'Round', 2, 16);
    const fb = inset.isEmpty() ? null : inset.bounds();
    if (!fb) notes.push('切面太小，放不下定位柱／磁鐵（縮小「離邊」或直徑）');
    else {
      const w = fb.max[0] - fb.min[0], h = fb.max[1] - fb.min[1];
      const along = w >= h ? 0 : 1;
      const n = Math.max(1, Math.round(s.count));
      const d = s.join === 'pins' ? s.pinD : s.magnetD;
      const r = d / 2;
      let placed = 0;
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0.5 : i / (n - 1);
        const cx = along === 0 ? fb.min[0] + t * w : (fb.min[0] + fb.max[0]) / 2;
        const cy = along === 1 ? fb.min[1] + t * h : (fb.min[1] + fb.max[1]) / 2;
        // Only where the whole feature sits on solid material.
        const foot = M.CrossSection.circle(r + s.clearance, 24).translate([cx, cy]);
        if (foot.subtract(face).area() > 1e-6) continue;
        placed++;
        const spotLocal = toZ(M, Manifold.cube([0.01, 0.01, 0.01], true).translate([cx, cy, z]), axis, true).boundingBox();
        spots.push([(spotLocal.min[0] + spotLocal.max[0]) / 2, (spotLocal.min[1] + spotLocal.max[1]) / 2, (spotLocal.min[2] + spotLocal.max[2]) / 2]);
        if (s.join === 'pins') {
          const H = Math.max(0.2, s.pinH);
          // Pin: rooted 1 mm into the lower half so it is one solid; hole in the upper with clearance all round.
          lower = lower.add(Manifold.cylinder(H + 1, r, r, SEG).translate([cx, cy, z - 1]));
          upper = upper.subtract(Manifold.cylinder(H + s.clearance + 1, r + s.clearance, r + s.clearance, SEG).translate([cx, cy, z - 1]));
        } else {
          const H = Math.max(0.2, s.magnetH);
          const pocket = (zz: number, dir: 1 | -1) => Manifold.cylinder(H + s.clearance + 1, r + s.clearance, r + s.clearance, SEG).translate([cx, cy, dir > 0 ? zz - 1 : zz - H - s.clearance]);
          upper = upper.subtract(pocket(z, 1));
          lower = lower.subtract(pocket(z, -1));
        }
      }
      if (placed < n) notes.push(`${n - placed} 個定位點落在切面外（切面有洞或太窄），已略過`);
    }
  }
  return { lower: toZ(M, lower, axis, true), upper: toZ(M, upper, axis, true), spots, notes };
}
