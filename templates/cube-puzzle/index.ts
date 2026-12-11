import { defineTemplate, p } from '@/lib/template';
import type { Manifold } from 'manifold-3d';

/*
 * 3D cube puzzle. An N×N×N cube is cut into random polycube pieces (same seed,
 * same puzzle). Every piece has a print orientation where each cube sits on
 * the bed or on another cube of the same piece, so nothing needs support.
 * The open-top box holds the solved cube; its top layer sticks out to grab.
 */
const WALL = 2.4;
const FLOOR = 2;
const BOX_CLEAR = 0.5; // between the cube and the box walls, per side
const GAP = 5; // between pieces on the bed

const SIZES: Record<string, [number, number]> = { easy: [5, 7], medium: [4, 5], hard: [3, 4] };

export default defineTemplate({
  id: 'cube-puzzle',
  name: '立體拼圖',
  description: '把立方體隨機切成幾塊的立體拼圖，每塊都免支撐，附刻名字的收納盒。每個編號是不同的切法。',
  fonts: ['noto-sans-tc-bold'],
  params: {
    n: p.integer({ label: '每邊格數', min: 3, max: 5, default: 3, group: '拼圖', help: '3 = 3×3×3 共 27 格。' }),
    unit: p.number({ label: '每格邊長', unit: 'mm', min: 10, max: 25, step: 0.5, default: 15, group: '拼圖' }),
    difficulty: p.select({
      label: '難度', default: 'medium', group: '拼圖',
      options: [
        { value: 'easy', label: '簡單（每塊 5–7 格，塊數少）' },
        { value: 'medium', label: '普通（每塊 4–5 格）' },
        { value: 'hard', label: '困難（每塊 3–4 格，塊數多）' },
      ],
    }),
    seed: p.integer({ label: '拼圖編號', min: 1, max: 9999, default: 2026, group: '拼圖', help: '換一個數字就是另一種切法。' }),
    fit: p.number({
      label: '間隙（每面）', unit: 'mm', min: 0.05, max: 0.4, step: 0.05, default: 0.15, group: '拼圖',
      help: '每塊每一面內縮多少。拼起來太緊就調大。',
    }),
    layout: p.select({
      label: '顯示', default: 'print', group: '拼圖',
      options: [
        { value: 'print', label: '列印擺放（匯出用這個）' },
        { value: 'solved', label: '拼好的樣子（預覽）' },
      ],
    }),
    box: p.boolean({ label: '收納盒', default: true, group: '收納盒' }),
    name: p.text({ label: '盒子正面的字', default: '聖誕快樂', maxLength: 12, group: '收納盒', visibleIf: (v) => v.box === true }),
    fontSize: p.number({
      label: '字級', unit: 'mm', min: 4, max: 20, step: 0.5, default: 10, group: '收納盒',
      help: '太長會自動縮小。', visibleIf: (v) => v.box === true,
    }),
    color1: p.color({ label: '顏色 1', default: '#c0392b', group: '顏色' }),
    color2: p.color({ label: '顏色 2', default: '#27ae60', group: '顏色' }),
    color3: p.color({ label: '顏色 3', default: '#f1c40f', group: '顏色' }),
    color4: p.color({ label: '顏色 4', default: '#2980b9', group: '顏色' }),
    boxColor: p.color({ label: '收納盒顏色', default: '#f5f0e1', group: '顏色' }),
  },

  build: ({ v, M, text }) => {
    const { Manifold } = M;
    const N = v.n, s = v.unit, c = v.fit;
    const [lo, hi] = SIZES[v.difficulty];
    const puzzle = makePuzzle(N, lo, hi, v.seed);
    const colors = [v.color1, v.color2, v.color3, v.color4];
    const pieceColor = colorPieces(N, puzzle.cells, puzzle.pieces.length);

    // A piece: its cubes, minus every other cube grown by the clearance, kept
    // inside the cube's outline shrunk by the clearance. Faces between two
    // cubes of the same piece stay solid.
    const full = (x: number, y: number, z: number, grow: number) =>
      Manifold.cube([s + 2 * grow, s + 2 * grow, s + 2 * grow]).translate([x * s - grow, y * s - grow, z * s - grow]);
    const outline = Manifold.cube([N * s - 2 * c, N * s - 2 * c, N * s - 2 * c]).translate([c, c, c]);
    const solids: Manifold[] = puzzle.pieces.map((cubes, i) => {
      const own = Manifold.union(cubes.map(([x, y, z]) => full(x, y, z, 0)));
      const others: Manifold[] = [];
      forEachCell(N, (x, y, z) => {
        if (puzzle.cells[idx(N, x, y, z)] !== i) others.push(full(x, y, z, c));
      });
      return own.intersect(outline).subtract(Manifold.union(others));
    });

    const parts: { name: string; color: string; object: string; solid: Manifold }[] = [];
    const names = puzzle.pieces.map((_, i) => `拼塊 ${i + 1}`);

    if (v.layout === 'solved') {
      solids.forEach((m, i) => parts.push({ name: names[i], color: colors[pieceColor[i]], object: names[i], solid: m }));
    } else {
      // Each piece in its print orientation, packed in rows.
      const placed = puzzle.pieces.map((_, i) => {
        const [rx, ry, rz] = puzzle.orient[i];
        const m = solids[i].rotate([rx, ry, rz]);
        const b = m.boundingBox();
        return m.translate([-b.min[0], -b.min[1], -b.min[2]]);
      });
      // Row width for a roughly square layout.
      let area = 0, widest = 0;
      for (const m of placed) {
        const b = m.boundingBox();
        area += (b.max[0] + GAP) * (b.max[1] + GAP);
        widest = Math.max(widest, b.max[0]);
      }
      const rowW = Math.max(widest, Math.sqrt(area) * 1.15);
      let x = 0, y = 0, rowD = 0;
      placed.forEach((m, i) => {
        const b = m.boundingBox();
        const w = b.max[0], d = b.max[1];
        if (x > 0 && x + w > rowW) {
          x = 0;
          y += rowD + GAP;
          rowD = 0;
        }
        parts.push({ name: names[i], color: colors[pieceColor[i]], object: names[i], solid: m.translate([x, y, 0]) });
        x += w + GAP;
        rowD = Math.max(rowD, d);
      });
    }

    if (v.box) {
      // Open-top box; one cube layer stays above the rim so it's easy to grab.
      const inner = N * s + 2 * BOX_CLEAR;
      const W = inner + 2 * WALL;
      const innerH = (N - 1) * s + s / 2;
      const H = FLOOR + innerH;
      let box = Manifold.cube([W, W, H]).subtract(Manifold.cube([inner, inner, H]).translate([WALL, WALL, FLOOR]));
      let label = text(v.name, { size: v.fontSize });
      if (!label.isEmpty()) {
        const b = label.bounds();
        const availW = W - 8, availH = H - 6;
        const k = Math.min(1, availW / (b.max[0] - b.min[0]), availH / (b.max[1] - b.min[1]));
        label = label.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]).scale([k, k]);
        // Engrave 0.6 mm into the front (−Y) wall, reading upright.
        const cut = label.extrude(2).rotate([90, 0, 0]).translate([W / 2, 0.6, H / 2]);
        box = box.subtract(cut);
      }
      // Beside the pieces (print) or around the solved cube's footprint, shifted aside (solved).
      let bx: number, by: number;
      if (v.layout === 'solved') {
        bx = N * s + 10;
        by = -WALL - BOX_CLEAR;
      } else {
        const all = Manifold.union(parts.map((pt) => pt.solid)).boundingBox();
        bx = all.max[0] + 8;
        by = 0;
      }
      parts.push({ name: '收納盒', color: v.boxColor, object: '收納盒', solid: box.translate([bx, by, 0]) });
    }
    return { parts };
  },
});

