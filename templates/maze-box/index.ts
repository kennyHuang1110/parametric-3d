import { defineTemplate, p } from '@/lib/template';
import type { Manifold } from 'manifold-3d';

/*
 * Cylindrical maze puzzle box. The inner can has a maze cut into its outside;
 * the sleeve (a cap that covers it) has two nubs on the inside of its rim that
 * ride in the maze. Closed, the nubs sit in the bottom row and the sleeve rim
 * rests on the can's grip flange; to open, turn and slide along the maze until
 * the nubs leave through the exit at the top.
 *
 * The maze is a random perfect maze on a cylinder grid (wraps around), built
 * for half the circumference and repeated, so both nubs (180° apart) follow
 * the same path. It's drawn flat, extruded and wrapped onto the cylinder.
 */
const DEPTH = 1.6; // groove depth
const GROOVE = 4; // groove width
const ROW = 7; // row pitch along the height
const NUB_CLEAR = 0.35; // nub smaller than the groove, per side
const FIT = 0.35; // radial gap between can and sleeve
const CAN_WALL = DEPTH + 1.6;
const SLEEVE_WALL = 2.4;
const FLOOR = 2;
const FLANGE = 6; // grip flange height
const START_Z = 3; // nub centre above the sleeve rim (= flange top) when closed

const PITCH: Record<string, number> = { easy: 11, medium: 8.5, hard: 7 };

