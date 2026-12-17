import { rectLoop, circleLoop, solveSketch, axisEdges, edgeLength, dimResidual, dimMeasure, dimsAfterInsert, dimsAfterDelete, dimsAfterLoopDelete, keepSatisfied, cleanDims, linkedLoops, dimKey, refAt, isCircle, circleRadius, CENTER, CONFLICT } from '../../lib/studio/sketch.ts';

let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
const J = (x) => JSON.stringify(x);
const C = (l) => ({ loop: l, pt: CENTER });
const sides = (L) => L.map((p, i) => +Math.hypot(L[(i + 1) % L.length][0] - p[0], L[(i + 1) % L.length][1] - p[1]).toFixed(3));
const distToLine = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; return (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / Math.hypot(dx, dy); };
const pinLoop = (L, l) => L[l].map((_, pt) => ({ loop: l, pt }));
const shift = (lp, x, y) => lp.map(([px, py, r]) => [px + x, py + y, r]);

// A triangle plate with a slanted edge (edge 1: (40,0)→(0,30)).
const tri = [[0, 0, 0], [40, 0, 0], [0, 30, 0]];
ok('isCircle: circle preset yes, rect no', isCircle(circleLoop(10)) && !isCircle(rectLoop(10, 10)) && circleRadius(circleLoop(10)) === 5);

// Point-to-line distance: hole centre 8 mm inside the slanted edge.
let L = [tri, shift(circleLoop(6), 10, 10)];
let d = [{ kind: 'dline', a: C(1), line: { loop: 0, edge: 1 }, val: -8 }];
ok('dline measures signed distance', near(dimMeasure({ ...d[0], val: 1 }, L), distToLine([10, 10], [40, 0], [0, 30])), dimMeasure({ ...d[0], val: 1 }, L));
let r = solveSketch(L, d, pinLoop(L, 0), axisEdges(L));
ok('hole centre 8 mm from slanted edge', r.err < CONFLICT && near(distToLine(refAt(r.loops, C(1)), [40, 0], [0, 30]), -8), J(refAt(r.loops, C(1))));
ok('  hole still round, triangle untouched', sides(r.loops[1]).every((s) => near(s, 6)) && J(r.loops[0]) === J(tri));

// Point on line (mirror of itself across the line).
L = [tri, [[20, 20, 0], [30, 20, 0], [30, 25, 0]]];
d = [{ kind: 'symL', a: { loop: 1, pt: 0 }, b: { loop: 1, pt: 0 }, line: { loop: 0, edge: 1 } }];
r = solveSketch(L, d, pinLoop(L, 0), []);
ok('point onto slanted line', r.err < CONFLICT && near(distToLine(r.loops[1][0], [40, 0], [0, 30]), 0), J(r.loops[1][0]));

// Mirror across a slanted edge: two hole centres.
L = [tri, shift(circleLoop(4), 8, 8), shift(circleLoop(4), 30, 20)];
d = [{ kind: 'symL', a: C(1), b: C(2), line: { loop: 0, edge: 1 } }];
r = solveSketch(L, d, [...pinLoop(L, 0), ...pinLoop(L, 1)], axisEdges(L));
const a = refAt(r.loops, C(1)), b = refAt(r.loops, C(2));
const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
ok('mirror across slanted edge', r.err < CONFLICT && near(distToLine(mid, [40, 0], [0, 30]), 0) && near((b[0] - a[0]) * -40 + (b[1] - a[1]) * 30, 0, 0.05), J([a, b]));
ok('  mirrored hole still round', sides(r.loops[2]).every((s) => near(s, 4)));

