import Module from '../../node_modules/manifold-3d/manifold.js';
import t, { makePuzzle } from '../../templates/cube-puzzle/index.ts';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const text = (str, { size }) => str ? M.CrossSection.square([str.length * size * 0.9, size * 0.8], true) : M.CrossSection.square([0, 0]);
const SIZES = { easy: [5, 7], medium: [4, 5], hard: [3, 4] };
// 1) generator over many seeds
for (const n of [3, 4, 5]) for (const d of ['easy', 'medium', 'hard']) {
  let fails = 0, cnt = [], t0 = performance.now();
  for (let seed = 1; seed <= 200; seed++) {
    const p = makePuzzle(n, ...SIZES[d], seed);
    if (!p.ok) fails++;
    cnt.push(p.pieces.length);
    const tot = p.pieces.reduce((a, q) => a + q.length, 0);
    if (tot !== n ** 3) console.log('COVER BUG', n, d, seed);
  }
  console.log(n, d, 'fails', fails, 'pieces', Math.min(...cnt), '-', Math.max(...cnt), ((performance.now() - t0) / 200).toFixed(1), 'ms/gen');
}
// 2) geometry checks
const cases = JSON.parse(process.argv[2] ?? '[{}]');
for (const ex of cases) {
  const v = { ...defaultValues(t.params), ...ex };
  let t0 = performance.now();
  const solved = t.build({ v: { ...v, layout: 'solved', box: false }, M, text, images: {} }).parts.map((p) => p.solid);
  const printed = t.build({ v, M, text, images: {} }).parts;
  const ms = (performance.now() - t0).toFixed(0);
  const s = v.unit, N = v.n;
  let overlap = 0;
  for (let i = 0; i < solved.length; i++) for (let j = i + 1; j < solved.length; j++) overlap += solved[i].intersect(solved[j]).volume();
  const vol = solved.reduce((a, m) => a + m.volume(), 0);
  // support check on printed pieces: each layer's footprint within the layer below
  let worst = 0, multi = 0;
  for (const p of printed.filter((p) => p.name !== '收納盒')) {
    const m = p.solid; const b = m.boundingBox();
    if (Math.abs(b.min[2]) > 1e-6) console.log('NOT ON BED', p.name, b.min[2]);
    if (m.decompose().length !== 1) multi++;
    const layers = Math.round((b.max[2] - b.min[2] + 2 * v.fit) / s);
    for (let k = 1; k < layers; k++) {
      const slab = (z) => m.trimByPlane([0, 0, 1], z).trimByPlane([0, 0, -1], -(z + 0.5)).project();
      const up = slab(k * s + 0.2), down = slab(k * s - 0.8);
      worst = Math.max(worst, up.subtract(down.offset(0.01)).area());
    }
  }
  const box = printed.find((p) => p.name === '收納盒');
  let boxHit = 0;
  for (const p of printed) if (p !== box && box) boxHit += p.solid.intersect(box.solid).volume();
  const bb = M.Manifold.union(printed.map((p) => p.solid)).boundingBox();
  console.log(JSON.stringify(ex), ms, 'ms; pieces', solved.length, 'overlap', overlap.toFixed(4), 'fill', (vol / (N * s) ** 3 * 100).toFixed(1) + '%', 'unsupported area', worst.toFixed(3), 'multi-body', multi, 'boxHit', boxHit.toFixed(3), 'bed', (bb.max[0] - bb.min[0]).toFixed(0) + 'x' + (bb.max[1] - bb.min[1]).toFixed(0));
}
