import type { Manifold, ManifoldToplevel } from 'manifold-3d';

/*
 * Standard hardware pockets: clearance holes, counterbores, countersinks,
 * hex-nut pockets, heat-set insert holes and magnet pockets, from size
 * tables. Nominal sizes and the printing compensation are kept apart:
 * `clearance` is added to every radius (per side) so a printed hole comes out
 * at the nominal size.
 *
 * Sources: clearance holes ISO 273 (fine / medium / coarse); socket head
 * caps ISO 4762 (dk, k = d); countersunk heads DIN 7991 / ISO 10642 (90°);
 * hex nuts ISO 4032 (s across flats, m thickness); heat-set inserts are the
 * common brass "M-size" inserts for 3D printing — brands differ, measure yours.
 */
export type MetricSize = 'M2' | 'M2.5' | 'M3' | 'M4' | 'M5' | 'M6' | 'M8';
export const METRIC_SIZES: MetricSize[] = ['M2', 'M2.5', 'M3', 'M4', 'M5', 'M6', 'M8'];

export interface SizeRow {
  /** Thread diameter. */
  d: number;
  /** ISO 273 clearance hole: fine, medium, coarse. */
  hole: [number, number, number];
  /** Socket head: diameter, height. */
  cap: [number, number];
  /** Countersunk head diameter (90°). */
  csk: number;
  /** Hex nut: across flats, thickness. */
  nut: [number, number];
  /** Heat-set insert: hole diameter, length. */
  insert: [number, number];
}

export const SIZES: Record<MetricSize, SizeRow> = {
  M2: { d: 2, hole: [2.2, 2.4, 2.6], cap: [3.8, 2], csk: 3.8, nut: [4, 1.6], insert: [3.2, 3] },
  'M2.5': { d: 2.5, hole: [2.7, 2.9, 3.1], cap: [4.5, 2.5], csk: 4.7, nut: [5, 2], insert: [3.7, 4] },
  M3: { d: 3, hole: [3.2, 3.4, 3.6], cap: [5.5, 3], csk: 6, nut: [5.5, 2.4], insert: [4, 4] },
  M4: { d: 4, hole: [4.3, 4.5, 4.8], cap: [7, 4], csk: 8, nut: [7, 3.2], insert: [5.6, 6] },
  M5: { d: 5, hole: [5.3, 5.5, 5.8], cap: [8.5, 5], csk: 10, nut: [8, 4.7], insert: [6.4, 7] },
  M6: { d: 6, hole: [6.4, 6.6, 7], cap: [10, 6], csk: 12, nut: [10, 5.2], insert: [8, 8] },
  M8: { d: 8, hole: [8.4, 9, 10], cap: [13, 8], csk: 16, nut: [13, 6.8], insert: [10, 10] },
};

export type FastenerType = 'through' | 'counterbore' | 'countersink' | 'nut' | 'insert' | 'magnet';
export const FASTENER_LABELS: Record<FastenerType, string> = {
  through: '通孔（螺絲穿過）',
  counterbore: '沉孔（內六角螺絲頭埋進去）',
  countersink: '錐形沉頭孔（平頭螺絲）',
  nut: '六角螺帽槽＋通孔',
  insert: '熱熔螺母孔',
  magnet: '磁鐵槽',
};
export type Fit = 'fine' | 'medium' | 'coarse';
export const FIT_LABELS: Record<Fit, string> = { fine: '緊（ISO 273 fine）', medium: '一般（medium）', coarse: '鬆（coarse）' };

/**
 * A hardware pocket. Its origin is the hole's mouth on the surface it is cut
 * into: the hole goes down (−Z) from z = 0, and heads / pockets open upward
 * through the surface. Place it with its position at the surface.
 */
export interface FastenerShape {
  kind: 'fastener';
  type: FastenerType;
  size: MetricSize;
  fit: Fit;
  /** Depth of the shaft hole below the surface (mm). */
  length: number;
  /** Extra depth for the head pocket / nut pocket beyond the table value (mm). */
  extra: number;
  /** Magnet diameter and thickness (magnet pockets only). */
  magnetD: number;
  magnetH: number;
  /** Per-side printing compensation added to every radius (mm). */
  clearance: number;
  /** Warn when less than this is left between the hole and the part's outside (mm; 0 = don't check). */
  wall: number;
}

export const DEFAULT_FASTENER: FastenerShape = { kind: 'fastener', type: 'through', size: 'M3', fit: 'medium', length: 20, extra: 0, magnetD: 6, magnetH: 2, clearance: 0.1, wall: 1.5 };