/* ---------- puzzle generation ---------- */

type Cell = [number, number, number];

const idx = (N: number, x: number, y: number, z: number) => (z * N + y) * N + x;

function forEachCell(N: number, f: (x: number, y: number, z: number) => void) {
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) f(x, y, z);
}

const DIRS: Cell[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** Small seeded PRNG (mulberry32). */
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

/** The 24 rotations of a cube, as Euler angles (deg) for Manifold.rotate. */
const ROTATIONS: Cell[] = (() => {
  const out: Cell[] = [];
  const seen = new Set<string>();
  for (const rx of [0, 90, 180, 270])
    for (const ry of [0, 90, 180, 270])
      for (const rz of [0, 90, 180, 270]) {
        const k = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((p) => rotPoint(p as Cell, [rx, ry, rz]).join(',')).join(';');
        if (!seen.has(k)) {
          seen.add(k);
          out.push([rx, ry, rz]);
        }
      }
  return out;
})();

/** Same convention as Manifold.rotate: X, then Y, then Z. Exact for multiples of 90°. */
function rotPoint([x, y, z]: Cell, [rx, ry, rz]: Cell): Cell {
  const cs = (d: number) => [Math.round(Math.cos((d * Math.PI) / 180)), Math.round(Math.sin((d * Math.PI) / 180))];
  let [c, s] = cs(rx);
  [y, z] = [c * y - s * z, s * y + c * z];
  [c, s] = cs(ry);
  [x, z] = [c * x + s * z, -s * x + c * z];
  [c, s] = cs(rz);
  [x, y] = [c * x - s * y, s * x + c * y];
  return [x, y, z];
}

/**
 * Best support-free orientation of a piece, or null if it has none: every
 * cube is on the bed or straight above another cube of the piece. Prefers
 * low pieces with a big footprint.
 */
function printOrientation(cubes: Cell[]): Cell | null {
  let best: Cell | null = null, bestScore = -Infinity;
  for (const r of ROTATIONS) {
    const pts = cubes.map((p) => rotPoint(p, r));
    const minZ = Math.min(...pts.map((p) => p[2]));
    const set = new Set(pts.map((p) => p.join(',')));
    if (!pts.every(([x, y, z]) => z === minZ || set.has(`${x},${y},${z - 1}`))) continue;
    const height = Math.max(...pts.map((p) => p[2])) - minZ;
    const base = pts.filter((p) => p[2] === minZ).length;
    const score = -height * 100 + base;
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

/**
 * Cut an N³ cube into pieces of lo..hi cubes, all printable without support.
 * Tries seeded attempts until one works (or returns the best near-miss).
 */
export function makePuzzle(N: number, lo: number, hi: number, seed: number) {
  const total = N * N * N;
  let fallback: ReturnType<typeof attempt> | null = null;
  for (let a = 0; a < 3000; a++) {
    const res = attempt(rng((seed * 2654435761 + a * 97) >>> 0));
    if (res.ok) return res;
    if (!fallback || res.bad < fallback.bad) fallback = res;
  }
  return fallback!;

  function attempt(rand: () => number) {
    const cells = new Array<number>(total).fill(-1);
    const free = (x: number, y: number, z: number) =>
      x >= 0 && y >= 0 && z >= 0 && x < N && y < N && z < N && cells[idx(N, x, y, z)] < 0;
    const freeNeighbours = ([x, y, z]: Cell) => DIRS.filter(([dx, dy, dz]) => free(x + dx, y + dy, z + dz)).length;
    const pieces: Cell[][] = [];
    for (;;) {
      // Start from the most cornered free cell, so few cells get stranded.
      let start: Cell | null = null, bestN = 99;
      forEachCell(N, (x, y, z) => {
        if (!free(x, y, z)) return;
        const n = freeNeighbours([x, y, z]) + rand() * 0.9;
        if (n < bestN) {
          bestN = n;
          start = [x, y, z];
        }
      });
      if (!start) break;
      const id = pieces.length;
      const target = lo + Math.floor(rand() * (hi - lo + 1));
      const piece: Cell[] = [start];
      cells[idx(N, ...(start as Cell))] = id;
      while (piece.length < target) {
        const frontier: Cell[] = [];
        for (const [x, y, z] of piece)
          for (const [dx, dy, dz] of DIRS) if (free(x + dx, y + dy, z + dz)) frontier.push([x + dx, y + dy, z + dz]);
        if (!frontier.length) break;
        const next = frontier[Math.floor(rand() * frontier.length)];
        cells[idx(N, ...next)] = id;
        piece.push(next);
      }
      pieces.push(piece);
    }
    // Fold pieces that came out too small into their smallest neighbour.
    for (let i = 0; i < pieces.length; i++) {
      if (pieces[i].length >= lo || !pieces[i].length) continue;
      let into = -1;
      for (const [x, y, z] of pieces[i])
        for (const [dx, dy, dz] of DIRS) {
          const X = x + dx, Y = y + dy, Z = z + dz;
          if (X < 0 || Y < 0 || Z < 0 || X >= N || Y >= N || Z >= N) continue;
          const j = cells[idx(N, X, Y, Z)];
          if (j !== i && pieces[j].length && (into < 0 || pieces[j].length < pieces[into].length)) into = j;
        }
      if (into < 0) continue;
      for (const p of pieces[i]) cells[idx(N, ...p)] = into;
      pieces[into].push(...pieces[i]);
      pieces[i] = [];
    }
    // Renumber without the emptied slots.
    const kept = pieces.filter((p) => p.length);
    kept.forEach((p, i) => p.forEach((q) => (cells[idx(N, ...q)] = i)));
    const orient = kept.map(printOrientation);
    let bad = 0;
    kept.forEach((p, i) => {
      if (p.length < Math.min(lo, 3) || p.length > hi + 1) bad++;
      if (!orient[i]) bad += 2;
    });
    if (kept.length < 3) bad += 3;
    return {
      ok: bad === 0,
      bad,
      cells,
      pieces: kept,
      // A piece with no clean orientation still gets printed flat-ish.
      orient: orient.map((o) => o ?? ([0, 0, 0] as Cell)),
    };
  }
}

/** Colour pieces with up to 4 colours so touching pieces differ where possible. */
function colorPieces(N: number, cells: number[], count: number) {
  const adj = Array.from({ length: count }, () => new Set<number>());
  forEachCell(N, (x, y, z) => {
    const a = cells[idx(N, x, y, z)];
    for (const [dx, dy, dz] of DIRS.filter((_, i) => i % 2 === 0)) {
      const X = x + dx, Y = y + dy, Z = z + dz;
      if (X >= N || Y >= N || Z >= N) continue;
      const b = cells[idx(N, X, Y, Z)];
      if (a !== b) {
        adj[a].add(b);
        adj[b].add(a);
      }
    }
  });
  const order = [...adj.keys()].sort((a, b) => adj[b].size - adj[a].size);
  const col = new Array<number>(count).fill(-1);
  const used = [0, 0, 0, 0];
  for (const i of order) {
    const taken = new Set([...adj[i]].map((j) => col[j]));
    const free = [0, 1, 2, 3].filter((k) => !taken.has(k));
    // Least used allowed colour; if all four touch, the least used one.
    const pool = free.length ? free : [0, 1, 2, 3];
    const k = pool.reduce((a, b) => (used[b] < used[a] ? b : a));
    col[i] = k;
    used[k]++;
  }
  return col;
}
