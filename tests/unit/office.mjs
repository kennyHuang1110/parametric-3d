import Module from '../../node_modules/manifold-3d/manifold.js';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const { Manifold } = M;
const text = (str, { size }) => str ? M.CrossSection.square([[...str].length * size * 0.9, size * 0.75], true) : M.CrossSection.square([0, 0]);
const run = async (id, cases, check) => {
  const t = (await import(`../../templates/${id}/index.ts`)).default;
  for (const ex of cases) {
    const v = { ...defaultValues(t.params), ...ex };
    const val = t.validate?.(v); if (val && val !== true) { console.log(id, JSON.stringify(ex), 'INVALID', val); continue; }
    const t0 = performance.now();
    const parts = t.build({ v, M, text, images: {} }).parts;
    const ms = (performance.now() - t0).toFixed(0);
    const probs = [];
    for (const p of parts) { if (p.solid.status() !== 'NoError' || p.solid.isEmpty()) probs.push(p.name + ' bad'); const n = p.solid.decompose().length; if (n > 1 && !p.name.includes('文字')) probs.push(`${p.name} ${n} bodies`); }
    const objs = [...new Set(parts.map((p) => p.object))];
    const objSolid = (o) => Manifold.union(parts.filter((p) => p.object === o).map((p) => p.solid));
    for (let i = 0; i < objs.length; i++) for (let j = i + 1; j < objs.length; j++) { const x = objSolid(objs[i]).intersect(objSolid(objs[j])).volume(); if (x > 1e-6) probs.push(`${objs[i]}∩${objs[j]}=${x.toFixed(2)}`); }
    for (const o of objs) { const s = parts.filter((p) => p.object === o); for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) { const x = s[i].solid.intersect(s[j].solid).volume(); if (x > 1e-6) probs.push(`overlap ${s[i].name}/${s[j].name} ${x.toFixed(2)}`); } }
    const all = Manifold.union(parts.map((p) => p.solid)); const bb = all.boundingBox();
    if (Math.abs(bb.min[2]) > 1e-6) probs.push('minZ ' + bb.min[2]);
    for (const o of objs) { const b = objSolid(o).boundingBox(); if (b.min[2] > 1e-6) probs.push(`${o} floats ${b.min[2].toFixed(3)}`); }
    const extra = check ? check(v, parts) : '';
    console.log(id, JSON.stringify(ex), ms + 'ms', 'bed', (bb.max[0] - bb.min[0]).toFixed(0) + 'x' + (bb.max[1] - bb.min[1]).toFixed(0) + 'x' + (bb.max[2] - bb.min[2]).toFixed(0), 'vol', (all.volume() / 1000).toFixed(1) + 'cm3', probs.join('; ') || 'ok', extra);
  }
};
const phoneCheck = (v, parts) => {
  const body = parts.find((p) => p.name === '立架').solid;
  const th = v.angle * Math.PI / 180, cot = 1 / Math.tan(th);
  let textZone = 2;
  if (v.label) { const w = [...v.label].length * v.fontSize * 0.9; const k = Math.min(1, (v.width - 8) / w); textZone = v.fontSize * 0.75 * k + 8; }
  const seat = v.slot ? Math.max(6, 27 * Math.sin(th)) : 6, lipTop = seat + 10;
  const yLip = v.slot ? textZone + (lipTop + 1) * cot + 1 : textZone;
  const y0 = yLip + 4 + v.thickness + 1;
  const phone = Manifold.cube([v.width * 0.9, v.thickness, 150]).translate([-v.width * 0.45, -v.thickness, 0]).rotate([-(90 - v.angle), 0, 0]).translate([0, y0, seat]);
  const ov = (dy, dz) => phone.translate([0, dy, dz]).intersect(body).volume();
  return `phone: overlap ${ov(0, 0).toFixed(3)}, seat ${ov(0, -0.3) > 0 ? 'touch' : 'GAP'}, back ${ov(0.3, 0) > 0 ? 'touch' : 'GAP'}, lip ${ov(-1.5, 0.5) > 0 ? 'holds' : 'NO LIP'}`;
};
await run('phone-stand', [{}, { slot: false }, { label: '' }, { angle: 50 }, { angle: 80, thickness: 20 }, { width: 160, support: 140, thickness: 6 }, { width: 50, support: 40, slot: false, label: '' }, { label: '很長很長的一句話很長很長的一句話' }], phoneCheck);
await run('desk-nameplate', [{}, { title: '' }, { name: '' }, { tilt: 0 }, { tilt: 30, width: 250 }, { name: 'Alexander Hamilton', nameSize: 40 }, { width: 90, name: 'Alexander Hamilton', title: 'Secretary of the Treasury' }, { palette: 'custom', bodyColor: '#000000' }], (v, parts) => {
  const plate = parts.find((p) => p.name === '名牌').solid, holder = parts.find((p) => p.name === '底座').solid;
  const pb = plate.boundingBox();
  // Insert plate: stand it up (bottom edge down), lean by tilt, drop into the slot centre.
  const t = v.tilt * Math.PI / 180;
  let up = plate.translate([0, -pb.min[1], 0]).translate([0, 0, -1.7]).rotate([90, 0, 0]).rotate([-v.tilt, 0, 0]); // plate face toward -y, leaning back
  const hb = holder.boundingBox();
  const cy = (hb.min[1] + hb.max[1]) / 2;
  // slot bottom
  const H = 16, INS = 10;
  up = up.translate([0, cy - INS * Math.sin(t) / 2, H - INS * Math.cos(t) + 0.3]);
  const hit = up.intersect(holder).volume();
  const loose = [-0.3, 0.3].map((dy) => up.translate([dy * Math.cos(t), dy * -Math.sin(t) * 0, 0]).intersect(holder).volume());
  return `insert overlap ${hit.toFixed(3)}`;
});
await run('desk-calendar', [{}, { textStyle: 'inlay' }, { name: '王小明的桌曆' }, { months: 'en', cube: 20 }, { months: 'num', cube: 50, textStyle: 'inlay', name: 'X' }, { layout: 'display' }, { layout: 'display', name: 'Hi', cube: 50 }]);
