import Module from '../../node_modules/manifold-3d/manifold.js';
import t, { makeMaze } from '../../templates/maze-box/index.ts';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const text = (str, { size }) => str ? M.CrossSection.square([str.length * size * 0.9, size * 0.8], true) : M.CrossSection.square([0, 0]);
const PITCH = { easy: 11, medium: 8.5, hard: 7 };
const ex = JSON.parse(process.argv[2] ?? '{}');
const v = { ...defaultValues(t.params), ...ex };
let t0 = performance.now();
const [can, printed] = t.build({ v, M, text, images: {} }).parts.map((p) => p.solid);
console.log(JSON.stringify(ex), 'build', (performance.now() - t0).toFixed(0), 'ms', 'can', can.status(), can.decompose().length, 'pcs', 'sleeve', printed.status(), printed.decompose().length, 'pcs', 'tris', can.numTri() + printed.numTri());
// Undo the print layout.
const R = v.diameter / 2, outerR = R + 0.35 + 2.4;
const pb = printed.boundingBox();
const top = pb.max[2] - pb.min[2] + 6.2; // RIM + sleeveH
const sleeve = printed.translate([-(2 * outerR + 8), 0, -top]).rotate([180, 0, 0]);
// Maze replica.
const C = 2 * Math.PI * R, half = Math.max(3, Math.floor(C / 2 / PITCH[v.difficulty])), pitch = C / 2 / half;
const rows = Math.max(2, Math.floor((v.height - 3 - 2 - 2) / 7) + 1);
const mz = makeMaze(half, rows, v.seed);
console.log('grid', half, 'x2 cols,', rows, 'rows; start col', mz.start, 'exit col', mz.exit, 'path steps', mz.steps);
const ov = (dA, dz) => can.intersect(sleeve.rotate([0, 0, dA]).translate([0, 0, dz])).volume();
console.log('closed overlap', ov(0, 0).toFixed(3));
// Path: BFS parents from start to exit.
const key = (c, r) => r * half + c, prev = new Map([[key(mz.start, 0), null]]), q = [[mz.start, 0]];
while (q.length) {
  const [c, r] = q.shift();
  const L = (c + half - 1) % half;
  for (const [nc, nr, open] of [[(c + 1) % half, r, mz.right[r][c]], [L, r, mz.right[r][L]], [c, r + 1, r + 1 < rows && mz.up[r][c]], [c, r - 1, r > 0 && mz.up[r - 1][c]]]) {
    if (open && !prev.has(key(nc, nr))) { prev.set(key(nc, nr), [c, r]); q.push([nc, nr]); }
  }
}
const path = [];
for (let cur = [mz.exit, rows - 1]; cur; cur = prev.get(key(...cur))) path.unshift(cur);
// Walk it. Angle in degrees per column step; sleeve angle offset accumulates.
const degPer = (pitch / R) * 180 / Math.PI;
let A = 0, Z = 0, worst = 0;
t0 = performance.now();
for (let i = 1; i < path.length; i++) {
  const [c0, r0] = path[i - 1], [c1, r1] = path[i];
  let dA = 0, dz = 0;
  if (r1 !== r0) dz = (r1 - r0) * 7; else dA = ((c1 - c0 + half + 1) % half === 0 ? -1 : 1) * degPer;
  for (const f of [0.25, 0.5, 0.75, 1]) worst = Math.max(worst, ov(A + dA * f, Z + dz * f));
  A += dA; Z += dz;
}
// Then out through the exit to the top.
for (const extra of [3, 6, 10]) worst = Math.max(worst, ov(A, Z + extra));
console.log('walked', path.length - 1, 'steps, worst overlap', worst.toFixed(3), 'mm3,', (performance.now() - t0).toFixed(0), 'ms');
// Cheating: straight up from the start (through a wall unless the maze opens there).
console.log('start has up passage?', mz.up[0][mz.start], '| straight up 7mm overlap', ov(0, 7).toFixed(2), '| turn one cell from start overlap', ov(degPer, 0).toFixed(2), ov(-degPer, 0).toFixed(2), 'passages R/L', mz.right[0][mz.start], mz.right[0][(mz.start + half - 1) % half]);
const chk = (dA, dz) => { const x = can.intersect(sleeve.rotate([0, 0, dA]).translate([0, 0, dz])); return `${x.volume().toFixed(2)}(${x.status()})`; };
console.log('midpoints from start: up 3.5 ->', chk(0, 3.5), '| right half-cell ->', chk(degPer / 2, 0), '| left half-cell ->', chk(-degPer / 2, 0), '| down 2 ->', chk(0, -2));
console.log('sleeve status', sleeve.status(), 'vol', sleeve.volume().toFixed(0), '| left full-cell again', chk(-degPer, 0));
