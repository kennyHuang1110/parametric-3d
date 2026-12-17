import Module from '../../node_modules/manifold-3d/manifold.js';
import { buildScene } from '../../lib/studio/build.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
import { rectLoop, circleLoop, polygonLoop, starLoop, lLoop, roundLoop, loopArea } from '../../lib/studio/sketch.ts';
const M = await Module(); M.setup();
const deps = { M, text: () => M.CrossSection.square([1, 1]), meshes: {}, template: () => { throw new Error('x'); } };
let bad = 0;
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const check = (label, got, want, tol) => { const ok = near(got, want, tol); if (!ok) bad++; console.log((ok ? 'ok  ' : 'BAD ') + label.padEnd(40), got.toFixed(2), 'want', want.toFixed(2)); };
const B = [];
const sk = (shape, patch = {}) => makeBody('sketch', B, { shape: { ...makeBody('sketch', []).shape, ...shape }, ...patch });
const vol = (bodies, focus) => { const o = buildScene({ version: 1, bodies }, deps, focus); if (o.notes.length) console.log('   notes:', o.notes.join(' | ')); return { v: o.parts.reduce((s, p) => s + p.solid.volume(), 0), o }; };

// polygon area of rounded loops
const area = (l) => Math.abs(loopArea(roundLoop(l).map(([x, y]) => [x, y, 0])));
check('circle loop area d=20', area(circleLoop(20)), Math.PI * 100, 0.005);
check('rounded rect 30x20 r4', area(rectLoop(30, 20, 0, 0, 4)), 600 - (4 - Math.PI) * 16, 0.005);
check('radius clamps (r huge on 30x20)', area(rectLoop(30, 20, 0, 0, 100)), 600 - (4 - Math.PI) * 100, 0.01); // r→10
check('hexagon d=20', area(polygonLoop(6, 20)), (3 * Math.sqrt(3) / 2) * 100, 0.005);
check('L 30x20 t5', area(lLoop(30, 20, 5)), 30 * 5 + 5 * 15, 0.001);
// rounded inner (reflex) corner of L
check('L with r=3 on reflex corner', area(lLoop(30, 20, 5).map((p, i) => (i === 3 ? [p[0], p[1], 3] : p))), 30 * 5 + 5 * 15 + (4 - Math.PI) * 9 / 4, 0.002);

// extrusions
check('extrude rect 30x20x10', vol([sk({ h: 10 })]).v, 6000);
check('clockwise loop still works', vol([sk({ loops: [rectLoop(30, 20).reverse()], h: 10 })]).v, 6000);
check('loop with hole (even-odd)', vol([sk({ loops: [rectLoop(40, 40), circleLoop(20)], h: 5 })]).v, (1600 - Math.PI * 100) * 5, 0.005);
check('taper 0% = pyramid', vol([sk({ loops: [rectLoop(20, 20)], h: 30, taper: 0 })]).v, 400 * 30 / 3, 0.01);
check('twist keeps volume', vol([sk({ loops: [rectLoop(20, 10)], h: 30, twist: 90 })]).v, 200 * 30, 0.01);
const down = vol([sk({ h: 10, dir: 'down' })]).o.parts[0].solid.boundingBox();
check('dir down: zmin', down.min[2], -10); check('dir down: zmax', down.max[2], 0);
const both = vol([sk({ h: 10, dir: 'both' })]).o.parts[0].solid.boundingBox();
check('dir both: zmin', both.min[2], -5);
const tapDown = vol([sk({ loops: [rectLoop(20, 20)], h: 10, dir: 'down', taper: 50 })]).o.parts[0].solid;
const sl = tapDown.slice(-0.001).area(); check('down taper: full size at the face', sl, 400, 0.01);

// revolve: rectangle x 5..10, y 0..20 → tube
check('revolve ring', vol([sk({ mode: 'revolve', loops: [[[5, 0, 0], [10, 0, 0], [10, 20, 0], [5, 20, 0]]] })]).v, Math.PI * (100 - 25) * 20, 0.01);
check('revolve half', vol([sk({ mode: 'revolve', angle: 180, loops: [[[5, 0, 0], [10, 0, 0], [10, 20, 0], [5, 20, 0]]] })]).v, Math.PI * (100 - 25) * 10, 0.01);
const rv = vol([sk({ mode: 'revolve', loops: [rectLoop(10, 10, -20, 5)] })]);
console.log((rv.o.notes.length && !rv.o.parts.length ? 'ok  ' : (bad++, 'BAD ')) + 'revolve on the wrong side reports a note');

// sketch on a face cutting a pocket: box 40x40x10, sketch at z=10, circle d10, cut down 4
const base = makeBody('box', B, { shape: { kind: 'box', w: 40, d: 40, h: 10, r: 0 } });
const pocket = sk({ loops: [circleLoop(10)], h: 4, dir: 'down' }, { op: 'cut', pos: [0, 0, 10] });
const r = vol([base, pocket], pocket.id);
check('pocket from top face', r.v, 16000 - Math.PI * 25 * 4, 0.005);
console.log('   ref loops', r.o.ref.length, 'pts', r.o.ref[0]?.length, 'area', Math.abs(loopArea(r.o.ref[0].map(([x, y]) => [x, y, 0]))).toFixed(1));
check('ref outline = top face 40x40', Math.abs(loopArea(r.o.ref[0].map(([x, y]) => [x, y, 0]))), 1600);
// sketch on the side face x=+20, rotated so its Z points +X (rot y=90)
const side = sk({ loops: [rectLoop(6, 6)], h: 5 }, { op: 'add', pos: [20, 0, 5], rot: [0, 90, 0] });
const rs = vol([base, side], side.id);
const bb = rs.o.parts[1].solid.boundingBox();
check('side boss xmin', bb.min[0], 20); check('side boss xmax', bb.max[0], 25);
check('side ref is the 10x40 face', Math.abs(loopArea(rs.o.ref[0].map(([x, y]) => [x, y, 0]))), 400);
// normalize bad loop data
const n = normalizeProject({ bodies: [{ shape: { kind: 'sketch', loops: [[[0, 0], [1, 'x'], [5, 0, -2], [5, 5, 1]], 'junk'] } }] });
console.log('normalize', JSON.stringify(n.bodies[0].shape.loops));
console.log(bad ? `${bad} BAD` : 'all ok');
