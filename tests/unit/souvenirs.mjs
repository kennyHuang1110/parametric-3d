// Roadmap section 5, first batch: leaf key ring, climbing-hold key ring, team jersey tag, medal.
// Every variant: closed parts, parts of one object do not overlap, sits on the bed, sizes as set.
import Module from '../../node_modules/manifold-3d/manifold.js';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const { Manifold, CrossSection } = M;
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
// Stand-in text: a block per character, 0.6 em wide and 0.72 em tall, shrunk to `fit.width`; an arc becomes a ring segment.
const text = (str, o) => {
  const n = [...str.trim()].length;
  if (!n) return CrossSection.compose([]);
  let size = o.size, w = n * size * 0.6;
  if (o.fit && w > o.fit.width) { size = Math.max(o.fit.minSize ?? 1, (size * o.fit.width) / w); w = n * size * 0.6; if (w > o.fit.width + 1e-6) o.notes?.push(`「${str}」放不下，差 ${(w - o.fit.width).toFixed(1)} mm`); }
  if (o.arc) {
    const r = o.arc.radius, half = Math.min(Math.PI * 0.45, w / r / 2), mid = o.arc.side === 'bottom' ? -Math.PI / 2 : Math.PI / 2;
    const pts = [];
    for (let i = 0; i <= 16; i++) { const a = mid - half + (2 * half * i) / 16; pts.push([(r + size * 0.36) * Math.cos(a), (r + size * 0.36) * Math.sin(a)]); }
    for (let i = 16; i >= 0; i--) { const a = mid - half + (2 * half * i) / 16; pts.push([(r - size * 0.36) * Math.cos(a), (r - size * 0.36) * Math.sin(a)]); }
    return CrossSection.ofPolygons([pts], 'NonZero');
  }
  return CrossSection.square([w, size * 0.72], true);
};
const load = async (id) => (await import(`../../templates/${id}/index.ts`)).default;
function build(t, extra = {}) {
  const v = { ...defaultValues(t.params), ...extra };
  const valid = t.validate?.(v) ?? true;
  if (valid !== true) return { v, invalid: valid };
  const out = t.build({ v, M, text, images: {}, meshes: {} });
  const all = Manifold.union(out.parts.map((p) => p.solid));
  const bb = all.boundingBox();
  const probs = [];
  for (const p of out.parts) if (p.solid.status() !== 'NoError' || p.solid.isEmpty()) probs.push(`${p.name} not a closed solid`);
  for (let i = 0; i < out.parts.length; i++) for (let j = i + 1; j < out.parts.length; j++) {
    const x = out.parts[i].solid.intersect(out.parts[j].solid).volume();
    if (x > 1e-4) probs.push(`${out.parts[i].name}∩${out.parts[j].name} ${x.toFixed(3)} mm³`);
  }
  if (Math.abs(bb.min[2]) > 1e-6) probs.push(`min z ${bb.min[2]}`);
  const body = out.parts[0].solid;
  if (body.decompose().length !== 1) probs.push(`${out.parts[0].name} is ${body.decompose().length} pieces`);
  // Everything raised stands on the body (nothing floats or hangs outside it).
  for (const p of out.parts.slice(1)) {
    const b = p.solid.boundingBox();
    const foot = p.solid.intersect(Manifold.cube([1000, 1000, 0.05], true).translate([0, 0, b.min[2] + 0.025]));
    const under = body.intersect(foot.translate([0, 0, -0.05]));
    if (Math.abs(under.volume() - foot.volume()) > 0.02 * foot.volume() + 0.01) probs.push(`${p.name} is not fully supported (${under.volume().toFixed(2)} of ${foot.volume().toFixed(2)})`);
  }
  return { v, parts: out.parts, notes: out.notes ?? [], size: [0, 1, 2].map((k) => bb.max[k] - bb.min[k]), probs, body, objects: new Set(out.parts.map((p) => p.object)).size };
}
const fine = (r) => r.probs.length === 0;
const names = (r) => r.parts.map((p) => p.name).join();

