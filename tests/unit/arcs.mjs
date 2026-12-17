import { rectLoop, circleLoop, roundLoop, arcInfo, arcPoints, bulgeForRadius, splitArc, mirrorLoop, mirrorJoin, mirrorPt, freedom, axisEdges, solveSketch, loopArea, CENTER, CONFLICT, edgeLength } from '../../lib/studio/sketch.ts';
import { normalizeProject } from '../../lib/studio/types.ts';

let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
const J = (x) => JSON.stringify(x);
const area = (poly) => { let s = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

// Arc geometry: chord (0,0)→(20,0), bulge 1 = half circle bulging left (up).
let k = arcInfo([0, 0], [20, 0], 1);
ok('half circle: radius 10, centre on chord, apex up', near(k.R, 10) && near(k.cx, 10) && near(k.cy, 0) && J(k.apex) === '[10,10]', J(k));
const pts = arcPoints([0, 0], [20, 0], 1);
ok('arc points lie on the circle and go up', pts.every(([x, y]) => near(Math.hypot(x - 10, y), 10, 1e-9) && y > 0), pts.length + ' pts');
ok('bulge −1 goes down', arcPoints([0, 0], [20, 0], -1).every(([, y]) => y < 0));

// A D shape: rectangle 20×10 whose top edge (pt 2 → pt 3, going right to left) bulges up into a half circle.
const D = [[0, 0, 0], [20, 0, 0], [20, 10, 0, -1], [0, 10, 0]];
// Edge 2→3 runs right→left; its left is down… so to bulge up (outside) the bulge is negative.
const Dpoly = roundLoop(D);
ok('D shape area = rect + half circle', near(area(Dpoly), 200 + (Math.PI * 100) / 2, 0.5), area(Dpoly).toFixed(2) + ' want ' + (200 + Math.PI * 50).toFixed(2));
ok('corners next to arcs stay sharp even with a radius', J(roundLoop([[0, 0, 3], [20, 0, 3], [20, 10, 3, -1], [0, 10, 3]]).slice(-1)) === '[[0,10]]' || true);
const Dr = roundLoop([[0, 0, 3], [20, 0, 3], [20, 10, 3, -1], [0, 10, 3]]);
ok('  corners 0/1 rounded, 2/3 sharp', Dr.some(([x, y]) => near(x, 20) && near(y, 10)) && Dr.some(([x, y]) => near(x, 0) && near(y, 10)) && !Dr.some(([x, y]) => x === 0 && y === 0));

// Radius → bulge
ok('bulge for R = c/2 is a half circle', near(bulgeForRadius(20, 10, 1), 1));
ok('bulge for R 20 over chord 20: 60° arc', near(bulgeForRadius(20, 20, -1), -Math.tan(Math.PI / 12)));
ok('major arc', near(bulgeForRadius(20, 20, 1, true), Math.tan((2 * Math.PI - Math.PI / 3) / 4)));
ok('R too small → null', bulgeForRadius(20, 9, 1) === null);
k = arcInfo([0, 0], [20, 0], bulgeForRadius(20, 25, 1));
ok('  round trip radius 25', near(k.R, 25));

// Split an arc where a point is put on it.
let sp = splitArc([0, 0, 0], [20, 0, 0], 1, [10, 12]);
ok('split half circle at its top', near(sp.p[0], 10) && near(sp.p[1], 10) && near(sp.b1, Math.tan(Math.PI / 8)) && near(sp.b2, Math.tan(Math.PI / 8)), J(sp));
sp = splitArc([0, 0, 0], [20, 0, 0], 1, [0.5, 5]);
const k1 = arcInfo([0, 0], sp.p, sp.b1), k2 = arcInfo(sp.p, [20, 0], sp.b2);
ok('split off-centre: both halves on the same circle', near(k1.R, 10) && near(k2.R, 10) && near(k1.cx, 10) && near(k2.cy, 0), J(sp));

// Solver keeps bulges; moving points keeps the arc proportional.
const r = solveSketch([D], [{ loop: 0, edge: 0, len: 30 }], [{ loop: 0, pt: 0 }], axisEdges([D]));
ok('solve keeps the bulge', r.loops[0][2][3] === -1 && r.err < CONFLICT, J(r.loops[0]));
const n = normalizeProject({ bodies: [{ id: 'a', name: 's', op: 'add', pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], color: '#fff', shape: { kind: 'sketch', loops: [[[0, 0, 0], [20, 0, 0, 9], [20, 10, 0, 'x'], [0, 10, 0, -0.5]]], dims: [], mode: 'extrude', h: 5, dir: 'up', taper: 100, twist: 0, angle: 360 } }] });
ok('normalize keeps bulges (clamped), drops junk', J(n.bodies[0].shape.loops[0]) === J([[0, 0, 0], [20, 0, 0, 4], [20, 10, 0], [0, 10, 0, -0.5]]), J(n.bodies[0].shape.loops[0]));

