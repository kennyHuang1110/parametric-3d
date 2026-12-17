import Module from '../../node_modules/manifold-3d/manifold.js';
import t from '../../templates/hide-figure/index.ts';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const extras = [{}, { height: 20, limbs: 70 }, { height: 20, limbs: 160 }, { headSize: 150 }, { headSize: 70 }, { mirror: true }, { height: 120, limbs: 160, headSize: 150 }];
let n = 0, bad = 0;
for (const { value: pose } of t.params.pose.options) for (const ex of extras) {
  n++;
  const parts = t.build({ v: { ...defaultValues(t.params), pose, ...ex }, M, text: null, images: {} }).parts;
  const msgs = [];
  for (const p of parts) {
    const pcs = p.solid.decompose();
    if (p.solid.status() !== 'NoError' || pcs.length !== 1) msgs.push(`${p.name} pieces ${pcs.length} [${pcs.map((q) => q.volume().toFixed(3)).join(',')}]`);
  }
  if (parts[1]) { const ov = parts[0].solid.intersect(parts[1].solid).volume(); if (ov > 0.01) msgs.push(`overlap ${ov.toFixed(3)}`); }
  const b = parts[0].solid.boundingBox();
  const bottom = parts[0].solid.slice(b.min[2] + 0.05).area();
  if (bottom < 0.5) msgs.push(`tiny contact ${bottom.toFixed(2)} mm2`);
  if (msgs.length) { bad++; console.log(pose, JSON.stringify(ex), msgs.join(' | ')); }
}
console.log(`${n} pose variants, ${bad} with issues`);
