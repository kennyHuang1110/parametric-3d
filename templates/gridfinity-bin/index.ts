import { defineTemplate, p } from '@/lib/template';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';

/*
 * Gridfinity-compatible bin. Dimensions follow the community spec as written
 * down in gridfinity-rebuilt-openscad (src/core/standard.scad):
 *   grid 42 mm, bin 0.5 mm smaller per side (41.5 per unit), corner radius 3.75
 *   foot profile from the bottom: 45° 0.8, vertical 1.8, 45° 2.15 (4.75 tall)
 *   height 7 mm × units, measured from the bottom, base included, lip excluded
 *   stacking lip on top: 45° 0.7, vertical 1.8, 45° 1.9 (4.4 nominal)
 *   magnet holes Ø6.5 × 2.4 deep, 13 mm from the cell centre on both axes
 */
const GRID = 42;
const GAP = 0.5;
const R_OUT = 3.75;
const FOOT = [
  { z: 0, inset: 2.95 },
  { z: 0.8, inset: 2.15 },
  { z: 2.6, inset: 2.15 },
  { z: 4.75, inset: 0 },
];
const FLOOR = 7; // interior floor = top of the 7 mm base unit
const LIP_DEPTH = 2.6; // how far the lip reaches in from the outer wall
const LIP_TOP_WALL = 0.6; // flat top instead of a knife edge (see build)
const MAGNET = { r: 3.25, depth: 2.4, offset: 13 };

