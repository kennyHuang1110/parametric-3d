import Module from '../../node_modules/manifold-3d/manifold.js';
import { defaultValues } from '../../lib/template.ts';
import { parseMeshFile } from '../../lib/mesh-import.ts';
import { parseBatch, batchTemplate } from '../../lib/batch.ts';
import { normalizeProject } from '../../lib/studio/types.ts';
import { dimValid, freedom, roundLoop, circleLoop, solveSketch, rectLoop, dimsAfterInsert } from '../../lib/studio/sketch.ts';
import litho from '../../templates/lithophane/index.ts';
import plate from '../../templates/desk-nameplate/index.ts';
const M = await Module(); M.setup();
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const J = JSON.stringify;
const text = (s, { size }) => (s ? M.CrossSection.square([s.length * size * 0.9, size * 0.8], true) : M.CrossSection.square([0, 0]));

// Lithophane: bending keeps the volume (shell R..R+t: ratio ≈ 1 + t/2R); the old fan bottom added a wedge.
const base = defaultValues(litho.params);
const vol = (ex) => litho.build({ v: { ...base, ...ex }, M, text, images: {}, meshes: {} }).parts[0].solid;
const flat = vol({ curve: 0 }), c90 = vol({ curve: 90 }), c180 = vol({ curve: 180 });
const W = flat.boundingBox().max[0] - flat.boundingBox().min[0];
const R180 = W / Math.PI;
ok('litho curved volume ≈ flat', Math.abs(c90.volume() / flat.volume() - 1) < 0.05 && Math.abs(c180.volume() / flat.volume() - 1) < 0.08, `flat ${flat.volume().toFixed(0)} 90° ${c90.volume().toFixed(0)} 180° ${c180.volume().toFixed(0)}`);
const bb = c180.boundingBox();
const inner = Math.min(...[0, 1].map((a) => Math.max(Math.abs(bb.min[a]), Math.abs(bb.max[a]))));
ok('litho 180° valid, genus 0', c180.status() === 'NoError' && c180.genus() === 0, `tris ${c180.numTri()} flat tris ${flat.numTri()}`);
// Nothing closer to the axis than R (the image shell sits at R..R+t).
const mesh = c180.getMesh(); let rmin = Infinity;
for (let i = 0; i < mesh.vertProperties.length; i += mesh.numProp) rmin = Math.min(rmin, Math.hypot(mesh.vertProperties[i], mesh.vertProperties[i + 1]));
ok('litho 180°: no material inside radius R', rmin > R180 - 0.01, `rmin ${rmin.toFixed(2)} R ${R180.toFixed(2)}`);

// Nameplate width
const pv = defaultValues(plate.params);
ok('nameplate width 20 refused', typeof plate.validate({ ...pv, width: 20 }) === 'string');
const p40 = plate.build({ v: { ...pv, width: 40 }, M, text, images: {}, meshes: {} }).parts;
ok('nameplate width 40 builds', plate.validate({ ...pv, width: 40 }) === true && p40.every((p) => p.solid.status() === 'NoError' && p.solid.volume() > 0));

