// Colour by height, change exactly on a flat face (feedback case): two key tags, plate 30 × 16 × 2 with a
// 0.8 mm letter on top, change at Z 1.8 (through the plate), 2.0 (on the plate top) and 2.2 (through the
// letters). Each band must be a closed solid with no zero-thickness sheet on the cut plane.
import Module from '../../node_modules/manifold-3d/manifold.js';
import { buildScene } from '../../lib/studio/build.ts';
import { makeBody } from '../../lib/studio/types.ts';
import { splitBands } from '../../lib/studio/colors.ts';
const M = await Module(); M.setup();
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const text = (s, { size }) => M.CrossSection.square([size * 0.7, size * 0.8], true); // stand-in glyph, 7 × 8 mm
const B = [];
const mk = (kind, shape, extra) => { const b = makeBody(kind, B, { shape: { ...makeBody(kind, B).shape, ...shape }, ...extra }); B.push(b); return b; };
for (const [obj, x] of [['A', -19], ['B', 19]]) {
  mk('box', { w: 30, d: 16, h: 2, r: 3 }, { name: `${obj} 底板`, pos: [x, 0, 0], object: obj });
  mk('text', { text: obj, size: 10, depth: 0.8 }, { name: `${obj} 字母`, pos: [x, 0, 2], object: obj });
}
const project = { version: 1, bodies: B, objects: [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }] };
const scene = buildScene(project, { M, text, meshes: {}, template: () => M.Manifold.cube([1, 1, 1]) });

/** Area of triangles lying on z, split by facing (up / down). */
function onPlane(solid, z) {
  const m = solid.getMesh();
  let up = 0, down = 0;
  for (let t = 0; t < m.triVerts.length; t += 3) {
    const v = [0, 1, 2].map((k) => m.triVerts[t + k] * m.numProp);
    if (!v.every((i) => Math.abs(m.vertProperties[i + 2] - z) < 1e-6)) continue;
    const [a, b, c] = v.map((i) => [m.vertProperties[i], m.vertProperties[i + 1]]);
    const area = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    if (area > 0) up += area; else down -= area;
  }
  return { up, down };
}

const letter = 7 * 8; // footprint mm²
for (const obj of ['A', 'B']) {
  const solids = scene.parts.filter((p) => B.find((b) => b.id === p.bodyId).object === obj).map((p) => p.solid);
  const total = M.Manifold.union(solids).volume();
  for (const z of [1.8, 2.0, 2.2]) {
    const plan = { mode: 'height', base: '#1f3a2a', changes: [{ z, color: '#e6cba0' }], firstH: 0.2, layerH: 0.2 };
    const bands = splitBands(M, solids, plan);
    const [lo, hi] = bands.map((b) => b.solid);
    ok(`${obj} z=${z}: two bands, both valid solids`, bands.length === 2 && lo.status() === 'NoError' && hi.status() === 'NoError');
    ok(`${obj} z=${z}: volumes add up to the model`, Math.abs(lo.volume() + hi.volume() - total) < 1e-6, `${lo.volume().toFixed(3)} + ${hi.volume().toFixed(3)} vs ${total.toFixed(3)}`);
    const top = onPlane(hi, z), bottom = onPlane(lo, z);
    ok(`${obj} z=${z}: upper band has no up-facing sheet on the cut plane`, top.up < 1e-6, `up ${top.up.toFixed(2)} mm²`);
    ok(`${obj} z=${z}: lower band has no down-facing sheet on the cut plane`, bottom.down < 1e-6, `down ${bottom.down.toFixed(2)} mm²`);
    ok(`${obj} z=${z}: upper band's floor is as wide as what crosses the plane`, Math.abs(top.down - (z < 2 ? 472.19 : letter)) < 0.5, `down ${top.down.toFixed(2)} mm²`);
    ok(`${obj} z=${z}: the upper band is one piece`, hi.decompose().length === 1);
  }
  const at2 = splitBands(M, solids, { mode: 'height', base: '#000000', changes: [{ z: 2, color: '#ffffff' }], firstH: 0.2, layerH: 0.2 });
  ok(`${obj} z=2.0: the upper band is exactly the letter`, Math.abs(at2[1].solid.volume() - letter * 0.8) < 1e-6, at2[1].solid.volume().toFixed(4));
}
// Mirror case: a down-facing face on the cut (a 30 × 16 plate from Z 2 to 4 resting on a 6 × 6 post).
{
  const post = M.Manifold.cube([6, 6, 2], true).translate([0, 0, 1]);
  const plate = M.Manifold.cube([30, 16, 2], true).translate([0, 0, 3]);
  const [lo, hi] = splitBands(M, [post, plate], { mode: 'height', base: '#000000', changes: [{ z: 2, color: '#ffffff' }], firstH: 0.2, layerH: 0.2 }).map((b) => b.solid);
  const a = onPlane(lo, 2), b = onPlane(hi, 2);
  ok('overhang on the cut: lower band is just the post (no down-facing sheet)', Math.abs(lo.volume() - 72) < 1e-6 && a.down < 1e-6 && Math.abs(a.up - 36) < 1e-6, JSON.stringify(a));
  ok('overhang on the cut: upper band is the plate, floor 480 mm², no up-facing sheet', Math.abs(hi.volume() - 960) < 1e-6 && b.up < 1e-6 && Math.abs(b.down - 480) < 1e-6, JSON.stringify(b));
}
process.exitCode = fails ? 1 : 0;