export default defineTemplate({
  id: 'maze-box',
  name: '迷宮機關盒',
  description: '外筒內側有凸點、內筒外面刻迷宮，要轉著走出迷宮才打得開的禮物盒。每個種子碼是不同迷宮。',
  fonts: ['noto-sans-tc-bold'],
  params: {
    diameter: p.number({
      label: '內筒直徑', unit: 'mm', min: 40, max: 120, step: 1, default: 60, group: '尺寸',
      help: '刻迷宮的那個筒的外徑。外筒再大約 6 mm。',
    }),
    height: p.number({ label: '內筒高度', unit: 'mm', min: 35, max: 150, step: 1, default: 60, group: '尺寸', help: '不含底下的握把。' }),
    difficulty: p.select({
      label: '難度', default: 'medium', group: '迷宮',
      options: [
        { value: 'easy', label: '簡單（格子大、岔路少）' },
        { value: 'medium', label: '普通' },
        { value: 'hard', label: '困難（格子密、岔路多）' },
      ],
    }),
    seed: p.integer({ label: '迷宮編號', min: 1, max: 9999, default: 2026, group: '迷宮', help: '換一個數字就是另一個迷宮。' }),
    name: p.text({ label: '蓋上的字', default: '聖誕快樂', maxLength: 12, group: '外筒' }),
    fontSize: p.number({ label: '字級', unit: 'mm', min: 5, max: 30, step: 0.5, default: 10, group: '外筒', help: '太長會自動縮小。' }),
    canColor: p.color({ label: '內筒顏色', default: '#f5f0e1', group: '顏色' }),
    sleeveColor: p.color({ label: '外筒顏色', default: '#c0392b', group: '顏色' }),
  },

  build: ({ v, M, text }) => {
    const { Manifold, CrossSection } = M;
    const R = v.diameter / 2;
    const C = 2 * Math.PI * R;
    const half = Math.max(3, Math.floor(C / 2 / PITCH[v.difficulty]));
    const pitch = C / 2 / half; // exact, so the grid closes around the can
    const rows = Math.max(2, Math.floor((v.height - START_Z - GROOVE / 2 - 2) / ROW) + 1);
    const canTop = FLANGE + v.height;
    const z0 = FLANGE + START_Z; // bottom row centre

    const maze = makeMaze(half, rows, v.seed);
    const cellX = (c: number) => (c + 0.5) * pitch;
    const cellZ = (r: number) => z0 + r * ROW;

    // Groove pattern, flat: x along the circumference (at radius R), y = z.
    const rects: InstanceType<typeof CrossSection>[] = [];
    const rect = (x0: number, y0: number, x1: number, y1: number) =>
      rects.push(CrossSection.square([x1 - x0, y1 - y0]).translate([x0, y0]));
    const g = GROOVE / 2;
    for (let copy = 0; copy < 2; copy++) {
      const off = copy * (C / 2);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < half; c++) {
          const x = off + cellX(c), z = cellZ(r);
          rect(x - g, z - g, x + g, z + g);
          if (maze.right[r][c]) rect(x - g, z - g, x + pitch + g, z + g); // wraps past the seam
          if (r + 1 < rows && maze.up[r][c]) rect(x - g, z - g, x + g, z + ROW + g);
        }
      }
      const ex = off + cellX(maze.exit);
      rect(ex - g, cellZ(rows - 1) - g, ex + g, canTop + 1);
    }
    // Extrude radially (local z = depth into the wall), refine, wrap. The
    // pattern runs a little past one full turn (the passage across the seam),
    // and a wrapped solid must not overlap itself, so wrap it in two bands
    // that each cover less than a turn and cut them one after the other.
    const pattern = CrossSection.union(rects);
    const band = (x0: number, x1: number) => CrossSection.square([x1 - x0, canTop + 4]).translate([x0, -2]);
    const wrap = (cs: InstanceType<typeof CrossSection>) =>
      cs.extrude(DEPTH + 1).refineToLength(1.5).warp((p) => {
        const a = p[0] / R;
        const r = R - DEPTH + p[2];
        const z = p[1];
        p[0] = r * Math.cos(a);
        p[1] = r * Math.sin(a);
        p[2] = z;
      });
    const grooveBands = [
      wrap(pattern.intersect(band(-10, C * 0.55))),
      wrap(pattern.intersect(band(C * 0.5, C + pitch + 10))),
    ];

    // Inner can: flange with grip ridges, wall with the maze, gift cavity.
    const seg = 128;
    const knurl = (radius: number, n: number, bump: number) => {
      let cs = CrossSection.circle(radius, seg);
      const dots: InstanceType<typeof CrossSection>[] = [];
      for (let i = 0; i < n; i++) {
        const a = (2 * Math.PI * i) / n;
        dots.push(CrossSection.circle(bump, 16).translate([radius * Math.cos(a), radius * Math.sin(a)]));
      }
      cs = cs.add(CrossSection.union(dots));
      return cs;
    };
    const outerR = R + FIT + SLEEVE_WALL;
    const flange = knurl(outerR, 36, 1).extrude(FLANGE);
    let can = flange.add(Manifold.cylinder(canTop, R, R, seg));
    for (const g of grooveBands) can = can.subtract(g);
    can = can.subtract(Manifold.cylinder(canTop, R - CAN_WALL, R - CAN_WALL, seg).translate([0, 0, FLOOR]));

    // Sleeve, modelled in place (rim on the flange top), then flipped to print
    // ceiling-down.
    // Closed, the rim sits 0.2 mm above the flange (touching faces would
    // make the fit ambiguous) and the ceiling 0.4 mm above the can.
    const RIM = FLANGE + 0.2;
    const sleeveH = canTop - RIM + 0.4 + FLOOR; // inner height + ceiling
    let sleeve = knurl(outerR, 36, 1)
      .extrude(sleeveH)
      .subtract(Manifold.cylinder(sleeveH - FLOOR, R + FIT, R + FIT, seg))
      .translate([0, 0, RIM]);
    // Nubs: 45° wedges so they print without support (ceiling down) and
    // slide over the groove edges.
    const nw = GROOVE - 2 * NUB_CLEAR, reach = DEPTH - FIT + 0.05;
    const nub = Manifold.hull([
      Manifold.cube([0.01, nw, nw], true).translate([R + FIT + 0.3, 0, 0]),
      Manifold.cube([0.01, nw * 0.6, Math.max(0.6, nw - 2 * reach)], true).translate([R + FIT - reach, 0, 0]),
    ]);
    const startA = (cellX(maze.start) / R) * (180 / Math.PI);
    const nubs = Manifold.union([nub, nub.rotate([0, 0, 180])])
      .rotate([0, 0, startA])
      .translate([0, 0, z0]);
    sleeve = sleeve.add(nubs);

    // Name engraved into the sleeve top.
    let label = text(v.name, { size: v.fontSize });
    if (!label.isEmpty()) {
      const b = label.bounds();
      const avail = 2 * (outerR - 6) * 0.8;
      const s = Math.min(1, avail / (b.max[0] - b.min[0]), avail / (b.max[1] - b.min[1]));
      label = label.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]).scale([s, s]);
      const top = RIM + sleeveH;
      sleeve = sleeve.subtract(label.extrude(1.6).translate([0, 0, top - 0.6]));
    }

    // Print layout: can upright; sleeve flipped (ceiling on the bed) beside it.
    const top = RIM + sleeveH;
    // Rotate, not mirror: a mirror would flip the engraved text.
    const printed = sleeve.rotate([180, 0, 0]).translate([2 * outerR + 8, 0, top]);
    return {
      parts: [
        { name: '內筒（迷宮）', color: v.canColor, object: '內筒', solid: can },
        { name: '外筒', color: v.sleeveColor, object: '外筒', solid: printed },
      ],
    };
  },
});

