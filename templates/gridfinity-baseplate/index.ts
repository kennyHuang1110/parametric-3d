import { defineTemplate, p } from '@/lib/template';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';

/*
 * Gridfinity baseplate. Profile from gridfinity-rebuilt-openscad
 * (src/core/standard.scad, BASEPLATE_LIP), measured from the bottom of the
 * pocket: 45° 0.7, vertical 1.8, 45° 2.15 → 4.65 tall, 2.85 inset at the
 * bottom. Each pocket is a full 42 mm cell with 4 mm corner radius at the top.
 * Bins (foot bottom 35.6 wide) drop into the 36.3 mm pocket bottom.
 */
const GRID = 42;
const R_CELL = 4;
const LIP = [
  { z: 0, inset: 2.85 },
  { z: 0.7, inset: 2.15 },
  { z: 2.5, inset: 2.15 },
  { z: 4.65, inset: 0 },
];
const LIP_H = 4.65;
const MAGNET = { r: 3.25, depth: 2.4, offset: 13 };
const MAGNET_FLOOR = 3.4; // 2.4 hole + 1 mm under it
const CLEARANCE = 0.5; // per side, drawer mode
const GAP = 4; // spacing between split pieces in the preview

export default defineTemplate({
  id: 'gridfinity-baseplate',
  name: 'Gridfinity 底板',
  description: '放在抽屜或桌面的 42 mm 網格底板，收納盒放上去就固定。可依抽屜尺寸補邊，太大會自動切成能印的幾片。',
  params: {
    sizing: p.select({
      label: '尺寸依據', default: 'grid', group: '尺寸',
      options: [
        { value: 'grid', label: '格數' },
        { value: 'drawer', label: '抽屜內尺寸' },
      ],
    }),
    gridX: p.integer({ label: '寬（格）', min: 1, max: 15, default: 4, group: '尺寸', visibleIf: (v) => v.sizing === 'grid' }),
    gridY: p.integer({ label: '深（格）', min: 1, max: 15, default: 3, group: '尺寸', visibleIf: (v) => v.sizing === 'grid' }),
    drawerW: p.number({
      label: '抽屜寬', unit: 'mm', min: 43, max: 640, step: 1, default: 300, group: '尺寸',
      help: '量抽屜內側。放得下幾格就放幾格，剩下的平均補成兩側的實心邊（每邊留 0.5 mm 間隙）。',
      visibleIf: (v) => v.sizing === 'drawer',
    }),
    drawerD: p.number({
      label: '抽屜深', unit: 'mm', min: 43, max: 640, step: 1, default: 200, group: '尺寸',
      visibleIf: (v) => v.sizing === 'drawer',
    }),
    style: p.select({
      label: '樣式', default: 'thin', group: '結構',
      options: [
        { value: 'thin', label: '薄型（鏤空，省料）' },
        { value: 'magnets', label: '實心底＋磁鐵孔' },
      ],
      help: '磁鐵孔每格 4 個 Ø6.5 × 2.4 mm，對齊收納盒底部的磁鐵孔。薄型的格線邊緣依規格是尖的，壁厚檢查會標出來，切片照常能印。',
    }),
    maxCells: p.integer({
      label: '每片最多格數', min: 1, max: 10, default: 7, group: '分片',
      help: '超過就沿格線切成幾片，各自是獨立物件。A2L（330 × 320）可到 7 格，含補邊時可能要調小。',
    }),
    color: p.color({ label: '顏色', default: '#7a8594', group: '顏色' }),
  },

  build: ({ v, M }) => {
    const { Manifold } = M;
    const byDrawer = v.sizing === 'drawer';
    const usableW = v.drawerW - 2 * CLEARANCE;
    const usableD = v.drawerD - 2 * CLEARANCE;
    const gx = byDrawer ? Math.max(1, Math.floor(usableW / GRID)) : v.gridX;
    const gy = byDrawer ? Math.max(1, Math.floor(usableD / GRID)) : v.gridY;
    const marginX = byDrawer ? (usableW - gx * GRID) / 2 : 0;
    const marginY = byDrawer ? (usableD - gy * GRID) / 2 : 0;
    const W = gx * GRID + 2 * marginX;
    const D = gy * GRID + 2 * marginY;

    const floor = v.style === 'magnets' ? MAGNET_FLOOR : 0;
    const top = floor + LIP_H;

    const plate = stack(M, [
      { z: 0, w: W, d: D, r: R_CELL },
      { z: top, w: W, d: D, r: R_CELL },
    ]);

    const ring = (z: number, inset: number) => ({ z, w: GRID - 2 * inset, d: GRID - 2 * inset, r: R_CELL - inset });
    const pocket = stack(M, [
      // Thin plates are open underneath: the pocket runs through the bottom.
      ...(floor > 0 ? [] : [ring(-1, LIP[0].inset)]),
      ...LIP.map((s) => ring(floor + s.z, s.inset)),
      ring(top + 1, 0),
    ]);
    const cx = (i: number) => (i - (gx - 1) / 2) * GRID;
    const cy = (j: number) => (j - (gy - 1) / 2) * GRID;
    const cuts: Manifold[] = [];
    for (let i = 0; i < gx; i++) for (let j = 0; j < gy; j++) cuts.push(pocket.translate([cx(i), cy(j), 0]));

    if (floor > 0) {
      const hole = Manifold.cylinder(MAGNET.depth + 1, MAGNET.r, MAGNET.r, 48).translate([0, 0, floor - MAGNET.depth]);
      for (let i = 0; i < gx; i++) {
        for (let j = 0; j < gy; j++) {
          for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
            cuts.push(hole.translate([cx(i) + sx * MAGNET.offset, cy(j) + sy * MAGNET.offset, 0]));
          }
        }
      }
    }
    const solid = plate.subtract(Manifold.union(cuts));

    // Split along grid lines into at most maxCells × maxCells pieces, spread
    // as evenly as possible (10 cells → 5 + 5, not 7 + 3).
    const xs = splitLines(gx, v.maxCells, W / 2, (k) => -W / 2 + marginX + k * GRID);
    const ys = splitLines(gy, v.maxCells, D / 2, (k) => -D / 2 + marginY + k * GRID);
    if (xs.length === 2 && ys.length === 2) {
      return { parts: [{ name: '底板', color: v.color, solid }] };
    }
    const nx = xs.length - 1, ny = ys.length - 1;
    const parts = [];
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const box = Manifold.cube([xs[i + 1] - xs[i], ys[j + 1] - ys[j], top + 2]).translate([xs[i], ys[j], -1]);
        const piece = solid
          .intersect(box)
          .translate([(i - (nx - 1) / 2) * GAP, (j - (ny - 1) / 2) * GAP, 0]);
        const name = `底板 ${String.fromCharCode(65 + j)}${i + 1}`;
        parts.push({ name, color: v.color, solid: piece });
      }
    }
    return { parts };
  },
});

/**
 * Cut positions along one axis: the outer edges plus grid lines that split
 * `cells` into ceil(cells / max) nearly equal runs.
 */
function splitLines(cells: number, max: number, half: number, line: (k: number) => number): number[] {
  const n = Math.ceil(cells / max);
  const out = [-half - 1];
  for (let s = 1; s < n; s++) out.push(line(Math.round((cells * s) / n)));
  out.push(half + 1);
  return out;
}

type Ring = { z: number; w: number; d: number; r: number };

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

function stack(M: ManifoldToplevel, rings: Ring[]): Manifold {
  const segs: Manifold[] = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    if (rings[i + 1].z - rings[i].z < 1e-6) continue;
    segs.push(M.Manifold.hull([...ringPoints(rings[i]), ...ringPoints(rings[i + 1])]));
  }
  return M.Manifold.union(segs);
}
