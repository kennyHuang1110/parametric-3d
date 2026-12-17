import { arcInfo, freedom, axisEdges, solveSketch, CONFLICT, dimResidual, dimValid, dimKey, dimMeasure, dimsAfterInsert, dimsAfterDelete, mirrorJoin, mirrorPt, bulgeOf, edgeLength } from '../../lib/studio/sketch.ts';
import { normalizeProject } from '../../lib/studio/types.ts';

let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
const J = (x) => JSON.stringify(x);
const R = (lp, e) => arcInfo(lp[e], lp[(e + 1) % lp.length], bulgeOf(lp[e]))?.R;
const tanStart = (lp, e) => { const a = lp[e], b = lp[(e + 1) % lp.length]; return Math.atan2(b[1] - a[1], b[0] - a[0]) + 2 * Math.atan(bulgeOf(a)); };
const tanEnd = (lp, e) => { const a = lp[e], b = lp[(e + 1) % lp.length]; return Math.atan2(b[1] - a[1], b[0] - a[0]) - 2 * Math.atan(bulgeOf(a)); };
// The editor lets go of the arc edge's own straight-chord lock when a tangent is added.
const axNo2 = (lps) => axisEdges(lps).filter((e) => !(e.loop === 0 && e.a === 2));
const dir = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]);
const angNear = (a, b, e = 1e-3) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) <= e;

// --- Locked arc radius ---
// D shape: 20×10, the top edge (2→3) a half circle bulging up (R 10).
const D = [[0, 0, 0], [20, 0, 0], [20, 10, 0, -1], [0, 10, 0]];
const lockR = { kind: 'arcR', loop: 0, edge: 2, r: 10 };
ok('arcR valid, holds now', dimValid(lockR, [D]) && near(dimResidual(lockR, [D]), 0, 1e-9));
ok('arcR measure = R', near(dimMeasure(lockR, [D]), 10));
ok('arcR on a straight edge does not hold', dimResidual(lockR, [[[0, 0, 0], [20, 0, 0], [20, 10, 0], [0, 10, 0]]]) > CONFLICT);
// Narrow it: pull the right side in to x = 16, the arc keeps R 10 (no longer a half circle).
let moved = D.map((p, i) => (i === 1 || i === 2 ? [16, p[1], p[2], p[3]].filter((v) => v !== undefined) : p));
let s = solveSketch([moved], [lockR], [{ loop: 0, pt: 1 }, { loop: 0, pt: 2 }, { loop: 0, pt: 0 }, { loop: 0, pt: 3 }], axisEdges([moved]));
ok('chord 16: radius stays 10, still bulging up', near(R(s.loops[0], 2), 10, 1e-3) && bulgeOf(s.loops[0][2]) < 0 && Math.abs(bulgeOf(s.loops[0][2])) < 1 && s.err < CONFLICT, `R ${R(s.loops[0], 2)} b ${bulgeOf(s.loops[0][2])}`);
// Without the lock the bulge would have stayed −1 (R 8).
s = solveSketch([moved], [], [{ loop: 0, pt: 1 }, { loop: 0, pt: 2 }], axisEdges([moved]));
ok('  (unlocked: bulge kept, R follows the chord)', near(R(s.loops[0], 2), 8, 1e-3));
// Chord too long for the radius, ends pinned → conflict.
s = solveSketch([D], [{ ...lockR, r: 8 }], D.map((_, pt) => ({ loop: 0, pt })), axisEdges([D]));
ok('R 8 over a pinned chord 20 → conflict', s.err > CONFLICT, s.err.toFixed(3));
// Free right side: the chord shrinks to 16.
s = solveSketch([D], [{ ...lockR, r: 8 }], [{ loop: 0, pt: 0 }, { loop: 0, pt: 3 }], axisEdges([D]));
ok('R 8 with the right side free → chord 16, half circle', s.err < CONFLICT && near(edgeLength(s.loops[0], 2), 16, 0.01) && near(R(s.loops[0], 2), 8, 0.01), `${edgeLength(s.loops[0], 2)} err ${s.err}`);
// A straight edge locked to a radius turns into an outward arc.
const sq = [[0, 0, 0], [20, 0, 0], [20, 10, 0], [0, 10, 0]];
s = solveSketch([sq], [{ ...lockR, r: 15 }], [], axisEdges([sq]));
ok('straight edge + R 15 → arc bulging outwards (up)', near(R(s.loops[0], 2), 15, 1e-3) && arcInfo(s.loops[0][2], s.loops[0][3], bulgeOf(s.loops[0][2])).apex[1] > 10);
// Major arc stays major.
const big = [[0, 0, 0], [20, 0, 0], [20, 10, 0, -2], [0, 10, 0]];
s = solveSketch([big], [{ ...lockR, r: 12 }], [], axisEdges([big]));
ok('major arc stays major', Math.abs(bulgeOf(s.loops[0][2])) > 1 && near(R(s.loops[0], 2), 12, 1e-3));