// Project cleaning
const n = normalizeProject({ bodies: [
  { shape: { kind: 'box', w: 'x', d: NaN, h: 1e9 }, pattern: { kind: 'linear', n: 3 }, op: 'constructor', color: 'red' },
  { shape: { kind: 'toString' } },
  { shape: { kind: 'cylinder' }, pattern: { kind: 'circular', n: 1e9 } },
  { shape: { kind: 'sketch', loops: [[[0, 0, 0], [null], [10, 0, 0], [10, 10, 0]]], dims: [{ loop: 0, edge: 1, len: 5 }], mode: 'bogus', h: -3 } },
  { shape: { kind: 'template', templateId: 5, values: [1] } },
] });
const [box, cyl, sk, tp] = n.bodies;
ok('bad kind dropped', n.bodies.length === 4);
ok('box fields cleaned', J([box.shape.w, box.shape.d, box.shape.h]) === J([30, 20, 320]) && box.op === 'add' && /^#/.test(box.color), J(box.shape));
ok('linear pattern gets a step', J(box.pattern) === J({ kind: 'linear', n: 3, step: [20, 0, 0] }));
ok('circular pattern clamped + centre', cyl.pattern.n === 100 && J(cyl.pattern.center) === '[0,0]');
ok('sketch: dropped point clears dims, fields cleaned', sk.shape.loops[0].length === 3 && sk.shape.dims.length === 0 && sk.shape.mode === 'extrude' && sk.shape.h === 0.2, J(sk.shape));
ok('template shape cleaned', tp.shape.templateId === 'storage-box' && J(tp.shape.values) === '{}');

// Batch: a "name" parameter
const sch = plate.params;
let r = parseBatch('name,title\nAlice,Eng\nBob,PM', sch, pv, (i) => `p${i}`);
ok('name is the parameter when the template has one', !r.error && r.rows[0].values.name === 'Alice' && r.rows[1].values.name === 'Bob', J(r.rows.map((x) => [x.name, x.values.name])));
r = parseBatch('name,name,title\nfile1,Alice,Eng', sch, pv, (i) => `p${i}`);
ok('old CSV with name twice: file name, then parameter', r.rows[0].name === 'file1' && r.rows[0].values.name === 'Alice', J(r.rows[0]));
r = parseBatch(batchTemplate(sch, [{ name: 'f1', values: { ...pv, name: 'Zed' } }]), sch, pv, (i) => `p${i}`);
ok('template CSV round-trips', !r.error && r.rows[0].name === 'f1' && r.rows[0].values.name === 'Zed', r.error ?? J([r.rows[0].name, r.rows[0].values.name]));

// Sketch validation
const sq = rectLoop(10, 10);
ok('string loop index rejected', !dimValid({ kind: 'dist', a: { loop: '0', pt: 2 }, b: { loop: 0, pt: 0 }, val: 3 }, [sq]));
ok('angle at CENTER rejected', !dimValid({ kind: 'angle', loop: 0, pt: -1, deg: 90 }, [sq]));
// freedom: a centre ties only the extreme points
const five = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [5, 12, 0], [0, 10, 0]];
// pin square corners: len/h/v + origin dy + centre dx… use explicit dims from the review
const dims = [{ loop: 0, edge: 0, len: 10 }, { kind: 'h', loop: 0, edge: 0 }, { kind: 'v', loop: 0, edge: 1 }, { kind: 'v', loop: 0, edge: 4 }, { kind: 'dist', a: { loop: 0, pt: 1 }, b: { loop: 0, pt: 2 }, val: 10 }, { kind: 'dist', a: { loop: 0, pt: 0 }, b: { loop: 0, pt: 4 }, val: 10 }, { kind: 'dy', a: { loop: -1, pt: 0 }, b: { loop: 0, pt: 0 }, val: 0 }, { kind: 'dx', a: { loop: -1, pt: 0 }, b: { loop: 0, pt: -1 }, val: 5 }];
const fr = freedom([five], dims, []);
ok('freedom: only the free top point is free', fr.dof === 2 && J(fr.free[0]) === J([false, false, false, true, false]), J(fr));
// rectangle centre still fully fixes a locked rect
const rc = rectLoop(30, 20);
const fr2 = freedom([rc], [{ loop: 0, edge: 0, len: 30 }, { loop: 0, edge: 1, len: 20 }, { kind: 'sym', a: { loop: 0, pt: -1 }, b: { loop: 0, pt: -1 }, axis: 'y' }, { kind: 'sym', a: { loop: 0, pt: -1 }, b: { loop: 0, pt: -1 }, axis: 'x' }], [{ loop: 0, a: 0, b: 1, axis: 'h' }, { loop: 0, a: 1, b: 2, axis: 'v' }, { loop: 0, a: 2, b: 3, axis: 'h' }, { loop: 0, a: 3, b: 0, axis: 'v' }]);
ok('locked, centred rect: 0 dof', fr2.dof === 0, J(fr2));
const rl = roundLoop(circleLoop(20));
ok('circle outline has no repeated closing point', Math.hypot(rl[0][0] - rl.at(-1)[0], rl[0][1] - rl.at(-1)[1]) > 1e-6, rl.length);

// STL: binary with trailing bytes and a "solid" header
const tri = (buf, o, v) => v.forEach((x, k) => new DataView(buf).setFloat32(o + 12 + k * 4, x, true));
const mk = (extra, header) => { const n = 4; const b = new ArrayBuffer(84 + n * 50 + extra); new Uint8Array(b).set(new TextEncoder().encode(header)); new DataView(b).setUint32(80, n, true);
  const P = [[0,0,0],[1,0,0],[0,1,0],[0,0,1]], F = [[0,2,1],[0,1,3],[1,2,3],[0,3,2]];
  F.forEach((f, i) => tri(b, 84 + i * 50, f.flatMap((j) => P[j]))); return b; };
for (const [extra, h] of [[0, 'solid exported'], [7, 'solid foo'], [3, 'binary']]) {
  try { const m = parseMeshFile('t.stl', mk(extra, h)); ok(`binary STL (+${extra} bytes, "${h}")`, m.indices.length === 12, m.indices.length); }
  catch (e) { ok(`binary STL (+${extra} bytes, "${h}")`, false, e.message); }
}
const ascii = 'solid t\n' + [[0,0,0,1,0,0,0,1,0]].map((v) => `facet normal 0 0 1\nouter loop\nvertex ${v.slice(0,3).join(' ')}\nvertex ${v.slice(3,6).join(' ')}\nvertex ${v.slice(6).join(' ')}\nendloop\nendfacet`).join('\n') + '\nendsolid t\n';
try { const m = parseMeshFile('a.stl', new TextEncoder().encode(ascii).buffer); ok('ASCII STL still read', m.indices.length === 3); } catch (e) { ok('ASCII STL still read', false, e.message); }

console.log(fails ? `${fails} FAIL` : 'all ok');