export default defineTemplate({
  id: 'gridfinity-bin',
  name: 'Gridfinity 收納盒',
  description: '相容 Gridfinity 規格（42 mm 網格、7 mm 高度單位）的收納盒，可疊放、可分格、可加磁鐵孔。',
  params: {
    gridX: p.integer({ label: '寬（格）', min: 1, max: 6, default: 2, group: '尺寸', help: '每格 42 mm。' }),
    gridY: p.integer({ label: '深（格）', min: 1, max: 6, default: 1, group: '尺寸' }),
    units: p.integer({
      label: '高（單位）', min: 2, max: 15, default: 3, group: '尺寸',
      help: '每單位 7 mm，含底座、不含堆疊唇緣。原版常用 2、3、6。',
    }),
    lip: p.boolean({ label: '堆疊唇緣', default: true, group: '結構', help: '讓上面可以疊另一個收納盒（多 3.8 mm 高）。' }),
    wall: p.number({ label: '壁厚', unit: 'mm', min: 0.95, max: 2.4, step: 0.05, default: 1.2, group: '結構' }),
    solid: p.boolean({ label: '實心（不挖空）', default: false, group: '結構', help: '盒子到「高」為止是實心的，用來自己挖工具的形狀（自由設計的「照片收納槽」會用到）。' }),
    dividersX: { ...p.integer({ label: '橫向隔板', min: 0, max: 8, default: 0, group: '分格', help: '沿寬度方向平均分格。' }), visibleIf: (v) => v.solid !== true },
    dividersY: { ...p.integer({ label: '縱向隔板', min: 0, max: 8, default: 0, group: '分格' }), visibleIf: (v) => v.solid !== true },
    magnets: p.boolean({
      label: '磁鐵孔', default: false, group: '底部',
      help: '每格 4 個 Ø6.5 × 2.4 mm 孔，放 6 × 2 mm 磁鐵。孔頂是水平的，切片會用架橋處理。',
    }),
    color: p.color({ label: '顏色', default: '#5b8def', group: '顏色' }),
  },

  build: ({ v, M }) => {
    const { Manifold } = M;
    const W = GRID * v.gridX - GAP;
    const D = GRID * v.gridY - GAP;
    const H = 7 * v.units;
    const lipTop = H + (4.4 - LIP_TOP_WALL); // 45° top chamfer stops where the lip is still 0.6 wide

    // One foot per grid cell.
    const footShape = stack(M,
      FOOT.map((s) => ({ z: s.z, w: GRID - GAP - 2 * s.inset, d: GRID - GAP - 2 * s.inset, r: R_OUT - s.inset })),
    );
    const feet: Manifold[] = [];
    for (let i = 0; i < v.gridX; i++) {
      for (let j = 0; j < v.gridY; j++) {
        feet.push(footShape.translate([(i - (v.gridX - 1) / 2) * GRID, (j - (v.gridY - 1) / 2) * GRID, 0]));
      }
    }

    const top = v.lip ? lipTop : H;
    const outer = stack(M, [
      { z: FOOT[3].z, w: W, d: D, r: R_OUT },
      { z: top, w: W, d: D, r: R_OUT },
    ]);
    let solid = Manifold.union([...feet, outer]);

    // Cavity as a stack of insets from the outer wall.
    const inset = (z: number, d: number) => ({ z, w: W - 2 * d, d: D - 2 * d, r: Math.max(0.3, R_OUT - d) });
    const wall = v.wall;
    // Solid: filled up to H; only the lip's inside (above H) is cleared so another bin still stacks on it.
    const cavity = v.solid
      ? v.lip
        ? stack(M, [inset(H, LIP_DEPTH), inset(H + 0.7, 1.9), inset(H + 2.5, 1.9), inset(lipTop, LIP_TOP_WALL), inset(lipTop + 1, LIP_TOP_WALL)])
        : null
      : v.lip
      ? stack(M, [
          inset(FLOOR, wall),
          // 45° support so the lip isn't printed in mid-air over a thinner wall.
          inset(H - Math.max(0, LIP_DEPTH - wall), wall),
          inset(H, LIP_DEPTH),
          inset(H + 0.7, 1.9),
          inset(H + 2.5, 1.9),
          inset(lipTop, LIP_TOP_WALL),
          inset(lipTop + 1, LIP_TOP_WALL),
        ])
      : stack(M, [inset(FLOOR, wall), inset(H + 1, wall)]);
    if (cavity) solid = solid.subtract(cavity);

    // Dividers stop 1 mm under the rim: a bin stacked on top sinks its feet
    // about 0.35 mm below H.
    const dividers: Manifold[] = [];
    const divH = H - 1 - FLOOR + 0.01;
    const innerW = W - 2 * wall, innerD = D - 2 * wall;
    for (let k = 1; k <= v.dividersX; k++) {
      const x = -innerW / 2 + (innerW * k) / (v.dividersX + 1);
      dividers.push(Manifold.cube([1.2, D, divH]).translate([x - 0.6, -D / 2, FLOOR - 0.01]));
    }
    for (let k = 1; k <= v.dividersY; k++) {
      const y = -innerD / 2 + (innerD * k) / (v.dividersY + 1);
      dividers.push(Manifold.cube([W, 1.2, divH]).translate([-W / 2, y - 0.6, FLOOR - 0.01]));
    }
    if (dividers.length && !v.solid) solid = solid.add(Manifold.union(dividers).intersect(outer));

    if (v.magnets) {
      const hole = Manifold.cylinder(MAGNET.depth + 1, MAGNET.r, MAGNET.r, 48).translate([0, 0, -1]);
      const holes: Manifold[] = [];
      for (let i = 0; i < v.gridX; i++) {
        for (let j = 0; j < v.gridY; j++) {
          const cx = (i - (v.gridX - 1) / 2) * GRID, cy = (j - (v.gridY - 1) / 2) * GRID;
          for (const sx of [-1, 1]) for (const sy of [-1, 1]) holes.push(hole.translate([cx + sx * MAGNET.offset, cy + sy * MAGNET.offset, 0]));
        }
      }
      solid = solid.subtract(Manifold.union(holes));
    }

    return { parts: [{ name: '收納盒', color: v.color, solid }] };
  },
});

type Ring = { z: number; w: number; d: number; r: number };

/** Rounded rectangle outline at height z, as hull points. */
function ringPoints({ z, w, d, r }: Ring): [number, number, number][] {
  const pts: [number, number, number][] = [];
  const seg = 12;
  const corners: [number, number, number][] = [
    [w / 2 - r, d / 2 - r, 0],
    [-(w / 2 - r), d / 2 - r, 90],
    [-(w / 2 - r), -(d / 2 - r), 180],
    [w / 2 - r, -(d / 2 - r), 270],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let k = 0; k <= seg; k++) {
      const a = ((a0 + (90 * k) / seg) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a), z]);
    }
  }
  return pts;
}

/**
 * Solid through a sequence of rounded-rectangle outlines: each consecutive
 * pair is hulled (straight walls, 45° chamfers with matching corner radii).
 */
function stack(M: ManifoldToplevel, rings: Ring[]): Manifold {
  const segs: Manifold[] = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    if (rings[i + 1].z - rings[i].z < 1e-6) continue;
    segs.push(M.Manifold.hull([...ringPoints(rings[i]), ...ringPoints(rings[i + 1])]));
  }
  return M.Manifold.union(segs);
}
