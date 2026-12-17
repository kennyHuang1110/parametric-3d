import {
  rectLoop, polygonLoop, solveSketch, axisEdges, edgeLength, dimResidual, dimMeasure, dimsAfterInsert, dimsAfterDelete,
  dimsAfterLoopDelete, keepSatisfied, cleanDims, linkedLoops, dimKey, CONFLICT,
} from '../../lib/studio/sketch.ts';

let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
const J = (x) => JSON.stringify(x);
const pts = (L) => J(L.map((l) => l.map(([x, y]) => [x, y])));

// Angle at a rectangle corner.
const R = [rectLoop(30, 20)]; // (-15,-10) (15,-10) (15,10) (-15,10) CCW
ok('measure rect corner 90°', near(dimMeasure({ kind: 'angle', loop: 0, pt: 1, deg: 1 }, R), 90));
let d = [{ kind: 'angle', loop: 0, pt: 1, deg: 60 }];
let ax = axisEdges(R).filter((e) => !(e.a === 0 && e.b === 1) && !(e.a === 1 && e.b === 2));
let r = solveSketch(R, d, [{ loop: 0, pt: 0 }, { loop: 0, pt: 1 }], ax);
ok('angle 60° applied', r.err < CONFLICT && near(dimMeasure(d[0], r.loops), 60), `err ${r.err.toExponential(1)} ${pts(r.loops)}`);
ok('  bottom edge stayed', near(r.loops[0][0][0], -15) && near(r.loops[0][1][0], 15) && near(r.loops[0][1][1], -10));
// Reflex angle in an L (corner 3 of lLoop is the inside corner, 270°)
const Lp = [[[0, 0, 0], [30, 0, 0], [30, 6, 0], [6, 6, 0], [6, 20, 0], [0, 20, 0]]];
ok('L inside corner measures 270°', near(dimMeasure({ kind: 'angle', loop: 0, pt: 3, deg: 1 }, Lp), 270));
// Clockwise loop: inside angles still inside.
const CW = [R[0].slice().reverse()];
ok('clockwise rect corner 90°', near(dimMeasure({ kind: 'angle', loop: 0, pt: 0, deg: 1 }, CW), 90));
const tri = [[[0, 0, 0], [20, 0, 0], [5, 15, 0]]];
d = [{ kind: 'angle', loop: 0, pt: 0, deg: 30 }];
r = solveSketch(tri, d, [{ loop: 0, pt: 0 }, { loop: 0, pt: 1 }], []);
ok('triangle corner to 30°', r.err < CONFLICT && near(dimMeasure(d[0], r.loops), 30), pts(r.loops));

// Horizontal / vertical on a slanted edge.
const Q = [[[0, 0, 0], [20, 3, 0], [22, 15, 0], [0, 12, 0]]];
r = solveSketch(Q, [{ kind: 'h', loop: 0, edge: 0 }, { kind: 'v', loop: 0, edge: 1 }], [{ loop: 0, pt: 0 }], []);
ok('h + v applied', r.err < CONFLICT && near(r.loops[0][1][1], 0) && near(r.loops[0][2][0], r.loops[0][1][0]), pts(r.loops));

// Parallel and perpendicular.
r = solveSketch(Q, [{ kind: 'par', a: { loop: 0, edge: 0 }, b: { loop: 0, edge: 2 } }], [{ loop: 0, pt: 0 }, { loop: 0, pt: 1 }, { loop: 0, pt: 2 }], []);
let L = r.loops[0];
const cross = (a, b, c, e) => (b[0] - a[0]) * (e[1] - c[1]) - (b[1] - a[1]) * (e[0] - c[0]);
ok('parallel (antiparallel edges of a loop)', r.err < CONFLICT && Math.abs(cross(L[0], L[1], L[2], L[3])) < 0.05, pts(r.loops));
r = solveSketch(Q, [{ kind: 'perp', a: { loop: 0, edge: 0 }, b: { loop: 0, edge: 1 } }], [{ loop: 0, pt: 0 }, { loop: 0, pt: 1 }], []);
L = r.loops[0];
const dot = (a, b, c, e) => (b[0] - a[0]) * (e[0] - c[0]) + (b[1] - a[1]) * (e[1] - c[1]);
ok('perpendicular adjacent edges', r.err < CONFLICT && Math.abs(dot(L[0], L[1], L[1], L[2])) < 0.05, pts(r.loops));

