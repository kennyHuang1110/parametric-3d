import Module from '../../node_modules/manifold-3d/manifold.js';
import t from '../../templates/hide-figure/index.ts';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
console.log('poses:', t.params.pose.options.length);
for (const pose of ['rope', 'magnifier', 'read', 'carry']) for (const ex of [{}, { mirror: true }, { height: 20 }]) {
  const parts = t.build({ v: { ...defaultValues(t.params), pose, ...ex }, M, text: null, images: {} }).parts;
  const [fig, prop] = parts;
  const fb = fig.solid.boundingBox(), pb = prop.solid.boundingBox();
  const sz = (b) => b.max.map((m, i) => (m - b.min[i]).toFixed(1)).join('x');
  console.log(pose.padEnd(9), JSON.stringify(ex).padEnd(16), prop.name, 'object', prop.object, '| prop', sz(pb), 'minZ', pb.min[2].toFixed(2), 'gap', (pb.min[0] - fb.max[0]).toFixed(1), 'bottom mm2', prop.solid.slice(0.05).area().toFixed(1));
}
