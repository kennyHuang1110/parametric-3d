import { rectLoop, circleLoop, solveSketch, axisEdges, edgeLength, dimResidual, dimMeasure, dimsAfterInsert, dimsAfterDelete, dimsAfterLoopDelete, keepSatisfied, cleanDims, linkedLoops, dimKey, refAt, dimPts, CENTER, CONFLICT } from '../../lib/studio/sketch.ts';

let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
const J = (x) => JSON.stringify(x);
const C = (l) => ({ loop: l, pt: CENTER });
const O = { loop: -1, pt: 0 };

// A plate with a round hole (a square with r = d/2), off-centre.
const plate = () => [rectLoop(60, 40), circleLoop(10).map(([x, y, r]) => [x + 7, y + 3, r])];
let L = plate();
ok('centre of the hole', J(refAt(L, C(1))) === '[7,3]', J(refAt(L, C(1))));
ok('dimPts of a centre = all its points', dimPts({ kind: 'dx', a: O, b: C(1), val: 1 }, L).length === 4);
ok('measure origin→centre dx', near(dimMeasure({ kind: 'dx', a: O, b: C(1), val: 1 }, L), 7));

// Centre 15 right of the plate's left edge corner, 12 up: hole translates, stays round.
let d = [{ kind: 'dx', a: { loop: 0, pt: 0 }, b: C(1), val: 15 }, { kind: 'dy', a: { loop: 0, pt: 0 }, b: C(1), val: 12 }];
let r = solveSketch(L, d, [{ loop: 0, pt: 0 }], axisEdges(L));
let c = refAt(r.loops, C(1));
ok('hole centre placed from corner', r.err < CONFLICT && near(c[0], -15) && near(c[1], -8), J(c));
ok('  hole still a 10 mm circle', [0, 1, 2, 3].every((e) => near(edgeLength(r.loops[1], e), 10)) && r.loops[1].every((p) => p[2] === 5));
ok('  plate untouched', J(r.loops[0]) === J(L[0]));

// Centre on the origin by distance 0 is invalid; use sym with itself (on the Y axis) instead.
d = [{ kind: 'sym', a: C(1), b: C(1), axis: 'y' }];
r = solveSketch(L, d, [], axisEdges(L));
c = refAt(r.loops, C(1));
ok('centre onto the Y axis (sym with itself)', r.err < CONFLICT && near(c[0], 0) && near(c[1], 3), J(c));
ok('  still round', [0, 1, 2, 3].every((e) => near(edgeLength(r.loops[1], e), 10)));

// Two holes mirrored left–right.
L = [rectLoop(60, 40), circleLoop(8).map(([x, y, rr]) => [x - 20, y + 5, rr]), circleLoop(8).map(([x, y, rr]) => [x + 13, y - 2, rr])];
d = [{ kind: 'sym', a: C(1), b: C(2), axis: 'y' }];
r = solveSketch(L, d, [{ loop: 1, pt: 0 }, { loop: 1, pt: 1 }, { loop: 1, pt: 2 }, { loop: 1, pt: 3 }], axisEdges(L));
const c1 = refAt(r.loops, C(1)), c2 = refAt(r.loops, C(2));
ok('holes mirrored across Y', r.err < CONFLICT && near(c2[0], -c1[0]) && near(c2[1], c1[1]) && near(c2[0], 20), J([c1, c2]));
// Points mirrored top–bottom (a symmetric trapezoid's corners).
const T = [[[-20, -8, 0], [20, -10, 0], [9, 12, 0], [-11, 9, 0]]];
d = [{ kind: 'sym', a: { loop: 0, pt: 0 }, b: { loop: 0, pt: 3 }, axis: 'x' }];
r = solveSketch(T, d, [{ loop: 0, pt: 0 }], []);
ok('corners mirrored across X', r.err < CONFLICT && near(r.loops[0][3][0], -20) && near(r.loops[0][3][1], 8), J(r.loops[0]));
ok('sym residual measured', near(dimResidual({ kind: 'sym', a: { loop: 0, pt: 0 }, b: { loop: 0, pt: 3 }, axis: 'y' }, T), 31), dimResidual({ kind: 'sym', a: { loop: 0, pt: 0 }, b: { loop: 0, pt: 3 }, axis: 'y' }, T));

// Distance from centre to centre.
L = [rectLoop(60, 40), circleLoop(8).map(([x, y, rr]) => [x - 5, y, rr]), circleLoop(8).map(([x, y, rr]) => [x + 5, y + 2, rr])];
d = [{ kind: 'dist', a: C(1), b: C(2), val: 30 }];
r = solveSketch(L, d, [0, 1, 2, 3].map((pt) => ({ loop: 1, pt })), axisEdges(L));
ok('centre-to-centre distance', r.err < CONFLICT && near(Math.hypot(...refAt(r.loops, C(2)).map((v, i) => v - refAt(r.loops, C(1))[i])), 30) && [0, 1, 2, 3].every((e) => near(edgeLength(r.loops[2], e), 8)));

// Remapping: inserting a point into the hole keeps the centre ref; deleting the loop drops it; later loops renumber.
const D = [{ kind: 'dx', a: { loop: 0, pt: 0 }, b: C(2), val: 4 }, { kind: 'sym', a: C(1), b: C(2), axis: 'y' }];
ok('insert keeps centre refs', J(dimsAfterInsert(D, 2, 1, 4)) === J(D));
ok('delete point keeps centre refs', J(dimsAfterDelete(D, 2, 1, 4)) === J(D));
ok('loop delete renumbers centres', J(dimsAfterLoopDelete(D, 1)) === J([{ kind: 'dx', a: { loop: 0, pt: 0 }, b: C(1), val: 4 }]), J(dimsAfterLoopDelete(D, 1)));
ok('keys: centre and sym', dimKey(D[1]) === dimKey({ kind: 'sym', a: C(2), b: C(1), axis: 'y' }) && dimKey(D[0]).includes('2.c'));
ok('linked through centres', J([...linkedLoops(D, L, [1])].sort()) === '[0,1,2]');
ok('cleanDims keeps centre/sym, drops sym with origin', cleanDims([...D, { kind: 'sym', a: O, b: C(1), axis: 'y' }, { kind: 'sym', a: C(1), b: C(2), axis: 'z' }], L).length === 2);
ok('keepSatisfied drops a broken sym', keepSatisfied(D.slice(1), L).length === 0);
console.log(fails ? `${fails} FAILED` : 'all ok');
