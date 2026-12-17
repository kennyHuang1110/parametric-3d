// Cut / intersect targets: only the chosen bodies (or a print object) are affected;
// a stale or misplaced target stops the step with an error instead of cutting everything.
import Module from '../../node_modules/manifold-3d/manifold.js';
import { buildScene } from '../../lib/studio/build.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
const M = await Module(); M.setup();
const text = (str, { size }) => M.CrossSection.square([[...str].length * size * 0.9, size * 0.75], true);
const deps = { M, text, meshes: {}, template: () => M.Manifold.cube([10, 10, 10]) };
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const B = [];
const mk = (kind, shape, extra = {}) => { const b = makeBody(kind, B, { shape: { ...makeBody(kind, B).shape, ...shape }, ...extra }); B.push(b); return b; };
const run = (bodies, objects) => buildScene({ version: 1, bodies, objects }, deps);
const vol = (r, id) => r.parts.filter((p) => p.bodyId === id).reduce((a, p) => a + p.solid.volume(), 0);
const errs = (r, id) => r.steps.filter((n) => n.bodyId === id).map((n) => `${n.level}:${n.msg}`).join(' | ');

// Two plates side by side, one cylinder through both.
const a = mk('box', { w: 40, d: 20, h: 3 }, { name: '板 A', pos: [-25, 0, 0] });
const b = mk('box', { w: 40, d: 20, h: 3 }, { name: '板 B', pos: [25, 0, 0] });
const full = 40 * 20 * 3;
const hole = mk('cylinder', { d: 8, h: 10 }, { name: '孔', op: 'cut', pos: [0, 0, -2], shape: { kind: 'cylinder', d: 8, h: 10, sides: 64 } });
// Make the cylinder reach both plates: 60 wide bar instead.
hole.shape = { kind: 'box', w: 60, d: 6, h: 10, r: 0 };
hole.pos = [0, 0, -2];

let r = run([a, b, hole]);
ok('no targets: both plates cut', vol(r, a.id) < full - 1 && vol(r, b.id) < full - 1, `${vol(r, a.id).toFixed(0)} / ${vol(r, b.id).toFixed(0)}`);

r = run([a, b, { ...hole, targets: { kind: 'bodies', ids: [a.id] } }]);
ok('targeting A: A cut, B untouched', vol(r, a.id) < full - 1 && Math.abs(vol(r, b.id) - full) < 1e-6, `${vol(r, a.id).toFixed(0)} / ${vol(r, b.id).toFixed(0)}`);
ok('targeting A: no complaints', errs(r, hole.id) === '', errs(r, hole.id));
ok('B keeps its box', (() => { const bb = r.parts.find((p) => p.bodyId === b.id).solid.boundingBox(); return Math.abs(bb.min[0] - 5) < 1e-6 && Math.abs(bb.max[0] - 45) < 1e-6; })());

r = run([a, b, { ...hole, targets: { kind: 'bodies', ids: ['gone'] } }]);
ok('deleted target: error, nothing cut', /error:.*已不存在/.test(errs(r, hole.id)) && Math.abs(vol(r, a.id) - full) < 1e-6 && Math.abs(vol(r, b.id) - full) < 1e-6, errs(r, hole.id));

r = run([a, { ...hole, targets: { kind: 'bodies', ids: [b.id] } }, b]);
ok('target after the tool: error, nothing cut', /error:.*排在它後面/.test(errs(r, hole.id)) && Math.abs(vol(r, b.id) - full) < 1e-6, errs(r, hole.id));

r = run([a, b, { ...hole, targets: { kind: 'bodies', ids: [] } }]);
ok('empty target list: error', /error:.*還沒有指定/.test(errs(r, hole.id)), errs(r, hole.id));

const cutA = { ...hole, op: 'cut', targets: { kind: 'bodies', ids: [hole.id] } };
r = run([a, hole, { ...cutA, id: 'c2' }]);
ok('a cut body as a target: error', /error:.*不是「加上」/.test(errs(r, 'c2')), errs(r, 'c2'));

r = run([a, { ...b, hidden: true }, { ...hole, targets: { kind: 'bodies', ids: [b.id] } }]);
ok('hidden target: warning, A untouched', /warn:.*沒有實體/.test(errs(r, hole.id)) && Math.abs(vol(r, a.id) - full) < 1e-6, errs(r, hole.id));

// Print object as the target.
const objs = [{ id: 'o1', name: '左件' }];
r = run([{ ...a, object: 'o1' }, b, { ...hole, targets: { kind: 'object', id: 'o1' } }], objs);
ok('object target: only its bodies cut', vol(r, a.id) < full - 1 && Math.abs(vol(r, b.id) - full) < 1e-6);
r = run([{ ...a, object: 'o1' }, b, { ...hole, targets: { kind: 'object', id: 'nope' } }], objs);
ok('missing object: error', /error:.*列印物件已不存在/.test(errs(r, hole.id)));

// Intersect with a target keeps the other body whole.
const keep = { ...hole, op: 'intersect', targets: { kind: 'bodies', ids: [a.id] } };
r = run([a, b, keep]);
ok('targeted intersect: A trimmed to the bar, B whole', vol(r, a.id) < full / 2 && vol(r, a.id) > 0 && Math.abs(vol(r, b.id) - full) < 1e-6, `${vol(r, a.id).toFixed(0)}`);

// Cleaning on load.
const n = normalizeProject({ version: 1, bodies: [a, b, { ...hole, targets: { kind: 'bodies', ids: [a.id, 5, null] } }, { ...hole, id: 'x', targets: { kind: 'weird' } }, { ...hole, id: 'y', targets: { kind: 'object', id: 'o1' } }] });
ok('normalize keeps string ids only', JSON.stringify(n.bodies[2].targets) === JSON.stringify({ kind: 'bodies', ids: [a.id] }));
ok('normalize drops unknown kinds', n.bodies[3].targets === undefined);
ok('normalize keeps object targets', n.bodies[4].targets.kind === 'object' && n.bodies[4].targets.id === 'o1');
process.exitCode = fails ? 1 : 0;