// Equal lengths (rect → square), across loops too.
r = solveSketch(R, [{ kind: 'eq', a: { loop: 0, edge: 0 }, b: { loop: 0, edge: 1 } }], [{ loop: 0, pt: 0 }, { loop: 0, pt: 1 }], axisEdges(R));
ok('equal: rect becomes square', r.err < CONFLICT && near(edgeLength(r.loops[0], 0), edgeLength(r.loops[0], 1)) && near(edgeLength(r.loops[0], 0), 30), pts(r.loops));
const two = [rectLoop(40, 40), rectLoop(10, 6, 0, 0)];
r = solveSketch(two, [{ kind: 'eq', a: { loop: 0, edge: 0 }, b: { loop: 1, edge: 1 } }], [{ loop: 0, pt: 0 }, { loop: 0, pt: 1 }], axisEdges(two));
ok('equal across loops', r.err < CONFLICT && near(edgeLength(r.loops[1], 1), 40), pts(r.loops));

// Distances: hole corner placed from outline corner; to origin.
const H = [rectLoop(40, 30), rectLoop(6, 6, 3, 2)]; // hole corner 0 at (0,-1)
d = [{ kind: 'dx', a: { loop: 0, pt: 0 }, b: { loop: 1, pt: 0 }, val: 5 }, { kind: 'dy', a: { loop: 0, pt: 0 }, b: { loop: 1, pt: 0 }, val: 4 }];
r = solveSketch(H, d, [{ loop: 0, pt: 0 }], axisEdges(H));
ok('dx/dy from outline corner', r.err < CONFLICT && near(r.loops[1][0][0], -15) && near(r.loops[1][0][1], -11), pts(r.loops));
ok('  outline untouched', pts([r.loops[0]]) === pts([H[0]]));
d = [{ kind: 'dist', a: { loop: -1, pt: 0 }, b: { loop: 1, pt: 2 }, val: 20 }];
r = solveSketch(H, d, [], []);
ok('distance from origin', r.err < CONFLICT && near(Math.hypot(r.loops[1][2][0], r.loops[1][2][1]), 20), pts([r.loops[1]]));
ok('dx measure is signed', near(dimMeasure({ kind: 'dx', a: { loop: 1, pt: 0 }, b: { loop: -1, pt: 0 }, val: 1 }, H), -0));
ok('dx measure', near(dimMeasure({ kind: 'dx', a: { loop: 0, pt: 0 }, b: { loop: 1, pt: 1 }, val: 1 }, H), 26));

// Fighting constraints report an error and stop early.
d = [{ loop: 0, edge: 0, len: 30 }, { loop: 0, edge: 1, len: 20 }, { kind: 'eq', a: { loop: 0, edge: 0 }, b: { loop: 0, edge: 1 } }];
const t0 = performance.now();
r = solveSketch(R, d, [], axisEdges(R));
ok('lengths 30/20 + equal fight', r.err > CONFLICT, `err ${r.err.toFixed(2)} ${(performance.now() - t0).toFixed(1)} ms`);
d = [{ kind: 'par', a: { loop: 0, edge: 0 }, b: { loop: 0, edge: 1 } }];
r = solveSketch(R, d, [], axisEdges(R));
ok('parallel adjacent rect edges fight', r.err > CONFLICT);

