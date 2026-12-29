// Art relief phase 5: outline shapes, frame, hanging hole, caption; the five uses; the storage box's flat lid.
import Module from '../../node_modules/manifold-3d/manifold.js';
import fs from 'node:fs';
import opentype from 'opentype.js';
import { defaultValues, normalizeValues } from '../../lib/template.ts';
import { USES } from '../../lib/relief/uses.ts';
import { isPlain, stripHeight, shapeProblem } from '../../lib/relief/shape.ts';
import { textToCrossSection } from '../../lib/text.ts';
const M = await Module(); M.setup();
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;
const t = (await import('../../templates/art-relief/index.ts')).default;
const box = (await import('../../templates/storage-box/index.ts')).default;
const buf = fs.readFileSync(new URL('../../public/fonts/NotoSansTC-Bold.otf', import.meta.url));
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
let textCalls = 0;
const text = (s, o) => { textCalls++; return textToCrossSection(M, font, s, o); };
const build = (patch = {}, tpl = t) => { const v = normalizeValues(tpl.params, { ...defaultValues(tpl.params), ...patch }); const check = tpl.validate?.(v) ?? true; if (check !== true) return { error: check }; try { return { v, ...tpl.build({ v, M, text, images: {}, meshes: {} }) }; } catch (e) { return { error: e.message }; } };
const all = (r) => M.Manifold.union(r.parts.map((p) => p.solid));
const size = (s) => { const b = s.boundingBox(); return [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]; };
/** Volume inside a small column at (x, y): 0 means a hole all the way through. */
const column = (s, x, y, r = 0.3) => s.intersect(M.Manifold.cylinder(50, r, r, 16).translate([x, y, -1])).volume();
const topAt = (s, x, y) => { const c = s.intersect(M.Manifold.cylinder(50, 0.2, 0.2, 12).translate([x, y, -1])); return c.isEmpty() ? 0 : c.boundingBox().max[2]; };
const sound = (r) => r.parts.every((p) => p.solid.status() === 'NoError' && p.solid.volume() > 0) && r.parts.every((a, i) => r.parts.every((b, j) => j <= i || a.solid.intersect(b.solid).volume() < 1e-3));
/** Every colour band rests on the one below: nothing sticks out past the part under it. */
const supported = (r) => r.parts.every((p, i) => { if (i === 0) return true; const below = M.Manifold.union(r.parts.slice(0, i).map((q) => q.solid)); const b = p.solid.boundingBox(); const shadow = below.project(); const own = p.solid.project(); return own.subtract(shadow.offset(0.01)).area() < 0.05 && b.min[2] > 0; });

const plain = build();
ok('the defaults are the plain rectangle: no extra outline, no font loaded', isPlain(plain.v) && textCalls === 0 && !plain.notes.some((n) => n.code === 'relief.shape'));
const vol0 = all(plain).volume();
const same = build({ shape: 'rect', frame: 0, ring: 'none', caption: '   ' });
ok('…and build exactly what they built before', same.parts.length === plain.parts.length && near(all(same).volume(), vol0, 1e-6));

const uses = Object.fromEntries(USES.map((u) => [u.id, build(u.patch(defaultValues(t.params)))]));
ok('every use builds sound parts that do not overlap', Object.values(uses).every((r) => !r.error && sound(r)), Object.entries(uses).map(([k, r]) => `${k}:${r.error ?? r.parts.length}`).join(' '));
ok('every colour band is carried by the ones below', Object.values(uses).every(supported));
ok('a use changes the outline and sizes, never the picture, its adjustments or the colours', USES.every((u) => Object.keys(u.patch({})).every((k) => ['width', 'height', 'shape', 'corner', 'frame', 'ring', 'ringD', 'base', 'relief', 'caption', 'captionSize'].includes(k))));

const key = all(uses.keyring), ks = size(key), kv = uses.keyring.v;
const kH = ks[1] - (kv.ringD + 2);
ok('key ring: 45 wide, the tab stands above the picture', near(ks[0], 45) && kH > 15 && kH < 45, ks.map((x) => x.toFixed(1)).join(' × '));
const kb = key.boundingBox(), holeY = kb.max[1] - 1.8 - kv.ringD / 2;
ok('…with a hole through it and 1.8 mm of plastic around', column(key, 0, holeY) === 0 && column(key, 0, kb.max[1] - 0.9) > 0 && column(key, kv.ringD / 2 + 0.9, holeY) > 0);
ok('…the tab is as thick as the plate; the frame is as high as the relief', near(topAt(key, 0, kb.max[1] - 0.9), 1.6, 0.05) && near(topAt(key, -45 / 2 + 0.6, 0), ks[2], 0.01), `${topAt(key, 0, kb.max[1] - 0.9)} / ${ks[2]}`);
ok('…rounded corners: nothing at the very corner', column(key, -45 / 2 + 0.5, kb.min[1] + 0.5) === 0 && column(key, -45 / 2 + 3, kb.min[1] + 3) > 0);