/** Radii at the mouth and of the shaft, after compensation (for the wall check and the preview). */
export function fastenerRadii(s: FastenerShape): { mouth: number; shaft: number } {
  const row = SIZES[s.size] ?? SIZES.M3;
  const c = s.clearance;
  const shaft = row.hole[s.fit === 'fine' ? 0 : s.fit === 'coarse' ? 2 : 1] / 2 + c;
  switch (s.type) {
    case 'through':
      return { mouth: shaft, shaft };
    case 'counterbore':
      return { mouth: row.cap[0] / 2 + c, shaft };
    case 'countersink':
      return { mouth: row.csk / 2 + c, shaft };
    case 'nut':
      // Across-corners radius of the hex pocket.
      return { mouth: (row.nut[0] / 2 + c) / Math.cos(Math.PI / 6), shaft };
    case 'insert':
      return { mouth: row.insert[0] / 2 + c, shaft: row.insert[0] / 2 + c };
    case 'magnet':
      return { mouth: s.magnetD / 2 + c, shaft: s.magnetD / 2 + c };
  }
}

const SEG = 48;

/** The pocket as a solid to cut away (local frame: mouth at z = 0, going down). */
export function fastenerSolid(M: ManifoldToplevel, s: FastenerShape): Manifold {
  const { Manifold } = M;
  const row = SIZES[s.size] ?? SIZES.M3;
  const c = Math.max(0, s.clearance);
  const r = fastenerRadii(s);
  const L = Math.max(0.1, s.length);
  const up = 1; // every pocket pokes 1 mm above the surface so the cut is clean
  const shaft = () => Manifold.cylinder(L + up, r.shaft, r.shaft, SEG).translate([0, 0, -L]);
  switch (s.type) {
    case 'through':
      return shaft();
    case 'counterbore': {
      const h = row.cap[1] + Math.max(0, s.extra);
      return shaft().add(Manifold.cylinder(h + up, r.mouth, r.mouth, SEG).translate([0, 0, -h]));
    }
    case 'countersink': {
      // 90° cone: depth = (head radius − shaft radius); the extra sinks it further as a cylinder.
      const depth = r.mouth - r.shaft;
      const cone = Manifold.cylinder(depth, r.shaft, r.mouth, SEG).translate([0, 0, -depth - Math.max(0, s.extra)]);
      let head = cone.add(Manifold.cylinder(Math.max(0, s.extra) + up, r.mouth, r.mouth, SEG).translate([0, 0, -Math.max(0, s.extra)]));
      head = head.add(shaft());
      return head;
    }
    case 'nut': {
      const h = row.nut[1] + 0.3 + Math.max(0, s.extra); // a little deeper than the nut
      const hex = Manifold.cylinder(h + up, r.mouth, r.mouth, 6).translate([0, 0, -h]);
      return shaft().add(hex);
    }
    case 'insert': {
      const h = row.insert[1] + Math.max(0, s.extra);
      // The insert hole, then a narrower pilot the rest of the length so a screw can pass.
      const pilot = Manifold.cylinder(L + up, row.d / 2 + c, row.d / 2 + c, SEG).translate([0, 0, -L]);
      return pilot.add(Manifold.cylinder(h + up, r.mouth, r.mouth, SEG).translate([0, 0, -h]));
    }
    case 'magnet': {
      const h = Math.max(0.2, s.magnetH) + Math.max(0, s.extra);
      return Manifold.cylinder(h + up, r.mouth, r.mouth, SEG).translate([0, 0, -h]);
    }
  }
}

/** One line of what the pocket is, for the inspector. */
export function fastenerSummary(s: FastenerShape): string {
  const row = SIZES[s.size] ?? SIZES.M3;
  const r = fastenerRadii(s);
  const mm = (x: number) => (Math.round(x * 100) / 100).toString();
  switch (s.type) {
    case 'through':
      return `${s.size} 通孔 Ø${mm(r.shaft * 2)}（表 ${mm(row.hole[s.fit === 'fine' ? 0 : s.fit === 'coarse' ? 2 : 1])} + 每邊 ${mm(s.clearance)}）`;
    case 'counterbore':
      return `${s.size} 沉孔 Ø${mm(r.mouth * 2)} 深 ${mm(row.cap[1] + s.extra)}，通孔 Ø${mm(r.shaft * 2)}`;
    case 'countersink':
      return `${s.size} 錐形沉頭 Ø${mm(r.mouth * 2)}（90°），通孔 Ø${mm(r.shaft * 2)}`;
    case 'nut':
      return `${s.size} 螺帽槽 對邊 ${mm(row.nut[0] + 2 * s.clearance)} 深 ${mm(row.nut[1] + 0.3 + s.extra)}，通孔 Ø${mm(r.shaft * 2)}`;
    case 'insert':
      return `${s.size} 熱熔螺母孔 Ø${mm(r.mouth * 2)} 深 ${mm(row.insert[1] + s.extra)}（品牌不同請量實物）`;
    case 'magnet':
      return `磁鐵槽 Ø${mm(r.mouth * 2)} 深 ${mm(s.magnetH + s.extra)}`;
  }
}