// Tangent: circle to a line, circle to circle (outside / inside).
L = [rectLoop(60, 40), shift(circleLoop(10), 5, 3)];
d = [{ kind: 'tan', a: C(1), line: { loop: 0, edge: 0 } }]; // bottom edge y = −20
r = solveSketch(L, d, pinLoop(L, 0), axisEdges(L));
ok('circle tangent to bottom edge', r.err < CONFLICT && near(refAt(r.loops, C(1))[1], -15) && sides(r.loops[1]).every((s) => near(s, 10)), J(refAt(r.loops, C(1))));
L = [rectLoop(60, 40), shift(circleLoop(10), -10, 0), shift(circleLoop(6), 6, 4)];
d = [{ kind: 'tan', a: C(1), b: C(2) }];
r = solveSketch(L, d, pinLoop(L, 1), axisEdges(L));
const c1 = refAt(r.loops, C(1)), c2 = refAt(r.loops, C(2));
ok('circles tangent outside', r.err < CONFLICT && near(Math.hypot(c2[0] - c1[0], c2[1] - c1[1]), 8), J([c1, c2]));
L = [rectLoop(60, 40), circleLoop(30), shift(circleLoop(6), 2, 1)];
d = [{ kind: 'tan', a: C(1), b: C(2), inside: true }];
r = solveSketch(L, d, pinLoop(L, 1), axisEdges(L));
ok('circle tangent inside a circle', r.err < CONFLICT && near(Math.hypot(...refAt(r.loops, C(2))), 12), J(refAt(r.loops, C(2))));

// Validity and housekeeping.
L = [rectLoop(60, 40), shift(circleLoop(10), 5, 3), rectLoop(8, 8)];
ok('tan needs circles', !cleanDims([{ kind: 'tan', a: C(2), line: { loop: 0, edge: 0 } }, { kind: 'tan', a: C(1), b: C(1) }, { kind: 'tan', a: C(1), line: { loop: 1, edge: 0 } }], L).length);
ok('tan / dline / symL valid ones kept', cleanDims([{ kind: 'tan', a: C(1), line: { loop: 0, edge: 2 } }, { kind: 'dline', a: { loop: -1, pt: 0 }, line: { loop: 0, edge: 1 }, val: 3 }, { kind: 'symL', a: C(1), b: C(2), line: { loop: 0, edge: 1 } }], L).length === 3);
const D = [{ kind: 'tan', a: C(1), line: { loop: 0, edge: 2 } }, { kind: 'dline', a: { loop: 2, pt: 1 }, line: { loop: 0, edge: 0 }, val: 3 }, { kind: 'symL', a: C(1), b: C(2), line: { loop: 0, edge: 3 } }];
ok('insert splitting edge 2 drops the tangent there', J(dimsAfterInsert(D, 0, 3, 4).map((x) => x.kind)) === '["dline","symL"]' && dimsAfterInsert(D, 0, 3, 4)[1].line.edge === 4);
ok('delete loop 1 drops tan & symL, renumbers dline', J(dimsAfterLoopDelete(D, 1)) === J([{ kind: 'dline', a: { loop: 1, pt: 1 }, line: { loop: 0, edge: 0 }, val: 3 }]));
ok('delete point used by dline', dimsAfterDelete(D, 2, 1, 4).length === 2);
ok('linked loops via line constraints', J([...linkedLoops(D, L, [2])].sort()) === '[0,1,2]');
ok('keys', dimKey(D[2]) === dimKey({ kind: 'symL', a: C(2), b: C(1), line: { loop: 0, edge: 1 } }) && dimKey({ kind: 'tan', a: C(1), b: C(2) }) === dimKey({ kind: 'tan', a: C(2), b: C(1), inside: true }));
ok('keepSatisfied drops a broken tangent', keepSatisfied([D[0]], L).length === 0 && dimResidual(D[0], L) > 1);

// Performance on a busy sketch.
L = [tri, shift(circleLoop(4), 8, 8), shift(circleLoop(4), 30, 20), shift(circleLoop(3), 12, 4)];
d = [{ kind: 'symL', a: C(1), b: C(2), line: { loop: 0, edge: 1 } }, { kind: 'tan', a: C(3), line: { loop: 0, edge: 0 } }, { kind: 'dline', a: C(1), line: { loop: 0, edge: 2 }, val: -6 }, { kind: 'tan', a: C(3), b: C(1) }];
const t0 = performance.now();
r = solveSketch(L, d, pinLoop(L, 0), axisEdges(L));
ok('four line constraints together', r.err < CONFLICT, `err ${r.err.toExponential(1)} ${(performance.now() - t0).toFixed(1)} ms`);
console.log(fails ? `${fails} FAILED` : 'all ok');