// --- Tangent arc ends ---
// Rect 20×10 with a straight top; tangent at the start (arriving going up at (20,10)) → half circle up.
const tS = { kind: 'tanE', loop: 0, edge: 2, end: 'start' }, tE = { kind: 'tanE', loop: 0, edge: 2, end: 'end' };
s = solveSketch([sq], [tS], [], axisEdges([sq]));
ok('tangent start on a rect top → half circle bulging up', near(bulgeOf(s.loops[0][2]), -1, 1e-6) && s.err < CONFLICT, bulgeOf(s.loops[0][2]));
ok('  stored geometry measures as holding', dimResidual(tS, s.loops) < 1e-6 && dimResidual(tE, s.loops) < 1e-6);
ok('  plain rect top does not hold', dimResidual(tS, [sq]) > CONFLICT);
// Both ends tangent, the far corner lifted: the solver brings the chord back level.
const lifted = [[0, 0, 0], [20, 0, 0], [20, 10, 0, -1], [0, 14, 0]];
s = solveSketch([lifted], [tS, tE], [0, 1, 2].map((pt) => ({ loop: 0, pt })), axisEdges([lifted]));
const L = s.loops[0];
ok('both ends tangent: corner comes back to y 10', near(L[3][1], 10, 0.01) && near(L[3][0], 0, 1e-3) && s.err < CONFLICT, J(L[3]) + ' err ' + s.err.toFixed(4));
ok('  start and end tangents match the sides', angNear(tanStart(L, 2), dir(L[1], L[2]), 2e-3) && angNear(tanEnd(L, 2), dir(L[3], L[0]), 2e-3));
// Radius + start tangent: the free corner moves onto the circle.
s = solveSketch([sq], [{ ...lockR, r: 12 }, tS], [0, 1, 2].map((pt) => ({ loop: 0, pt })), axNo2([sq]));
{
  const L = s.loops[0], k = arcInfo(L[2], L[3], bulgeOf(L[2]));
  ok('R 12 + tangent start: both hold', s.err < CONFLICT && near(k.R, 12, 0.01) && angNear(tanStart(L, 2), Math.PI / 2, 2e-3), `R ${k.R} pt3 ${J(L[3])} err ${s.err}`);
  ok('  corner stays on the vertical side', near(L[3][0], 0, 0.01));
}
// Tangent to a neighbouring arc: edge 1 an arc, edge 2 a straight → tangent end of edge 1.
const two = [[0, 0, 0], [20, 0, 0, 0.3], [20, 10, 0], [0, 10, 0]];
const tA = { kind: 'tanE', loop: 0, edge: 1, end: 'end' };
s = solveSketch([two], [tA], [], axisEdges([two]));
ok('arc ending tangent to the next straight edge', angNear(tanEnd(s.loops[0], 1), dir(s.loops[0][2], s.loops[0][3]), 1e-4), bulgeOf(s.loops[0][1]));
const arcArc = [[0, 0, 0], [20, 0, 0, 0.3], [20, 10, 0, 0], [0, 10, 0]];
// Edge 2 tangent at its start to arc edge 1's end.
s = solveSketch([arcArc], [{ kind: 'tanE', loop: 0, edge: 2, end: 'start' }], [], axisEdges([arcArc]));
ok('arc starting tangent to a neighbouring arc', angNear(tanStart(s.loops[0], 2), tanEnd(s.loops[0], 1), 1e-4) && bulgeOf(s.loops[0][2]) !== 0);

