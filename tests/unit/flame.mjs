// 小火苗 (an original flame figure): closed parts that do not overlap, stands on the bed, prints upright.
import Module from '../../node_modules/manifold-3d/manifold.js';
import { defaultValues } from '../../lib/template.ts';
import { toNote } from '../../lib/notes.ts';
const M = await Module(); M.setup();
const { Manifold } = M;
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const t = (await import('../../templates/flame-buddy/index.ts')).default;
function build(extra = {}) {
  const v = { ...defaultValues(t.params), ...extra };
  const out = t.build({ v, M, text: () => M.CrossSection.compose([]), images: {}, meshes: {} });
  const probs = [];
  for (const p of out.parts) if (p.solid.status() !== 'NoError' || p.solid.isEmpty()) probs.push(`${p.name} not a closed solid`);
  for (let i = 0; i < out.parts.length; i++) for (let j = i + 1; j < out.parts.length; j++) { const x = out.parts[i].solid.intersect(out.parts[j].solid).volume(); if (x > 1e-3) probs.push(`${out.parts[i].name}∩${out.parts[j].name} ${x.toFixed(3)}`); }
  const all = Manifold.union(out.parts.map((p) => p.solid)), bb = all.boundingBox();
  if (Math.abs(bb.min[2]) > 1e-6) probs.push(`min z ${bb.min[2]}`);
  // The flame itself (outer + inner) is one piece; the face and the dish are separate parts that must sit against it.
  const body = Manifold.union(out.parts.filter((p) => p.name === '外焰' || p.name === '內焰').map((p) => p.solid));
  // Parts that only share a surface are not welded by a union, so "one piece" is checked part by part.
  const outerPart = out.parts.find((p) => p.name === '外焰').solid, innerPart = out.parts.find((p) => p.name === '內焰')?.solid;
  if (outerPart.decompose().length !== 1) probs.push(`outer flame is ${outerPart.decompose().length} pieces`);
  if (innerPart && (innerPart.decompose().length !== 1 || innerPart.translate([0, 0.05, 0]).intersect(outerPart).volume() < 1e-3)) probs.push('inner flame is not set into the outer one');
  for (const p of out.parts.filter((q) => q.name === '臉' || q.name === '碟子')) {
    for (const piece of p.solid.decompose()) {
      // Nudged 0.05 mm toward the flame (back for the face, up for the dish), every piece must bite into it.
      const nudged = piece.translate(p.name === '臉' ? [0, 0.05, 0] : [0, 0, 0.05]);
      if (nudged.intersect(body).volume() < 1e-4) probs.push(`${p.name} has a piece not touching the flame`);
    }
  }
  return { v, parts: out.parts, part: (n) => out.parts.find((p) => p.name === n)?.solid, notes: (out.notes ?? []).map(toNote), probs, all, size: [0, 1, 2].map((k) => bb.max[k] - bb.min[k]), objects: new Set(out.parts.map((p) => p.object)).size };
}
const fine = (r) => r.probs.length === 0;
/** Largest overhang: how much of the solid at height z has nothing within `reach` mm of it one layer below. */
const unsupported = (m, layer = 0.2, reach = 0.25) => {
  const bb = m.boundingBox();
  let worst = 0;
  for (let z = layer * 3; z < bb.max[2] - layer; z += 2) {
    const here = m.slice(z), below = m.slice(z - layer).offset(reach, 'Round');
    worst = Math.max(worst, here.subtract(below).area());
  }
  return worst;
};

const d = build();
ok('default builds clean, one object, one piece', fine(d) && d.objects === 1, d.probs.join('; '));
ok('parts: outer flame, inner flame, face', d.parts.map((p) => p.name).join() === '外焰,內焰,臉');
ok('60 mm tall, about half as wide, standing on the bed', Math.abs(d.size[2] - 60) < 0.6 && d.size[0] > 28 && d.size[0] < 48, d.size.map((x) => x.toFixed(1)).join(' × '));
ok('a flat foot at least 20 mm across', d.all.slice(0.05).area() > Math.PI * 10 * 10, d.all.slice(0.05).area().toFixed(0));
ok('prints upright: each layer rests on the one below (overhang under 45°)', unsupported(d.all) < 1.5, `${unsupported(d.all).toFixed(2)} mm² unsupported at worst`);
const glow = d.part('內焰'), outer = d.part('外焰');
ok('the glow shows on the belly (in front of the body) and not on the back', glow.boundingBox().min[1] < outer.boundingBox().min[1] - 0.5 && glow.boundingBox().max[1] < outer.boundingBox().max[1] - 5);
const face = d.part('臉');
ok('the face is raised on the front and joined to the body', face.boundingBox().max[1] < 0 && face.decompose().length === 3 && face.volume() > 2, `${face.decompose().length} pieces, ${face.volume().toFixed(1)} mm³`);
ok('no notes at the defaults', d.notes.length === 0);

let bad = [];
for (let seed = 1; seed <= 12; seed++) for (const tongues of [3, 5, 7]) { const r = build({ seed, tongues }); const u = unsupported(r.all); if (!fine(r) || Math.abs(r.size[2] - 60) > 0.6 || u > 2.5) bad.push(`${seed}/${tongues}: ${r.probs.join(';')} h=${r.size[2].toFixed(1)} overhang=${u.toFixed(1)}`); }
ok('shapes 1–12 with 3, 5 and 7 tongues: clean, full height, printable', bad.length === 0, bad.slice(0, 4).join(' | '));
ok('the same number gives the same flame; another number a different one', Math.abs(build().all.volume() - d.all.volume()) < 1e-6 && Math.abs(build({ seed: 6 }).all.volume() - d.all.volume()) > 1);
ok('faces: sleepy, dots, none; mouth off', ['sleepy', 'dots'].every((f) => fine(build({ face: f })) && build({ face: f }).parts.length === 3) && build({ face: 'none' }).parts.map((p) => p.name).join() === '外焰,內焰' && build({ mouth: false }).part('臉').decompose().length === 2);
ok('without the glow: body and face only', fine(build({ glow: false })) && build({ glow: false }).parts.map((p) => p.name).join() === '外焰,臉');
const dish = build({ dish: true });
ok('with the dish: a fourth part under it, still one piece on the bed', fine(dish) && dish.parts.map((p) => p.name).join() === '外焰,內焰,臉,碟子' && Math.abs(dish.size[2] - 62.4) < 0.7, `${dish.probs.join('; ')} ${dish.size[2].toFixed(1)}`);
ok('sizes: 25 mm warns about the face, 150 mm and both plump limits build clean', build({ height: 25 }).notes.some((n) => n.code === 'flame.small-face' && n.level === 'warn') && fine(build({ height: 25 })) && fine(build({ height: 150 })) && fine(build({ plump: 70 })) && fine(build({ plump: 130 })));

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