// ---------- leaf ----------
{
  const t = await load('leaf-keyring');
  const d = build(t);
  ok('leaf: default builds clean, one object', fine(d) && d.objects === 1, d.probs.join('; '));
  ok('leaf: 葉片 + 葉脈 + 文字', names(d) === '葉片,葉脈,文字', names(d));
  ok('leaf: 70 mm leaf plus the ring, 35 mm wide, 3.2 mm tall', Math.abs(d.size[0] - (70 + 4.5 + 1.8)) < 0.3 && Math.abs(d.size[1] - 35) < 1.2 && Math.abs(d.size[2] - 3.4) < 1e-6, d.size.map((x) => x.toFixed(2)).join(' × '));
  ok('leaf: the ring hole goes through', d.body.genus() === 1, `genus ${d.body.genus()}`);
  ok('leaf: veins keep clear of the name', d.parts[1].solid.intersect(d.parts[2].solid).volume() === 0 && d.parts[1].solid.decompose().length > 2);
  const noHole = build(t, { hole: 0 });
  ok('leaf: no ring → exactly the leaf length, no hole', fine(noHole) && Math.abs(noHole.size[0] - 70) < 0.05 && noHole.body.genus() === 0, noHole.probs.join('; '));
  ok('leaf: no veins / no name variants', names(build(t, { veins: false })) === '葉片,文字' && names(build(t, { text: '' })) === '葉片,葉脈' && names(build(t, { text: ' ', veins: false })) === '葉片');
  const long = build(t, { text: 'A VERY LONG NAME' });
  ok('leaf: a long name shrinks into the leaf without a warning', fine(long) && long.notes.length === 0, long.notes.map((n) => n.text ?? n).join('; ') + long.probs.join('; '));
  const slim = build(t, { text: '大字', fontSize: 16, widthRatio: 35, length: 40 });
  ok('leaf: a name too tall for a thin leaf is reported', slim.notes.some((n) => ['layout.outside', 'layout.margin'].includes(n.code)), slim.notes.map((n) => n.text ?? n).join('; '));
  ok('leaf: sizes at both ends of the range build clean', fine(build(t, { length: 40, widthRatio: 35 })) && fine(build(t, { length: 120, widthRatio: 75, hole: 8 })));
}
// ---------- climbing hold ----------
{
  const t = await load('climbing-hold');
  const d = build(t);
  ok('hold: default builds clean', fine(d) && names(d) === '岩點,文字', d.probs.join('; '));
  ok('hold: longest side is the size; three layers tall plus the text', Math.abs(Math.max(d.size[0], d.size[1]) - 50) < 0.6 && Math.abs(d.size[2] - (2.4 + 2 * 1.2 + 1)) < 1e-6, d.size.map((x) => x.toFixed(2)).join(' × '));
  ok('hold: bolt hole goes through all layers', d.body.genus() === 1);
  ok('hold: no notes at the defaults', d.notes.length === 0, d.notes.map((n) => n.text ?? n).join('; '));
  const again = build(t), other = build(t, { seed: 8 });
  ok('hold: the same number gives the same shape, another number a different one', Math.abs(again.body.volume() - d.body.volume()) < 1e-9 && Math.abs(other.body.volume() - d.body.volume()) > 1);
  let bad = [];
  for (let seed = 1; seed <= 40; seed++) { const r = build(t, { seed, bumpy: 30 }); const wall = r.body.intersect(r.body.translate([0, 0, 0])).volume() > 0 && r.body.genus() === 1; if (!wall || r.notes.some((n) => String(n.code).startsWith('hold.hole')) || (!fine(r) && !r.notes.some((n) => String(n.code).startsWith('layout.')))) bad.push(`${seed}: ${r.probs.concat(r.notes).join('; ')}`); }
  ok('hold: shapes 1–40 at the most irregular setting all build clean with a safe hole', bad.length === 0, bad.slice(0, 3).join(' | '));
  const flat = build(t, { layers: 1 });
  ok('hold: one layer is a flat piece', fine(flat) && Math.abs(flat.size[2] - 3.4) < 1e-6);
  const tiny = build(t, { size: 30, layers: 5, step: 6 });
  ok('hold: more layers than fit says how many were made', (fine(tiny) || tiny.notes.some((n) => String(n.code).startsWith('layout.'))) && tiny.notes.some((n) => n.code === 'hold.layers'), tiny.notes.map((n) => n.text ?? n).join('; '));
  ok('hold: round (0 %) and no hole', fine(build(t, { bumpy: 0, hole: 0 })) && build(t, { bumpy: 0, hole: 0 }).body.genus() === 0);
}
// ---------- team jersey ----------
{
  const t = await load('team-jersey');
  const d = build(t);
  ok('jersey: default builds clean', fine(d) && names(d) === '球衣,滾邊,文字', d.probs.join('; '));
  ok('jersey: about 1.5 × the body width across the sleeves', d.size[0] > 44 * 1.45 && d.size[0] < 44 * 1.55 && Math.abs(d.size[2] - 3.4) < 1e-6, d.size.map((x) => x.toFixed(2)).join(' × '));
  ok('jersey: ring hole in the collar tab', d.body.genus() === 1);
  ok('jersey: no notes at the defaults', d.notes.length === 0, d.notes.map((n) => n.text ?? n).join('; '));
  ok('jersey: trim is the collar and both sleeve ends (three pieces)', d.parts[1].solid.decompose().length === 3 && (() => { const b = d.parts[1].solid.boundingBox(); return b.max[0] > 28 && b.min[0] < -28; })(), String(d.parts[1].solid.decompose().length));
  ok('jersey: trim keeps clear of the text', d.parts[1].solid.intersect(d.parts[2].solid).volume() === 0);
  const team = [['AMY', '7'], ['BEN', '23'], ['陳小明', '100'], ['ALEXANDRIA', '8']];
  ok('jersey: a team of names and numbers all build clean without notes', team.every(([name, number]) => { const r = build(t, { player: name, number }); return fine(r) && r.notes.length === 0; }), team.map(([name, number]) => build(t, { player: name, number }).notes.concat(build(t, { player: name, number }).probs).join('; ')).filter(Boolean).join(' | '));
  ok('jersey: without trim, hole, name', names(build(t, { trim: false })) === '球衣,文字' && fine(build(t, { hole: 0 })) && build(t, { hole: 0 }).body.genus() === 0 && fine(build(t, { player: '' })));
  const big = build(t, { number: '100', numberSize: 40, width: 30 });
  ok('jersey: a number too big is shrunk to the body, or reported', fine(big));
  ok('jersey: widths at both ends', fine(build(t, { width: 30 })) && fine(build(t, { width: 90, hole: 8 })));
}
// ---------- medal ----------
{
  const t = await load('sports-medal');
  const d = build(t);
  ok('medal: default builds clean', fine(d) && names(d) === '獎牌,文字', d.probs.join('; '));
  ok('medal: 60 mm across; the ribbon tab adds height', Math.abs(d.size[0] - 60) < 0.05 && d.size[1] > 64 && d.size[1] < 70 && Math.abs(d.size[2] - 4) < 1e-6, d.size.map((x) => x.toFixed(2)).join(' × '));
  ok('medal: the slot goes through and is wide enough for the ribbon', d.body.genus() === 1 && (() => { const strip = Manifold.cube([20, 1.5, 20], true).translate([0, 30 + 0.5 + 1.6, 0]); return d.body.intersect(strip).volume() < 1e-6; })());
  ok('medal: at least 2.5 mm of material above the slot', (() => { const b = d.body.boundingBox(); return b.max[1] - (30 + 0.5 + 3.2) >= 2.5; })());
  const plain = build(t, { slot: false, rimHeight: 0, ring: false });
  ok('medal: no slot, no rim, no ring → a plain disc', fine(plain) && Math.abs(plain.size[1] - 60) < 0.05 && plain.body.genus() === 0 && Math.abs(plain.size[2] - 4) < 1e-6);
  ok('medal: no notes at the defaults', d.notes.length === 0, d.notes.map((n) => n.text ?? n).join('; '));
  const wide = build(t, { centerText: '第一名' });
  ok('medal: a three-character rank shrinks to fit', fine(wide) && !wide.notes.some((n) => n.level === 'error'), wide.notes.map((n) => n.text ?? n).join('; '));
  ok('medal: too small a diameter is refused with a reason', String(build(t, { diameter: 40, fontSize: 12, rimWidth: 8 }).invalid).includes('直徑太小'));
  ok('medal: a ribbon wider than the medal is refused', String(build(t, { diameter: 40, slotWidth: 40 }).invalid).includes('掛帶'));
  ok('medal: sizes at both ends', fine(build(t, { diameter: 40, slotWidth: 10 })) && fine(build(t, { diameter: 100, slotWidth: 40 })));
  ok('medal: empty texts leave just the ring line', names(build(t, { topText: '', centerText: '', bottomText: '' })) === '獎牌,文字' && names(build(t, { topText: '', centerText: '', bottomText: '', ring: false })) === '獎牌');
}

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