// Dragged point fallback: soft pin lets a dx-to-origin point slide in Y only.
const S = [rectLoop(20, 20)];
d = [{ kind: 'dx', a: { loop: -1, pt: 0 }, b: { loop: 0, pt: 0 }, val: -10 }];
const moved = S.map((l) => l.map((p, i) => (i === 0 ? [-7, -14, 0] : p)));
r = solveSketch(moved, d, [{ loop: 0, pt: 0 }], axisEdges(S));
ok('hard pin against dx fails', r.err > CONFLICT);
r = solveSketch(moved, d, [{ loop: 0, pt: 0, w: 0.01 }], axisEdges(S));
ok('soft pin: x snaps back, y follows', r.err < CONFLICT && near(r.loops[0][0][0], -10) && near(r.loops[0][0][1], -14, 0.2), pts(r.loops));

// Remapping keeps references right.
const D = [
  { kind: 'angle', loop: 0, pt: 2, deg: 90 },
  { kind: 'h', loop: 0, edge: 2 },
  { kind: 'par', a: { loop: 0, edge: 0 }, b: { loop: 1, edge: 0 } },
  { kind: 'dx', a: { loop: -1, pt: 0 }, b: { loop: 1, pt: 3 }, val: 2 },
];
let m = dimsAfterInsert(D, 0, 1, 4); // splits edge 0
ok('insert: angle pt shifts, par on split edge dropped', J(m) === J([{ kind: 'angle', loop: 0, pt: 3, deg: 90 }, { kind: 'h', loop: 0, edge: 3 }, D[3]]), J(m));
m = dimsAfterDelete(D, 0, 2, 4);
ok('delete corner: angle there dropped, h on its edge dropped', J(m) === J([D[2], D[3]]), J(m));
m = dimsAfterLoopDelete(D, 0);
ok('loop delete: refs to it dropped, origin kept, loop renumbered', J(m) === J([{ kind: 'dx', a: { loop: -1, pt: 0 }, b: { loop: 0, pt: 3 }, val: 2 }]), J(m));
m = dimsAfterDelete(D, 1, 3, 4);
ok('delete point a distance uses', J(m) === J([D[0], D[1], D[2]]), J(m));

// keepSatisfied, linkedLoops, keys, cleaning
const sat = keepSatisfied([{ kind: 'angle', loop: 0, pt: 1, deg: 90 }, { kind: 'angle', loop: 0, pt: 1, deg: 45 }, { loop: 0, edge: 0, len: 30 }], R);
ok('keepSatisfied', sat.length === 2 && sat[1].len === 30);
ok('linked loops follow distances', J([...linkedLoops(D, H, [1])].sort()) === '[0,1]' && J([...linkedLoops([D[3]], H, [1])]) === '[1]');
ok('keys: par/perp share, symmetric', dimKey(D[2]) === dimKey({ kind: 'perp', a: D[2].b, b: D[2].a }) && dimKey({ kind: 'h', loop: 0, edge: 2 }) === dimKey({ kind: 'v', loop: 0, edge: 2 }));
const cleaned = cleanDims([...D, { kind: 'angle', loop: 0, pt: 9, deg: 90 }, { kind: 'nope' }, { kind: 'dx', a: { loop: 0, pt: 0 }, b: { loop: 0, pt: 0 }, val: 1 }, null, { loop: 0, edge: 1, len: 5 }], H);
ok('cleanDims keeps valid ones (legacy len too)', cleaned.length === 5, J(cleaned));

// Hexagon: all sides equal to the first, then that one set to 15.
const X = [polygonLoop(6, 24)];
d = [1, 2, 3, 4, 5].map((e) => ({ kind: 'eq', a: { loop: 0, edge: 0 }, b: { loop: 0, edge: e } }));
d.push({ loop: 0, edge: 0, len: 15 });
r = solveSketch(X, d, [{ loop: 0, pt: 0 }], axisEdges(X));
ok('hexagon all sides 15', r.err < CONFLICT && [0, 1, 2, 3, 4, 5].every((e) => near(edgeLength(r.loops[0], e), 15)), pts(r.loops));

const t1 = performance.now();
for (let i = 0; i < 50; i++) solveSketch(X, d, [{ loop: 0, pt: 0 }], axisEdges(X));
console.log(`hexagon solve ${((performance.now() - t1) / 50).toFixed(2)} ms`);
console.log(fails ? `${fails} FAILED` : 'all ok');