/* ---------- maze ---------- */

/** Small seeded PRNG (mulberry32) so the same seed always gives the same maze. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Perfect maze on a cols × rows grid that wraps around horizontally.
 * right[r][c]: passage from (c, r) to (c+1 mod cols, r); up[r][c]: to (c, r+1).
 * exit: top-row column leading out; start: bottom-row cell farthest from it.
 */
export function makeMaze(cols: number, rows: number, seed: number) {
  const rand = rng(seed * 2654435761);
  const right = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
  const up = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
  const seen = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
  const stack: [number, number][] = [[Math.floor(rand() * cols), rows - 1]];
  seen[rows - 1][stack[0][0]] = true;
  while (stack.length) {
    const [c, r] = stack[stack.length - 1];
    const opts: [number, number, () => void][] = [];
    const L = (c + cols - 1) % cols, Rr = (c + 1) % cols;
    if (cols > 2 || c > 0) if (!seen[r][L]) opts.push([L, r, () => (right[r][L] = true)]);
    if (cols > 2 || c < cols - 1) if (!seen[r][Rr]) opts.push([Rr, r, () => (right[r][c] = true)]);
    if (r > 0 && !seen[r - 1][c]) opts.push([c, r - 1, () => (up[r - 1][c] = true)]);
    if (r + 1 < rows && !seen[r + 1][c]) opts.push([c, r + 1, () => (up[r][c] = true)]);
    if (!opts.length) {
      stack.pop();
      continue;
    }
    const [nc, nr, open] = opts[Math.floor(rand() * opts.length)];
    open();
    seen[nr][nc] = true;
    stack.push([nc, nr]);
  }
  const exit = Math.floor(rand() * cols);

  // BFS from the exit; start = farthest bottom-row cell.
  const dist = Array.from({ length: rows }, () => new Array<number>(cols).fill(-1));
  const q: [number, number][] = [[exit, rows - 1]];
  dist[rows - 1][exit] = 0;
  while (q.length) {
    const [c, r] = q.shift()!;
    const d = dist[r][c] + 1;
    const L = (c + cols - 1) % cols;
    const next: [number, number, boolean][] = [
      [(c + 1) % cols, r, right[r][c]],
      [L, r, right[r][L]],
      [c, r + 1, r + 1 < rows && up[r][c]],
      [c, r - 1, r > 0 && up[r - 1][c]],
    ];
    for (const [nc, nr, open] of next) {
      if (open && dist[nr][nc] < 0) {
        dist[nr][nc] = d;
        q.push([nc, nr]);
      }
    }
  }
  let start = 0;
  for (let c = 1; c < cols; c++) if (dist[0][c] > dist[0][start]) start = c;
  return { right, up, exit, start, steps: dist[0][start] };
}
