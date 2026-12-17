import Module from '../../node_modules/manifold-3d/manifold.js';
import t from '../../templates/mesh-prep/index.ts';
import { parseMeshFile } from '../../lib/mesh-import.ts';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const text = (str, { size }) => str ? M.CrossSection.square([[...str].length * size * 0.9, size * 0.75], true) : M.CrossSection.square([0, 0]);
const soupOf = (m) => { const g = m.getMesh(); const out = []; for (const i of g.triVerts) for (let k = 0; k < 3; k++) out.push(g.vertProperties[i * g.numProp + k]); return out; };
const binStl = (soup) => { const n = soup.length / 9, b = new ArrayBuffer(84 + 50 * n), dv = new DataView(b); dv.setUint32(80, n, true); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) dv.setFloat32(84 + i * 50 + 12 + k * 4, soup[i * 9 + k], true); return b; };
const asciiStl = (soup) => { let s = 'solid x\n'; for (let i = 0; i < soup.length; i += 9) { s += 'facet normal 0 0 0\nouter loop\n'; for (let c = 0; c < 3; c++) s += `vertex ${soup[i + c * 3]} ${soup[i + c * 3 + 1]} ${soup[i + c * 3 + 2]}\n`; s += 'endloop\nendfacet\n'; } return new TextEncoder().encode(s + 'endsolid x\n').buffer; };
const obj = (soup, skipEvery = 0) => { let s = '', f = ''; let vi = 1; for (let i = 0; i < soup.length; i += 9) { if (skipEvery && (i / 9) % skipEvery === 0) continue; for (let c = 0; c < 3; c++) s += `v ${soup[i + c * 3]} ${soup[i + c * 3 + 1]} ${soup[i + c * 3 + 2]}\n`; f += `f ${vi}/1/1 ${vi + 1}//2 ${vi + 2}\n`; vi += 3; } return new TextEncoder().encode(s + f).buffer; };
const glb = (soup) => { // Y-up: store (x, z, -y), node scale 2
  const n = soup.length / 3, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = soup[i * 3] / 2; pos[i * 3 + 1] = soup[i * 3 + 2] / 2; pos[i * 3 + 2] = -soup[i * 3 + 1] / 2; }
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ children: [1] }, { mesh: 0, scale: [2, 2, 2] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: n, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: pos.byteLength }], buffers: [{ byteLength: pos.byteLength }] };
  let js = new TextEncoder().encode(JSON.stringify(json)); const jl = Math.ceil(js.length / 4) * 4; const jp = new Uint8Array(jl).fill(32); jp.set(js);
  const total = 12 + 8 + jl + 8 + pos.byteLength, b = new ArrayBuffer(total), dv = new DataView(b), u8 = new Uint8Array(b);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(jp, 20);
  dv.setUint32(20 + jl, pos.byteLength, true); dv.setUint32(24 + jl, 0x004e4942, true); u8.set(new Uint8Array(pos.buffer), 28 + jl);
  return b;
};
// Test shapes (z-up, mm): a box-with-sphere figure.
const fig = M.Manifold.union([M.Manifold.cube([20, 14, 30]), M.Manifold.sphere(9, 48).translate([10, 7, 38])]).refineToLength(1.5);
const figSoup = soupOf(fig);
const inv = []; for (let i = 0; i < figSoup.length; i += 9) inv.push(...figSoup.slice(i, i + 3), ...figSoup.slice(i + 6, i + 9), ...figSoup.slice(i + 3, i + 6));
const overl = [...soupOf(M.Manifold.sphere(10, 32)), ...soupOf(M.Manifold.sphere(10, 32).translate([12, 0, 0]))]; // two shells overlapping
const plane = soupOf(M.Manifold.cube([20, 20, 1])).filter(() => true); const sheet = []; for (let i = 0; i < plane.length; i += 9) { if (plane[i + 2] === 1 && plane[i + 5] === 1 && plane[i + 8] === 1) sheet.push(...plane.slice(i, i + 9)); } // single open sheet
const files = {
  'good.stl': binStl(figSoup), 'ascii.stl': asciiStl(figSoup), 'holes.obj': obj(figSoup, 7), 'yup.glb': glb(figSoup),
  'inverted.stl': binStl(inv), 'overlap.stl': binStl(overl), 'sheet.stl': binStl(sheet),
};
const want = fig.volume(), wantH = 47; const wantOv = M.Manifold.union([M.Manifold.sphere(10, 32), M.Manifold.sphere(10, 32).translate([12, 0, 0])]).volume();
for (const [name, buf] of Object.entries(files)) {
  let raw;
  try { raw = parseMeshFile(name, buf, name); } catch (e) { console.log(name, 'PARSE FAIL', e.message); continue; }
  for (const ex of [{}, { repair: 'rebuild' }]) {
    const v = { ...defaultValues(t.params), sizeBy: 'scale', ...ex };
    const t0 = performance.now();
    let out;
    try { out = t.build({ v, M, text, images: {}, meshes: { model: raw } }); } catch (e) { console.log(name, JSON.stringify(ex), 'THROW', e.message); continue; }
    const s = out.parts[0].solid, bb = s.boundingBox();
    console.log(name.padEnd(13), (ex.repair ?? 'auto').padEnd(8), 'tris in', raw.indices.length / 3, '→ vol', (s.volume() / (name === 'overlap.stl' ? wantOv : want) * 100).toFixed(1) + '%', 'h', (bb.max[2] - bb.min[2]).toFixed(1), 'pieces', s.decompose().length, (performance.now() - t0).toFixed(0) + 'ms', out.notes.join(' / '));
  }
}
// Feature checks on the good model.
const raw = parseMeshFile('good.stl', files['good.stl'], 'g');
for (const ex of [{ base: 'round', label: 'Hello' }, { base: 'rect', label: '你好', margin: 0 }, { loop: true }, { cut: 5 }, { up: 'y', spin: 45, tilt: 20 }, { sizeBy: 'longest', size: 100 }, { maxTris: '50000', detail: 320, repair: 'rebuild' }, { cut: 100 }]) {
  const v = { ...defaultValues(t.params), ...ex };
  try {
    const out = t.build({ v, M, text, images: {}, meshes: { model: raw } });
    const all = M.Manifold.union(out.parts.map((p) => p.solid)); const bb = all.boundingBox();
    let ov = 0; for (let i = 0; i < out.parts.length; i++) for (let j = i + 1; j < out.parts.length; j++) ov += out.parts[i].solid.intersect(out.parts[j].solid).volume();
    console.log(JSON.stringify(ex), 'size', [0, 1, 2].map((k) => (bb.max[k] - bb.min[k]).toFixed(1)).join('x'), 'minZ', bb.min[2].toFixed(2), 'bodies', all.decompose().length, 'overlap', ov.toFixed(3), 'tris', all.numTri(), out.parts.map((p) => p.name).join(','));
  } catch (e) { console.log(JSON.stringify(ex), 'THROW', e.message); }
}
// Sample (no model)
const out = t.build({ v: defaultValues(t.params), M, text, images: {}, meshes: {} });
console.log('sample', out.parts[0].solid.status(), out.parts[0].solid.decompose().length, out.notes);
