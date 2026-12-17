import Module from '../../node_modules/manifold-3d/manifold.js';
import { buildScene } from '../../lib/studio/build.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
import { defaultValues, normalizeValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const text = (str, { size }) => str ? M.CrossSection.square([[...str].length * size * 0.9, size * 0.75], true) : M.CrossSection.square([0, 0]);
const template = (id, values) => { throw new Error('no template ' + id); };
const tplMod = (await import('../../templates/storage-box/index.ts')).default;
const deps = { M, text, meshes: {}, template: (id, values) => { const v = normalizeValues(tplMod.params, values); return M.Manifold.union(tplMod.build({ v, M, text, images: {}, meshes: {} }).parts.map((p) => p.solid)); } };
const check = (label, bodies, expect) => {
  const t0 = performance.now();
  const out = buildScene({ version: 1, bodies }, deps);
  const vol = out.parts.reduce((s, p) => s + p.solid.volume(), 0);
  let ov = 0; for (let i = 0; i < out.parts.length; i++) for (let j = i + 1; j < out.parts.length; j++) ov += out.parts[i].solid.intersect(out.parts[j].solid).volume();
  const ok = expect === undefined || Math.abs(vol - expect) / Math.max(1, expect) < 0.01;
  console.log((ok ? 'ok  ' : 'BAD ') + label.padEnd(34), 'vol', vol.toFixed(1), expect !== undefined ? `(want ${expect.toFixed(1)})` : '', 'parts', out.parts.length, 'tools', out.tools.length, 'overlap', ov.toFixed(3), (performance.now() - t0).toFixed(0) + 'ms', out.notes.join(' | '));
  return out;
};
const B = [];
const box = (p) => makeBody('box', B, p);
// 1. two overlapping boxes: union volume, disjoint parts
check('union of two boxes', [box({ shape: { kind: 'box', w: 20, d: 20, h: 10, r: 0 } }), box({ pos: [10, 0, 0], shape: { kind: 'box', w: 20, d: 20, h: 10, r: 0 } })], 20 * 30 * 10);
// 2. box with a cylinder cut through
check('box minus cylinder hole', [box({ shape: { kind: 'box', w: 40, d: 40, h: 10, r: 0 } }), makeBody('cylinder', B, { op: 'cut', pos: [0, 0, -1], shape: { kind: 'cylinder', d: 10, h: 12, sides: 256 } })], 40 * 40 * 10 - Math.PI * 25 * 10);
// 3. order matters: cut BEFORE the second add does not affect it
check('cut then add (cut only hits earlier)', [box({ shape: { kind: 'box', w: 20, d: 20, h: 10, r: 0 } }), makeBody('box', B, { op: 'cut', shape: { kind: 'box', w: 100, d: 100, h: 100, r: 0 }, pos: [0, 0, -50] }), box({ pos: [50, 0, 0], shape: { kind: 'box', w: 10, d: 10, h: 10, r: 0 } })], 1000);
// 4. intersect: sphere ∩ box
check('intersect', [makeBody('sphere', B, { shape: { kind: 'sphere', d: 20 } }), makeBody('box', B, { op: 'intersect', shape: { kind: 'box', w: 40, d: 40, h: 10, r: 0 } })]);
// 5. hidden bodies skipped
check('hidden cut ignored', [box({ shape: { kind: 'box', w: 20, d: 20, h: 10, r: 0 } }), makeBody('box', B, { op: 'cut', hidden: true, shape: { kind: 'box', w: 100, d: 100, h: 100, r: 0 } })], 4000);
// 6. linear pattern 4 cubes 15 apart (no overlap)
check('linear pattern x4', [box({ shape: { kind: 'box', w: 10, d: 10, h: 10, r: 0 }, pattern: { kind: 'linear', n: 4, step: [15, 0, 0] } })], 4000);
// 7. circular pattern 6 holes in a disc
check('circular pattern 6 holes', [makeBody('cylinder', B, { shape: { kind: 'cylinder', d: 60, h: 5, sides: 128 } }), makeBody('cylinder', B, { op: 'cut', pos: [20, 0, -1], shape: { kind: 'cylinder', d: 6, h: 7, sides: 64 }, pattern: { kind: 'circular', n: 6, angle: 360, center: [0, 0] } })]);
// 8. mirror across x adds copy
check('mirror x', [box({ pos: [20, 0, 0], shape: { kind: 'box', w: 10, d: 10, h: 10, r: 0 }, mirror: 'x' })], 2000);
// 9. rotation + scale
const o9 = check('rotate 45 + scale 2', [box({ rot: [0, 0, 45], scale: [2, 1, 1], shape: { kind: 'box', w: 10, d: 10, h: 10, r: 0 } })], 2000);
// 10. rounded box, torus, cone, text
check('rounded box r=5', [box({ shape: { kind: 'box', w: 30, d: 20, h: 10, r: 5 } })], (30 * 20 - (4 - Math.PI) * 25) * 10);
check('torus', [makeBody('torus', B, { shape: { kind: 'torus', D: 30, d: 6 } })], 2 * Math.PI * Math.PI * 12 * 9);
check('cone', [makeBody('cone', B, {})], Math.PI * 100 * 20 / 3);
check('text', [makeBody('text', B, {})]);
// 11. template body
check('template storage-box', [makeBody('template', B, { shape: { kind: 'template', templateId: 'storage-box', values: {} } })]);
// 12. errors per body don't stop others
check('bad body reported', [box({}), makeBody('box', B, { shape: { kind: 'box', w: 0, d: 10, h: 10, r: 0 } }), makeBody('mesh', B, {})]);
// 13. colors kept: later add wins overlap
const o13 = check('later add wins overlap', [box({ color: '#ff0000', shape: { kind: 'box', w: 20, d: 20, h: 10, r: 0 } }), box({ color: '#00ff00', pos: [10, 0, 0], shape: { kind: 'box', w: 20, d: 20, h: 10, r: 0 } })]);
console.log('  part vols', o13.parts.map((p) => p.color + ':' + p.solid.volume().toFixed(0)).join(' '));
// 14. normalizeProject round trip + garbage
console.log('normalize', normalizeProject(JSON.parse(JSON.stringify({ version: 1, bodies: [box({}), { shape: { kind: 'nope' } }, { shape: { kind: 'box', w: 5 }, pos: 'x' }] })))?.bodies.map((b) => `${b.shape.kind}:${JSON.stringify(b.pos)}:${b.shape.w}/${b.shape.h}`), normalizeProject(null), normalizeProject({ bodies: 3 }));
