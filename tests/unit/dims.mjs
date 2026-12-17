import { rectLoop, lLoop, polygonLoop, solveSketch, axisEdges, edgeLength, dimsAfterInsert, dimsAfterDelete, dimsAfterLoopDelete } from '../../lib/studio/sketch.ts';
import { normalizeProject } from '../../lib/studio/types.ts';
let bad = 0;
const ok = (label, cond, extra = '') => { if (!cond) bad++; console.log((cond ? 'ok  ' : 'BAD ') + label, extra); };
const near = (a, b, t = 1e-3) => Math.abs(a - b) < t;
const fmt = (l) => JSON.stringify(l.map((p) => [p[0], p[1]]));
// 1. rectangle 30x20 at (-15,-10): set bottom edge to 40, pin its start
let L = [rectLoop(30, 20)];
let r = solveSketch(L, [{ loop: 0, edge: 0, len: 40 }], [{ loop: 0, pt: 0 }], axisEdges(L));
ok('rect width 30→40 stays rectangle', near(edgeLength(r.loops[0], 0), 40) && near(edgeLength(r.loops[0], 2), 40) && near(edgeLength(r.loops[0], 1), 20) && r.err < 1e-3, fmt(r.loops[0]));
ok('  start point did not move', r.loops[0][0][0] === -15 && r.loops[0][0][1] === -10);
// 2. then height to 35 with width locked
L = r.loops;
r = solveSketch(L, [{ loop: 0, edge: 0, len: 40 }, { loop: 0, edge: 1, len: 35 }], [{ loop: 0, pt: 1 }], axisEdges(L));
ok('height 20→35 keeps width 40', near(edgeLength(r.loops[0], 0), 40) && near(edgeLength(r.loops[0], 1), 35) && near(edgeLength(r.loops[0], 3), 35), fmt(r.loops[0]));
// 3. drag a corner of a rectangle with width+height locked: dragged corner pinned at new place, edges adjacent free
L = r.loops;
const dragged = L.map((lp) => lp.map((p) => [...p])); dragged[0][2] = [dragged[0][2][0] + 10, dragged[0][2][1] + 5, 0];
r = solveSketch(dragged, [{ loop: 0, edge: 0, len: 40 }, { loop: 0, edge: 1, len: 35 }], [{ loop: 0, pt: 2 }], axisEdges(L, { loop: 0, pt: 2 }));
ok('drag corner with dims: lengths held', near(edgeLength(r.loops[0], 0), 40, 0.01) && near(edgeLength(r.loops[0], 1), 35, 0.01) && r.err < 0.01, `err ${r.err.toExponential(1)} ${fmt(r.loops[0])}`);
// 4. conflicting: triangle sides 10, 10, 30 (impossible)
const T = [[[0, 0, 0], [10, 0, 0], [5, 8, 0]]];
r = solveSketch(T, [{ loop: 0, edge: 0, len: 10 }, { loop: 0, edge: 1, len: 10 }, { loop: 0, edge: 2, len: 30 }], [{ loop: 0, pt: 0 }], axisEdges(T));
ok('impossible triangle reports error', r.err > 0.01, `err ${r.err.toFixed(2)}`);
// 5. L-shape: change the long leg, the rest follows and stays orthogonal
L = [lLoop(30, 20, 5)];
r = solveSketch(L, [{ loop: 0, edge: 0, len: 50 }], [{ loop: 0, pt: 0 }], axisEdges(L));
const ax = axisEdges(r.loops).length;
ok('L-shape leg 30→50 stays orthogonal', near(edgeLength(r.loops[0], 0), 50) && ax === 6 && near(edgeLength(r.loops[0], 1), 5), fmt(r.loops[0]));
// 6. hexagon side (not axis-aligned): change one side length
L = [polygonLoop(6, 24)];
r = solveSketch(L, [{ loop: 0, edge: 0, len: 20 }], [{ loop: 0, pt: 0 }], axisEdges(L));
ok('hexagon slanted side set to 20', near(edgeLength(r.loops[0], 0), 20, 1e-3), fmt(r.loops[0]));
// 7. unrelated loop does not move
L = [rectLoop(30, 20), rectLoop(4, 4, 50, 0)];
r = solveSketch(L, [{ loop: 0, edge: 0, len: 40 }], [{ loop: 0, pt: 0 }], axisEdges(L));
ok('other loop untouched', JSON.stringify(r.loops[1]) === JSON.stringify(L[1]));
// 8. remapping
const D = [{ loop: 0, edge: 0, len: 1 }, { loop: 0, edge: 1, len: 2 }, { loop: 0, edge: 2, len: 3 }, { loop: 0, edge: 3, len: 4 }, { loop: 1, edge: 0, len: 5 }];
ok('insert at 2 drops edge 1, shifts 2,3', JSON.stringify(dimsAfterInsert(D, 0, 2, 4).map((d) => [d.edge, d.len])) === '[[0,1],[3,3],[4,4],[0,5]]', JSON.stringify(dimsAfterInsert(D, 0, 2, 4).map((d) => [d.edge, d.len])));
ok('append drops closing edge', JSON.stringify(dimsAfterInsert(D, 0, 4, 4).filter((d) => d.loop === 0).map((d) => [d.edge, d.len])) === '[[0,1],[1,2],[2,3]]');
ok('delete pt 2 drops edges 1,2, shifts 3', JSON.stringify(dimsAfterDelete(D, 0, 2, 4).filter((d) => d.loop === 0).map((d) => [d.edge, d.len])) === '[[0,1],[2,4]]', JSON.stringify(dimsAfterDelete(D, 0, 2, 4).map((d) => [d.edge, d.len])));
ok('delete pt 0 drops edges 3,0', JSON.stringify(dimsAfterDelete(D, 0, 0, 4).filter((d) => d.loop === 0).map((d) => [d.edge, d.len])) === '[[0,2],[1,3]]', JSON.stringify(dimsAfterDelete(D, 0, 0, 4).map((d) => [d.edge, d.len])));
ok('loop delete shifts later loops', JSON.stringify(dimsAfterLoopDelete(D, 0)) === '[{"loop":0,"edge":0,"len":5}]');
const n = normalizeProject({ bodies: [{ shape: { kind: 'sketch', loops: [rectLoop(10, 10)], dims: [{ loop: 0, edge: 1, len: 10 }, { loop: 0, edge: 9, len: 3 }, { loop: 2, edge: 0, len: 1 }, { loop: 0, edge: 0, len: -1 }, 'x'] } }] });
ok('normalize keeps only valid dims', JSON.stringify(n.bodies[0].shape.dims) === '[{"loop":0,"edge":1,"len":10}]', JSON.stringify(n.bodies[0].shape.dims));
const n2 = normalizeProject({ bodies: [{ shape: { kind: 'sketch', loops: [rectLoop(10, 10)] } }] });
ok('old projects get dims: []', Array.isArray(n2.bodies[0].shape.dims) && n2.bodies[0].shape.dims.length === 0);
const t0 = performance.now(); for (let i = 0; i < 100; i++) solveSketch(T, [{ loop: 0, edge: 0, len: 10 }, { loop: 0, edge: 1, len: 10 }, { loop: 0, edge: 2, len: 30 }], [], axisEdges(T));
console.log('worst-case solve', ((performance.now() - t0) / 100).toFixed(2), 'ms');
console.log(bad ? `${bad} BAD` : 'all ok');
