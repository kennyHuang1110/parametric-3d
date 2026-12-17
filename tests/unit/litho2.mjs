import Module from '../../node_modules/manifold-3d/manifold.js';
import { defaultValues } from '../../lib/template.ts';
import t from '../../templates/lithophane/index.ts';
const M = await Module(); M.setup();
const base = defaultValues(t.params);
for (const ex of [{ curve: 0 }, { curve: 30 }, { curve: 90 }, { curve: 180 }, { curve: 360 }, { curve: 180, border: 0 }, { curve: 180, resolution: t.params.resolution.min }, { curve: 120, width: t.params.width.min }]) {
  const v = { ...base, ...ex };
  if (t.validate && t.validate(v) !== true) { console.log(JSON.stringify(ex), 'invalid'); continue; }
  const s = t.build({ v, M, text: null, images: {}, meshes: {} }).parts[0].solid;
  const m = s.getMesh(); let rmin = Infinity;
  for (let i = 0; i < m.vertProperties.length; i += m.numProp) rmin = Math.min(rmin, Math.hypot(m.vertProperties[i], m.vertProperties[i + 1]));
  const W = v.width, R = ex.curve ? W / (ex.curve * Math.PI / 180) : 0;
  console.log(JSON.stringify(ex).padEnd(48), s.status(), 'genus', s.genus(), 'tris', s.numTri(), 'vol', s.volume().toFixed(0), ex.curve ? `rmin-R ${(rmin - R).toFixed(4)}` : '');
}
