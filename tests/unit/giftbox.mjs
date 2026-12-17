import Module from '../../node_modules/manifold-3d/manifold.js';
import t from '../../templates/figure-gift-box/index.ts';
import fig from '../../templates/hide-figure/index.ts';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const text = (str, { size }) => str ? M.CrossSection.square([str.length * size * 0.9, size * 0.8], true) : M.CrossSection.square([0, 0]);
const sz = (s) => { const b = s.boundingBox(); return b.max.map((m, i) => (m - b.min[i]).toFixed(1)).join('x'); };
for (const ex of [{}, { figureHeight: 20, cols: 1, rows: 1 }, { figureHeight: 120, cols: 6, rows: 4 }, { name: '' }, { name: '親愛的王小明同學聖誕快樂喔喔喔', fontSize: 30 }]) {
  const parts = t.build({ v: { ...defaultValues(t.params), ...ex }, M, text, images: {} }).parts;
  console.log(JSON.stringify(ex).slice(0, 50).padEnd(50), parts.map((p) => `${p.name}:${p.solid.status()} ${sz(p.solid)} pcs${p.solid.decompose().length}`).join(' | '));
}
// Fit tests on the default box.
const v = defaultValues(t.params);
const [box, lid] = t.build({ v, M, text, images: {} }).parts;
const bb = box.solid.boundingBox(), lb = lid.solid.boundingBox();
// Put the lid back into the box: undo the layout shift (lid front at box front).
const W = bb.max[0] - bb.min[0];
const lidIn = lid.solid.translate([-(lb.min[0] + lb.max[0]) / 2, bb.min[1] - lb.min[1], 0]);
for (const dz of [0, 0.05, -0.05, 0.3]) {
  const z0 = (bb.max[2] - 1.2 - 1.6);
  console.log('lid at z0+' + dz, 'overlap', box.solid.intersect(lidIn.translate([0, 0, z0 + dz])).volume().toFixed(3));
}
// Lid can't lift out: moved up 0.5 it must hit the lip.
const z0 = bb.max[2] - 1.2 - 1.6;
for (const d of [0.2, 0.29, 0.32, 0.5]) console.log('lifted', d, 'overlap', box.solid.intersect(lidIn.translate([0, 0, z0 + d])).volume().toFixed(3));
console.log('lifted 0.5 overlap', box.solid.intersect(lidIn.translate([0, 0, z0 + 0.5])).volume().toFixed(3));
// Figures fit: every pose at 50 mm vs cell (W x D x height).
const K = Number(process.env.K ?? 1); const cellW = (0.62 * 50 + 4) * K, cellD = (0.5 * 50 + 4) * K, cavH = 50 * 1.03 + 3;
const misfit = [];
for (const { value: pose } of fig.params.pose.options) {
  const b = fig.build({ v: { ...defaultValues(fig.params), pose }, M, text: null, images: {} }).parts[0].solid.boundingBox();
  const s = b.max.map((m, i) => m - b.min[i]);
  const fits = (s[0] <= cellW && s[1] <= cellD) || (s[1] <= cellW && s[0] <= cellD);
  if (!fits || s[2] > cavH) misfit.push(`${pose} ${s.map((x) => x.toFixed(0)).join('x')}`);
}
console.log('cell', cellW.toFixed(1), 'x', cellD.toFixed(1), 'x', cavH.toFixed(1), '| not fitting at 100%:', misfit.join(', '));