// --- Freedom: a leading rule fixes the bulge only; a second one takes a point's freedom ---
const ax2 = axNo2([sq]);
const f0 = freedom([sq], [], ax2).dof;
const f1 = freedom(solveSketch([sq], [tS], [], ax2).loops, [tS], ax2).dof;
const both = solveSketch([sq], [tS, tE], [], ax2).loops;
const f2 = freedom(both, [tS, tE], ax2).dof;
ok('dof: rule 1 no change, rule 2 one less', f1 === f0 && f2 === f0 - 1, `${f0} ${f1} ${f2}`);

// --- Keys, remapping, saving ---
ok('keys', dimKey(lockR) === 'arcR:0.2' && dimKey(tS) !== dimKey(tE) && dimKey({ ...lockR, r: 3 }) === dimKey(lockR));
ok('tanE needs 3+ points', !dimValid({ kind: 'tanE', loop: 0, edge: 0, end: 'start' }, [[[0, 0, 0], [5, 0, 0]]]));
ok('insert before shifts the edge', J(dimsAfterInsert([lockR], 0, 1, 4)) === J([{ ...lockR, edge: 3 }]));
ok('insert in the arc edge drops it', dimsAfterInsert([lockR], 0, 3, 4).length === 0);
ok('delete an end drops it', dimsAfterDelete([tS], 0, 2, 4).length === 0);
const proj = normalizeProject({ bodies: [{ shape: { kind: 'sketch', loops: [D], dims: [lockR, tS, { kind: 'arcR', loop: 0, edge: 2, r: -1 }, { kind: 'tanE', loop: 0, edge: 2, end: 'x' }] } }] });
ok('saved: good rules kept, bad dropped', J(proj.bodies[0].shape.dims) === J([lockR, tS]), J(proj.bodies[0].shape.dims));

// --- Mirror across a line through two points (the edge it came from is gone) ---
// Half profile from (0,0) to (10,10) on the diagonal, its outside points below.
const half = [[0, 0, 0], [12, 0, 0], [16, 6, 0], [10, 10, 0]];
const m = { a: [0, 0], b: [10, 10] };
const jn = mirrorJoin(half, m);
ok('half profile joins into one loop', jn && jn.loop.length === 6, J(jn?.loop));
const thru = [{ loop: 0, pt: 0 }, { loop: 0, pt: 3 }];
const ties = jn.pairs.map(([a, b]) => ({ kind: 'symL', a: { loop: 0, pt: a }, b: { loop: 0, pt: b }, thru }));
ok('thru ties valid and holding', ties.every((d) => dimValid(d, [jn.loop]) && dimResidual(d, [jn.loop]) < 1e-3));
ok('thru needs two different points', !dimValid({ ...ties[0], thru: [thru[0], thru[0]] }, [jn.loop]));
// Drag point 2 out: its mirror follows.
const dr = jn.loop.map((p, i) => (i === 2 ? [20, 4, 0] : p));
s = solveSketch([dr], ties, [{ loop: 0, pt: 2 }, { loop: 0, pt: 0 }, { loop: 0, pt: 3 }], []);
const mp = mirrorPt([20, 4], m), q = s.loops[0][jn.pairs.find(([a]) => a === 2)[1]];
ok('drag: mirror follows across the diagonal', near(q[0], mp[0], 0.01) && near(q[1], mp[1], 0.01) && s.err < CONFLICT, J(q) + ' want ' + J(mp));
ok('thru remaps on insert', J(dimsAfterInsert([ties[0]], 0, 1, 6)[0].thru) === J([{ loop: 0, pt: 0 }, { loop: 0, pt: 4 }]));
ok('thru dropped when an end is deleted', dimsAfterDelete([ties[0]], 0, 3, 6).length === 0);
ok('thru ties saved', normalizeProject({ bodies: [{ shape: { kind: 'sketch', loops: [jn.loop], dims: ties } }] }).bodies[0].shape.dims.length === ties.length);

console.log(fails ? `${fails} FAIL` : 'all ok');
