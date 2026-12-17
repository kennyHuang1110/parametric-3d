import Module from '../../node_modules/manifold-3d/manifold.js';
import t from '../../templates/mesh-prep/index.ts';
import { parseMeshFile } from '../../lib/mesh-import.ts';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const text = () => M.CrossSection.square([0, 0]);
const big = M.Manifold.union([M.Manifold.sphere(0.5, 400), M.Manifold.sphere(0.3, 300).translate([0, 0, 0.7])]); // unit-ish like AI output
const g = big.getMesh(); const soup = new Float32Array(g.triVerts.length * 3);
for (let i = 0; i < g.triVerts.length; i++) for (let k = 0; k < 3; k++) soup[i * 3 + k] = g.vertProperties[g.triVerts[i] * g.numProp + k];
const n = soup.length / 9, b = new ArrayBuffer(84 + 50 * n), dv = new DataView(b); dv.setUint32(80, n, true);
for (let i = 0; i < n; i++) { if (i % 50 === 0) continue; for (let k = 0; k < 9; k++) dv.setFloat32(84 + i * 50 + 12 + k * 4, soup[i * 9 + k], true); } // every 50th triangle zeroed = degenerate hole
let t0 = performance.now(); const raw = parseMeshFile('big.stl', b, 'big'); console.log('parse', n, 'tris', (performance.now() - t0).toFixed(0), 'ms');
for (const detail of [100, 160, 240]) {
  t0 = performance.now();
  const out = t.build({ v: { ...defaultValues(t.params), detail }, M, text, images: {}, meshes: { model: raw } });
  const s = out.parts[0].solid;
  console.log('detail', detail, (performance.now() - t0).toFixed(0), 'ms', 'tris', s.numTri(), 'vol ratio', (s.volume() / big.volume() / (60 / 1.3) ** 3).toFixed(3), out.notes.join(' / '));
  t0 = performance.now(); t.build({ v: { ...defaultValues(t.params), detail, base: 'round' }, M, text, images: {}, meshes: { model: raw } }); console.log('  cached rebuild', (performance.now() - t0).toFixed(0), 'ms');
}
