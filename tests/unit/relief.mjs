// Art relief (docs/AI-IMAGE-TO-PRINT-SPEC.md, phase 1): picture → height field → layer plan → colour bands.
import Module from '../../node_modules/manifold-3d/manifold.js';
import zlib from 'node:zlib';
import { defaultValues } from '../../lib/template.ts';
import { toNote } from '../../lib/notes.ts';
import { tone, reliefField, levelsOf, coverCrop, sampleRelief, NEUTRAL_TONE } from '../../lib/relief/field.ts';
import { layerTop, nearestLayer, onLayerTop, nozzleProblem, planRelief, changeNotes, changeRows, changeCsv } from '../../lib/relief/plan.ts';
import { sniffImage, headerSize, checkImageFile, pixelProblem, MAX_IMAGE_BYTES } from '../../lib/image-guard.ts';
const M = await Module(); M.setup();
const { Manifold } = M;
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const t = (await import('../../templates/art-relief/index.ts')).default;

/* ---------- picture ---------- */
const img = (w, h, fn, alpha) => { const gray = new Float32Array(w * h), a = new Float32Array(w * h).fill(1); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { gray[y * w + x] = fn(x, y); if (alpha) a[y * w + x] = alpha(x, y); } return { width: w, height: h, gray, alpha: a }; };
ok('tone: neutral leaves grey alone; invert flips; brightness and contrast clamp', near(tone(0.3, NEUTRAL_TONE), 0.3) && near(tone(0.3, { ...NEUTRAL_TONE, invert: true }), 0.7) && tone(0.9, { ...NEUTRAL_TONE, brightness: 50 }) === 1 && tone(0.4, { ...NEUTRAL_TONE, contrast: 100 }) < 0.4 && tone(0.6, { ...NEUTRAL_TONE, contrast: 100 }) > 0.6);
ok('tone: gamma above 1 lifts mid grey, below 1 lowers it, ends stay', tone(0.5, { ...NEUTRAL_TONE, gamma: 2 }) > 0.5 && tone(0.5, { ...NEUTRAL_TONE, gamma: 0.5 }) < 0.5 && tone(0, { ...NEUTRAL_TONE, gamma: 2 }) === 0 && tone(1, { ...NEUTRAL_TONE, gamma: 2 }) === 1);
const crop = coverCrop(400, 200, 100, 100);
ok('a wide picture on a square model is cropped at the centre', crop.w === 200 && crop.h === 200 && crop.x === 100 && crop.y === 0);
const ramp = img(100, 50, (x) => x / 99);
const opts = { nx: 50, ny: 25, ...NEUTRAL_TONE, smooth: 0, sharpen: 0, transparent: 'low' };
const f1 = reliefField(ramp, opts), f2 = reliefField(ramp, opts);
ok('same picture and options → the same field, and the picture is untouched', f1.height.every((v, i) => v === f2.height[i]) && ramp.gray[99] === 1 && ramp.gray[0] === 0);
ok('a left-to-right ramp stays a ramp', f1.height[0] < 0.05 && f1.height[49] > 0.95 && f1.height[25] > 0.4 && f1.height[25] < 0.6);
const lv = levelsOf(f1, 4);
ok('four levels: 0 at the dark end, 3 at the bright end, in order', lv[0] === 0 && lv[49] === 3 && [...lv.subarray(0, 50)].every((v, i, a) => i === 0 || v >= a[i - 1]));
const holed = img(60, 60, () => 1, (x, y) => (Math.hypot(x - 30, y - 30) < 12 ? 0 : 1));
const low = reliefField(holed, { ...opts, nx: 60, ny: 60 }), cutF = reliefField(holed, { ...opts, nx: 60, ny: 60, transparent: 'cut' });
ok('transparent: "low" keeps the plate and drops the height; "cut" removes the plate', low.solid[30 * 60 + 30] === 1 && low.height[30 * 60 + 30] === 0 && cutF.solid[30 * 60 + 30] === 0 && cutF.solid[0] === 1 && cutF.height[0] === 1);
const noisy = img(80, 80, (x, y) => ((x * 7 + y * 13) % 5) / 4);
const rough = reliefField(noisy, { ...opts, nx: 80, ny: 80 }), soft = reliefField(noisy, { ...opts, nx: 80, ny: 80, smooth: 2 });
const spread = (f) => { let lo = 1, hi = 0; for (const v of f.height) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
ok('smoothing flattens noise', spread(soft) < spread(rough) * 0.5, `${spread(rough).toFixed(2)} → ${spread(soft).toFixed(2)}`);

/* ---------- layer plan ---------- */
const S = { first: 0.2, layer: 0.12 };
ok('layer n ends at first + (n − 1) × layer', near(layerTop(S, 1), 0.2) && near(layerTop(S, 2), 0.32) && near(layerTop(S, 10), 0.2 + 9 * 0.12, 1e-4) && nearestLayer(S, 1.28) === 10 && onLayerTop(S, 1.28) && !onLayerTop(S, 1.2));
ok('nozzle and layer height must suit each other', nozzleProblem(0.4, { first: 0.2, layer: 0.2 }) === null && nozzleProblem(0.2, { first: 0.1, layer: 0.2 }) !== null && nozzleProblem(0.6, { first: 0.2, layer: 0.08 }) !== null && nozzleProblem(0.2, { first: 0.1, layer: 0.08 }) === null && nozzleProblem(0.6, { first: 0.3, layer: 0.2 }) === null);
const base = { first: 0.2, layer: 0.2, base: 1.2, relief: 1.6, levels: 8 };
for (const n of [2, 3, 4]) {
  const { plan, notes } = planRelief({ ...base, colors: ['#111111', '#222222', '#333333', '#444444'].slice(0, n) });
  ok(`${n} colours: ${n - 1} change(s), each on a layer top, bands stack without gaps`, plan.changes.length === n - 1 && plan.bands.length === n && plan.changes.every((c) => c.layer !== null && onLayerTop(plan, c.z)) && plan.bands.every((b, i) => near(b.z0, i ? plan.bands[i - 1].z1 : 0)) && near(plan.bands.at(-1).z1, plan.total) && notes.length === 0, plan.changes.map((c) => `${c.z}@${c.layer}`).join());
}
const two = planRelief({ ...base, colors: ['#111111', '#eeeeee'] }).plan;
ok('two colours: the plate in the first, the relief in the second, change after layer 6', near(two.baseTop, 1.2) && two.baseLayers === 6 && two.reliefLayers === 8 && near(two.total, 2.8) && near(two.changes[0].z, 1.2) && two.changes[0].layer === 7);
ok('level tops are layer tops, from the plate to the top', two.levels === 8 && near(two.levelZ[0], 1.2) && near(two.levelZ[7], 2.8) && two.levelZ.every((z) => onLayerTop(two, z)) && two.levelZ.every((z, i, a) => i === 0 || z > a[i - 1]));
const odd = planRelief({ first: 0.2, layer: 0.16, base: 1.2, relief: 1.6, levels: 32, colors: ['#111111', '#eeeeee', '#ff0000'] });
ok('first layer 0.2, layers 0.16: the plate moves to a layer top (1.16) and says so; levels limited to layers + 1', onLayerTop(odd.plan, odd.plan.baseTop) && near(odd.plan.baseTop, 1.16, 1e-4) && odd.plan.reliefLayers === 10 && odd.plan.levels === 11 && ['relief.base-aligned', 'relief.levels-limited'].every((c) => odd.notes.some((n) => n.code === c && n.level === 'info')), odd.notes.map((n) => n.code).join());
ok('…and the changes carry the right layer numbers', odd.plan.changes.length === 2 && odd.plan.changes.every((c) => near(layerTop(odd.plan, c.layer - 1), c.z, 1e-4)), odd.plan.changes.map((c) => `${c.z}@${c.layer}`).join());
const manual = planRelief({ ...base, colors: ['#111111', '#eeeeee', '#ff0000'], changes: [1.25, 2.0] });
ok('a typed height off a layer top is kept as typed and warned about, with the nearest layer', near(manual.plan.changes[0].z, 1.25) && manual.plan.changes[0].layer === null && manual.plan.changes[1].layer === 11 && manual.notes.some((n) => n.code === 'relief.change-off-layer' && n.level === 'warn' && n.field === 'change1' && near(n.data.nearest, 1.2)));
const wrong = planRelief({ ...base, colors: ['#111111', '#eeeeee', '#ff0000'], changes: [2.0, 1.4] });
ok('a change below the previous one: that colour is reported unused, the rest stands', wrong.plan.changes.length === 1 && wrong.plan.bands.length === 2 && wrong.notes.some((n) => n.code === 'relief.color-unused' && n.field === 'change2'));
const thin = planRelief({ first: 0.2, layer: 0.2, base: 1.2, relief: 0.4, levels: 8, colors: ['#111111', '#222222', '#333333', '#444444'] });
ok('two relief layers cannot carry three relief colours: said, not hidden', thin.plan.reliefLayers === 2 && thin.plan.levels === 3 && thin.plan.changes.length === 2 && thin.notes.some((n) => n.code === 'relief.color-unused' && n.field === 'colors'));
const rows = changeRows(changeNotes(manual.plan));
const csv = changeCsv(rows, manual.plan);
ok('change table: rows from the remarks, CSV with z, layer and colours', rows.length === 2 && rows[0].from === '#111111' && rows[0].to === '#eeeeee' && rows[0].layer === 0 && rows[1].layer === 11 && csv.split('\n')[0] === 'order,z_mm,from_layer,from_color,to_color,note' && csv.includes('1,1.25,,#111111,#eeeeee,not on a layer top') && csv.includes('2,2.00,11,#eeeeee,#ff0000,'), csv.split('\n').slice(1, 3).join(' | '));

/* ---------- geometry ---------- */
function build(extra = {}, images = {}) {
  const v = { ...defaultValues(t.params), ...extra };
  const verdict = t.validate(v);
  if (verdict !== true) return { error: verdict };
  const out = t.build({ v, M, text: () => M.CrossSection.compose([]), images, meshes: {} });
  const probs = [];
  for (const p of out.parts) if (p.solid.status() !== 'NoError' || p.solid.isEmpty()) probs.push(`${p.name} not a closed solid`);
  for (let i = 0; i < out.parts.length; i++) for (let j = i + 1; j < out.parts.length; j++) { const x = out.parts[i].solid.intersect(out.parts[j].solid).volume(); if (x > 1e-3) probs.push(`${out.parts[i].name}∩${out.parts[j].name} ${x.toFixed(4)}`); }
  const all = Manifold.union(out.parts.map((p) => p.solid)), bb = all.boundingBox();
  if (Math.abs(bb.min[2]) > 1e-6) probs.push(`min z ${bb.min[2]}`);
  if (all.status() !== 'NoError') probs.push('union not a solid');
  const sum = out.parts.reduce((s, p) => s + p.solid.volume(), 0);
  if (Math.abs(sum - all.volume()) > 1e-2) probs.push(`parts ${sum.toFixed(2)} ≠ union ${all.volume().toFixed(2)}`);
  return { v, parts: out.parts, notes: (out.notes ?? []).map(toNote), probs, all, size: [0, 1, 2].map((k) => bb.max[k] - bb.min[k]), ranges: out.parts.map((p) => [p.solid.boundingBox().min[2], p.solid.boundingBox().max[2]]) };
}
/** Largest area at any layer that has nothing under it (each layer must rest on the one below). */
const unsupported = (m, first, layer) => { let worst = 0; const top = m.boundingBox().max[2]; for (let z = first + layer / 2; z < top; z += layer) worst = Math.max(worst, m.slice(z).subtract(m.slice(z - layer).offset(0.02, 'Round')).area()); return worst; };
const fine = (r) => r.probs.length === 0;
const d = build();
ok('default: two closed parts sharing no volume, sitting on the bed', fine(d) && d.parts.length === 2, d.probs.join('; '));
ok('90 × 45 × 2.8 mm from the 2:1 sample', near(d.size[0], 90, 1e-3) && near(d.size[1], 45, 1e-3) && near(d.size[2], 2.8, 1e-3), d.size.map((x) => x.toFixed(2)).join(' × '));
ok('each colour keeps to its own heights: 0–1.2 and 1.2–2.8', near(d.ranges[0][0], 0) && near(d.ranges[0][1], 1.2, 1e-4) && near(d.ranges[1][0], 1.2, 1e-4) && near(d.ranges[1][1], 2.8, 1e-4));
ok('every layer rests on the one below', unsupported(d.all, 0.2, 0.2) < 0.01, unsupported(d.all, 0.2, 0.2).toFixed(4));
ok('joined, the parts are one piece (for the single-colour STL)', d.all.decompose().length === 1 && d.all.genus() >= 0);
ok('one change in the table, nothing else to report', d.notes.filter((n) => n.code === 'relief.change').length === 1 && d.notes.filter((n) => !['relief.change', 'relief.complexity'].includes(n.code)).length === 0, d.notes.map((n) => n.code).join());
ok('same values → same geometry', near(build().all.volume(), d.all.volume(), 1e-9) && build().parts.every((p, i) => p.solid.numTri() === d.parts[i].solid.numTri()));
for (const n of [3, 4]) {
  const r = build({ colors: n });
  ok(`${n} colours: ${n} parts in height order, ${n - 1} changes, still supported`, fine(r) && r.parts.length === n && r.ranges.every((z, i) => i === 0 || near(z[0], r.ranges[i - 1][1], 1e-4)) && r.notes.filter((x) => x.code === 'relief.change').length === n - 1 && unsupported(r.all, 0.2, 0.2) < 0.01, r.probs.join('; '));
}
const fineL = build({ layer: '0.08', firstLayer: 0.2, relief: 1.6, levels: 32, colors: 4 });
ok('0.08 mm layers under a 0.2 mm first layer, 32 levels asked: 21 used, changes on layer tops', fineL.probs.length === 0 && fineL.notes.some((n) => n.code === 'relief.levels-limited' && n.data.used === 21) && fineL.notes.filter((n) => n.code === 'relief.change').every((n) => n.data.layer > 0 && near(0.2 + (n.data.layer - 2) * 0.08, n.data.z, 1e-3)), fineL.probs.join('; '));
const man = build({ colors: 3, split: 'manual', change1: 1.25, change2: 2 });
ok('manual change at 1.25 mm: the part really ends at 1.25 (not moved), with a warning', fine(man) && near(man.ranges[0][1], 1.25, 1e-4) && near(man.ranges[1][0], 1.25, 1e-4) && man.notes.some((n) => n.code === 'relief.change-off-layer'));
ok('wrong nozzle and layer pairs are refused with the reason', /0\.2 mm 噴嘴/.test(build({ nozzle: '0.2' }).error ?? '') && /0\.6 mm 噴嘴/.test(build({ nozzle: '0.6', layer: '0.12' }).error ?? '') && !build({ nozzle: '0.2', layer: '0.12', firstLayer: 0.12 }).error);
const logo = img(120, 120, (x, y) => (Math.hypot(x - 60, y - 60) < 35 ? 0 : 1));
const two2 = build({ levels: 2, invert: true, width: 60 }, { image: logo });
const disc = two2.parts[1].solid;
ok('two levels: a flat raised disc on a plate (the two-colour outline case)', fine(two2) && two2.parts.length === 2 && near(disc.volume(), Math.PI * 17.5 * 17.5 * 1.6, 12) && disc.decompose().length === 1, disc.volume().toFixed(1));
const cut = build({ levels: 2, width: 60, transparent: 'cut' }, { image: img(120, 120, () => 1, (x, y) => (Math.hypot(x - 60, y - 60) < 50 ? 1 : 0)) });
ok('transparent "cut": the plate follows the opaque shape', fine(cut) && cut.parts[0].solid.volume() < 60 * 60 * 1.2 * 0.6 && near(cut.parts[0].solid.volume(), Math.PI * 25 * 25 * 1.2, 15), cut.parts[0].solid.volume().toFixed(0));
const dots = img(200, 100, (x, y) => (x % 20 === 10 && y % 20 === 10 ? 1 : (Math.hypot(x - 100, y - 50) < 30 ? 1 : 0)));
const keep = build({ levels: 2, smooth: 0, width: 80 }, { image: dots }), merged = build({ levels: 2, smooth: 0, width: 80, speck: 1 }, { image: dots });
ok('tiny islands: kept and counted by default; merged away when the filter is set', fine(keep) && keep.notes.some((n) => n.code === 'relief.tiny' && n.level === 'warn' && n.data.count > 20) && fine(merged) && merged.parts[1].solid.decompose().length === 1 && merged.notes.some((n) => n.code === 'relief.specks-merged' && n.data.count > 20) && !merged.notes.some((n) => n.code === 'relief.tiny'), `${keep.parts[1].solid.decompose().length} pieces → ${merged.parts[1].solid.decompose().length}`);
ok('a black picture: flat plate, and it says there is no relief', build({}, { image: img(50, 50, () => 0) }).notes.some((n) => n.code === 'relief.flat') && build({}, { image: img(50, 50, () => 0) }).parts.length === 1);
ok('custom height crops the picture; 300 mm wide coarsens the grid and says so', near(build({ height: 60 }).size[1], 60, 1e-3) && build({ width: 300 }).notes.some((n) => n.code === 'relief.detail-limited') && fine(build({ width: 300 })));
ok('the sample is a real picture: 2:1, values spread over the range', sampleRelief().width === 360 && sampleRelief().height === 180 && new Set(levelsOf(reliefField(sampleRelief(), { ...opts, nx: 180, ny: 90 }), 8)).size >= 6);

/* ---------- picture file checks ---------- */
const crc = (b) => { let c, r = 0xffffffff; for (const x of b) { c = (r ^ x) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; r = (r >>> 8) ^ c; } return (r ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(body)); return Buffer.concat([len, body, c]); };
const png = (w, h) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0; return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.alloc(1))), chunk('IEND', Buffer.alloc(0))])); };
const jpeg = (w, h) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);
const txt = (s) => new TextEncoder().encode(s);
ok('the bytes decide the format, not the name', sniffImage(png(4, 4)) === 'png' && sniffImage(jpeg(4, 4)) === 'jpeg' && sniffImage(txt('GIF89a\x04\x00\x04\x00')) === 'gif' && sniffImage(txt('<?xml version="1.0"?>\n<!-- x -->\n<svg xmlns="http://www.w3.org/2000/svg"/>')) === 'svg' && sniffImage(txt('<html><svg/></html>')) === null && sniffImage(txt('MZ\x90\x00 not a picture')) === null && sniffImage(new Uint8Array(0)) === null);
ok('width and height come from the header', headerSize(png(640, 480), 'png').width === 640 && headerSize(png(640, 480), 'png').height === 480 && headerSize(jpeg(1024, 768), 'jpeg').width === 1024 && headerSize(jpeg(1024, 768), 'jpeg').height === 768 && headerSize(txt('GIF89a\x10\x00\x20\x00'), 'gif').height === 32);
const good = checkImageFile({ size: 2000, type: 'image/png' }, png(640, 480));
ok('a normal PNG passes', good.ok && good.kind === 'png' && good.size.width === 640);
ok('refused: not a picture inside, wrong type, empty, too large, too many pixels', [checkImageFile({ size: 100, type: 'image/png' }, txt('#!/bin/sh\necho hi')), checkImageFile({ size: 100, type: 'application/pdf' }, png(4, 4)), checkImageFile({ size: 0, type: 'image/png' }, new Uint8Array(0)), checkImageFile({ size: MAX_IMAGE_BYTES + 1, type: 'image/png' }, png(4, 4)), checkImageFile({ size: 5000, type: 'image/png' }, png(20000, 20000))].every((r) => !r.ok && r.error.length > 4));
ok('a picture whose type the browser does not know is judged by its bytes', checkImageFile({ size: 100, type: '' }, jpeg(8, 8)).ok && pixelProblem(8000, 6000) === null && pixelProblem(10000, 6000) !== null && pixelProblem(0, 10) !== null);

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