const co = all(uses.coaster), cs = size(co);
ok('coaster: a 95 mm disc, corners empty, rim at full height', near(cs[0], 95) && near(cs[1], 95) && column(co, 44, 44) === 0 && near(topAt(co, 0, 47.5 - 1.2), cs[2], 0.01));
ok('…a round plate takes no caption (and loads no font)', (() => { const n = textCalls; const r = build({ ...USES[2].patch({}), caption: 'HELLO' }); return !r.error && textCalls === n && near(size(all(r))[1], 95); })());

const np = uses.nameplate, ns = size(all(np)), strip = stripHeight(np.v);
const picH = ns[1] - strip;
ok('nameplate: the strip under the picture adds to the height', strip > 9 && near(ns[0], 80) && near(picH, 40, 0.5), `${ns[1].toFixed(2)} = ${picH.toFixed(2)} + ${strip.toFixed(2)}`);
const nb = all(np).boundingBox();
const inStrip = all(np).intersect(M.Manifold.cube([80 - 6, strip - 2.4, 50], true).translate([0, nb.min[1] + strip / 2, 0]));
const letters = inStrip.intersect(M.Manifold.cube([200, 200, 10], true).translate([0, 0, 1.6 + 5 + 0.01]));
ok('…the letters stand on it at full height, in the upper colours only', letters.volume() > 5 && near(letters.boundingBox().max[2], ns[2], 0.01) && letters.project().area() < (80 - 6) * (strip - 2.4) * 0.7, letters.volume().toFixed(1));
ok('…the caption says what the model measures', np.notes.some((n) => n.code === 'relief.shape' && near(n.data.h, ns[1], 0.05)));
const long = build({ ...USES[3].patch({}), caption: 'A VERY LONG NAME INDEED 123' });
const lb = all(long).boundingBox();
ok('a long caption shrinks to fit inside the frame', !long.error && near(lb.max[0] - lb.min[0], 80) && long.notes.some((n) => n.field === 'caption'));

const cutKey = build({ ...USES[1].patch({}), transparent: 'cut' });
ok('with a cut-out picture the frame and tab are still there', !cutKey.error && sound(cutKey) && column(all(cutKey), -45 / 2 + 0.6, 0) > 0);
const inHole = build({ ...USES[1].patch({}), ring: 'in' });
const ib = all(inHole).boundingBox();
ok('吊孔 inside the plate: no tab, a hole through every layer', near(ib.max[1] - ib.min[1], kH, 0.05) && column(all(inHole), 0, ib.max[1] - 1.2 - 1.8 - 2) === 0);
ok('refused with a reason: a frame that leaves no picture, a hole too big for the plate', build({ width: 40, height: 40, frame: 10 }).error?.includes('邊框') && build({ width: 40, height: 40, ring: 'in', ringD: 8, frame: 5 }).error?.includes('吊孔') && shapeProblem({ ...plain.v, caption: 'X', captionSize: 24, frame: 10 }, 40, 40) !== null);
const a = all(uses.nameplate), b2 = all(build(USES[3].patch(defaultValues(t.params))));
ok('same values, same solid', near(a.volume(), b2.volume(), 1e-9) && a.numTri() === b2.numTri());

/* ---------- box with a flat lid ---------- */
const lipBox = build({ lid: true }, box), flatBox = build({ lid: true, lidStyle: 'flat' }, box);
ok('卡榫蓋 is unchanged and says nothing', lipBox.parts.length === 2 && (lipBox.notes ?? []).length === 0);
const body = flatBox.parts[0].solid, lid = flatBox.parts[1].solid, note = flatBox.notes.find((n) => n.code === 'box.lid-panel');
const ls = size(lid);
ok('平蓋: a flat plate, and the note gives its size', near(ls[0], 78) && near(ls[1], 58) && near(ls[2], 1.6) && near(note.data.w, 78) && near(note.data.d, 58) && near(note.data.r, 3), ls.join(' × '));
const seated = lid.translate([-(80 + 10), 0, 40 - 1.6]);
ok('…it drops into the rim without touching, flush with the top', seated.intersect(body).volume() < 1e-6 && near(seated.boundingBox().max[2], 40));
ok('…and cannot fall in: the step carries it all round', seated.translate([0, 0, -0.5]).intersect(body).volume() > 20);
const lidRelief = all(uses.lid), lr = size(lidRelief);
ok('the 盒蓋 use is the same size as that lid, so it seats the same way', near(lr[0], ls[0]) && near(lr[1], ls[1]) && lidRelief.translate([0, 0, 40 - 1.6]).intersect(body).volume() < 1e-6 && near(uses.lid.v.base, 1.6));
ok('平蓋 needs a wall thick enough for the step', build({ lid: true, lidStyle: 'flat', wall: 1 }, box).error?.includes('壁厚'));
const div = build({ lid: true, lidStyle: 'flat', dividers: 2 }, box);
ok('dividers stop below the lid', seated.intersect(div.parts[0].solid).volume() < 1e-6);
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