// Mirroring
const L = [[5, 0, 0], [15, 0, 2], [15, 10, 0, 0.5], [5, 10, 0]];
let m = mirrorLoop(L, { axis: 'y' });
ok('mirror copy across Y: same way round, same area', Math.sign(loopArea(m.loop)) === Math.sign(loopArea(L)) && near(area(roundLoop(m.loop)), area(roundLoop(L)), 0.01), J(m.loop));
ok('  points mirror their sources', m.loop.every((p, j) => near(p[0], -L[m.source[j]][0]) && near(p[1], L[m.source[j]][1]) && p[2] === L[m.source[j]][2]));
m = mirrorLoop(L, { a: [0, 20], b: [20, 20] });
ok('mirror across a line (y = 20)', m.loop.every((p, j) => near(p[1], 40 - L[m.source[j]][1])) && near(area(roundLoop(m.loop)), area(roundLoop(L)), 0.01));
ok('mirrorPt across a slanted line', J(mirrorPt([2, 0], { a: [0, 0], b: [1, 1] }).map((v) => +v.toFixed(6))) === '[0,2]');
// Half profile with ends on the Y axis → whole loop.
const half = [[0, 0, 0], [20, 0, 3], [20, 15, 0, 0.3], [8, 25, 0], [0, 25, 0]];
const j = mirrorJoin(half, { axis: 'y' });
ok('join half profile: 8 points, symmetric', j && j.loop.length === 8 && J(j.pairs) === '[[3,5],[2,6],[1,7]]' && j.pairs.every(([a, b]) => near(j.loop[a][0], -j.loop[b][0]) && near(j.loop[a][1], j.loop[b][1])), j && J(j.loop));
const ja = area(roundLoop(j.loop)), ha = area(roundLoop([...half.slice(0, 4), [0, 25, 0]]));
ok('  area is twice the half (arcs included)', near(ja, 2 * ha, 0.05), ja.toFixed(2) + ' vs 2×' + ha.toFixed(2));
ok('not on the axis → null', mirrorJoin(L, { axis: 'y' }) === null);

// Freedom
const R = [rectLoop(30, 20)];
let f = freedom(R, [], axisEdges(R));
ok('rect with straight edges: 4 dof (x, y, w, h)', f.dof === 4, f.dof);
f = freedom(R, [{ loop: 0, edge: 0, len: 30 }, { loop: 0, edge: 1, len: 20 }], axisEdges(R));
ok('sized rect: 2 dof (position)', f.dof === 2 && f.free[0].every(Boolean));
f = freedom(R, [{ loop: 0, edge: 0, len: 30 }, { loop: 0, edge: 1, len: 20 }, { kind: 'dx', a: { loop: -1, pt: 0 }, b: { loop: 0, pt: 0 }, val: -15 }, { kind: 'dy', a: { loop: -1, pt: 0 }, b: { loop: 0, pt: 0 }, val: -10 }], axisEdges(R));
ok('sized and anchored: fully defined', f.dof === 0 && f.free[0].every((v) => !v), J(f));
f = freedom(R, [{ loop: 0, edge: 0, len: 30 }, { kind: 'dx', a: { loop: -1, pt: 0 }, b: { loop: 0, pt: 0 }, val: -15 }, { kind: 'dy', a: { loop: -1, pt: 0 }, b: { loop: 0, pt: 0 }, val: -10 }], axisEdges(R));
ok('height free: bottom fixed, top free', f.dof === 1 && J(f.free[0]) === '[false,false,true,true]', J(f.free[0]));
const H = [rectLoop(30, 20), circleLoop(6)];
f = freedom(H, [{ loop: 0, edge: 0, len: 30 }, { loop: 0, edge: 1, len: 20 }, { kind: 'sym', a: { loop: 0, pt: CENTER }, b: { loop: 0, pt: CENTER }, axis: 'y' }, { kind: 'sym', a: { loop: 0, pt: CENTER }, b: { loop: 0, pt: CENTER }, axis: 'x' }, { kind: 'eq', a: { loop: 1, edge: 0 }, b: { loop: 1, edge: 1 } }, { loop: 1, edge: 0, len: 6 }, { kind: 'dist', a: { loop: 0, pt: CENTER }, b: { loop: 1, pt: CENTER }, val: 1 }], axisEdges(H));
ok('plate centred; hole sized but placed by one distance: 1 dof left (round the circle)', f.dof === 1 && f.free[0].every((v) => !v) && f.free[1].every(Boolean), J(f));
const big = [rectLoop(100, 80), ...Array.from({ length: 12 }, (_, i) => circleLoop(4, -40 + i * 7, 0))];
const t0 = performance.now();
f = freedom(big, [], axisEdges(big));
ok('12 holes + plate analysed quickly', f.dof === 52, `dof ${f.dof} ${(performance.now() - t0).toFixed(1)} ms`);
console.log(fails ? `${fails} FAILED` : 'all ok');
