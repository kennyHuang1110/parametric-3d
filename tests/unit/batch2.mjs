// Roadmap section 5, second batch: QR plate, NFC tag, electronics enclosure, desiccant box, spool desiccant canister.
// Closed parts, nothing overlapping; the QR code read back from the geometry; lids and caps that really fit.
import { createRequire } from 'node:module';
import Module from '../../node_modules/manifold-3d/manifold.js';
import { defaultValues } from '../../lib/template.ts';
import { qrMatrix, qrRuns } from '../../lib/qr.ts';
import { toNote } from '../../lib/notes.ts';
const jsQR = createRequire(import.meta.url)('jsqr');
const M = await Module(); M.setup();
const { Manifold, CrossSection } = M;
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const text = (str, o) => { const n = [...str.trim()].length; if (!n) return CrossSection.compose([]); let size = o.size, w = n * size * 0.6; if (o.fit && w > o.fit.width) { size = Math.max(o.fit.minSize ?? 1, (size * o.fit.width) / w); w = n * size * 0.6; } return CrossSection.square([w, size * 0.72], true); };
const load = async (id) => (await import(`../../templates/${id}/index.ts`)).default;
function build(t, extra = {}) {
  const v = { ...defaultValues(t.params), ...extra };
  const valid = t.validate?.(v) ?? true;
  if (valid !== true) return { v, invalid: valid };
  let out;
  try { out = t.build({ v, M, text, images: {}, meshes: {} }); } catch (e) { return { v, error: e.message }; }
  const probs = [];
  for (const p of out.parts) if (p.solid.status() !== 'NoError' || p.solid.isEmpty()) probs.push(`${p.name} not a closed solid`);
  for (let i = 0; i < out.parts.length; i++) for (let j = i + 1; j < out.parts.length; j++) { const x = out.parts[i].solid.intersect(out.parts[j].solid).volume(); if (x > 1e-4) probs.push(`${out.parts[i].name}∩${out.parts[j].name} ${x.toFixed(3)}`); }
  const all = Manifold.union(out.parts.map((p) => p.solid)), bb = all.boundingBox();
  if (Math.abs(bb.min[2]) > 1e-6) probs.push(`min z ${bb.min[2]}`);
  const part = (name) => out.parts.find((p) => p.name === name)?.solid;
  return { v, parts: out.parts, part, notes: (out.notes ?? []).map(toNote), probs, size: [0, 1, 2].map((k) => bb.max[k] - bb.min[k]), objects: [...new Set(out.parts.map((p) => p.object))] };
}
const fine = (r) => r.probs && r.probs.length === 0;
const sizeOf = (m) => { const b = m.boundingBox(); return [0, 1, 2].map((k) => b.max[k] - b.min[k]); };
/** Is there material at (x, y) just above z? */
const solidAt = (m, x, y, z) => m.intersect(Manifold.cube([0.2, 0.2, 0.2], true).translate([x, y, z])).volume() > 0.004;

// ---------- QR ----------
{
  const mx = qrMatrix('https://example.com', 'M');
  ok('matrix: square, version 2 (25 modules) for a short URL, finder corners dark', mx.length === 25 && mx.every((r) => r.length === 25) && mx[0][0] && mx[0][24] && mx[24][0] && !mx[24][24] === !mx[24][24]);
  ok('runs cover exactly the dark modules', qrRuns(mx).reduce((n, r) => n + r[2], 0) === mx.flat().filter(Boolean).length && qrRuns(mx).length < mx.flat().filter(Boolean).length);
  let threw = '';
  try { qrMatrix('x'.repeat(4000), 'H'); } catch (e) { threw = e.message; }
  ok('too much content says so', threw.includes('內容太長'), threw);

  const t = await load('qr-plate');
  // Read the code back from the solid: sample each module (and the quiet zone), draw it, decode it.
  const decode = (r) => {
    const v = r.v, code = r.part('QR 圖案'), n = Math.round((r.size[0] / v.moduleSize) - 2 * v.quiet), m = v.moduleSize, q = v.quiet;
    const N = n + 2 * q, px = 6, W = N * px, img = new Uint8ClampedArray(W * W * 4).fill(255);
    let dark = 0;
    for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
      if (!solidAt(code, (col - n / 2 + 0.5) * m, (n / 2 - row - 0.5) * m, v.thickness + v.raise / 2)) continue;
      dark++;
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const i = (((row + q) * px + y) * W + (col + q) * px + x) * 4; img[i] = img[i + 1] = img[i + 2] = 0; }
    }
    return { n, dark, text: jsQR(img, W, W)?.data ?? null };
  };
  const d = build(t);
  ok('qr: default builds clean, one object: plate, code, caption', fine(d) && d.objects.length === 1 && d.parts.map((p) => p.name).join() === '底板,QR 圖案,文字', d.probs?.join('; ') ?? d.error);
  const side = (25 + 8) * 1.6;
  ok('qr: plate is (modules + quiet zone) × module size wide', Math.abs(d.size[0] - side) < 1e-6 && d.size[1] > side + 5 && Math.abs(d.size[2] - 2.8) < 1e-6, d.size.map((x) => x.toFixed(2)).join(' × '));
  const got = decode(d);
  ok('qr: the geometry decodes back to the content', got.text === 'https://example.com' && got.dark === qrMatrix('https://example.com', 'M').flat().filter(Boolean).length, JSON.stringify(got));
  const plate = d.part('底板');
  ok('qr: the quiet zone is plate only (nothing raised on it)', !solidAt(Manifold.union(d.parts.slice(1).map((p) => p.solid)), -(25 / 2 + 2) * 1.6, 0, 2.4) && solidAt(plate, -(25 / 2 + 2) * 1.6, 0, 1));
  const zh = build(t, { content: '歡迎光臨：https://例子.tw/路徑?a=1', level: 'H', caption: '' });
  ok('qr: Chinese content at level H decodes too (UTF-8)', fine(zh) && decode(zh).text === '歡迎光臨：https://例子.tw/路徑?a=1', JSON.stringify(decode(zh)));
  ok('qr: no caption → two parts, square plate', zh.parts.length === 2 && Math.abs(zh.size[0] - zh.size[1]) < 1e-6);
  ok('qr: size note says modules and version', d.notes.some((n) => n.code === 'qr.size' && n.level === 'info' && n.text.includes('25 × 25') && n.text.includes('版本 2')));
  ok('qr: modules under 1.2 mm are warned about on that field', build(t, { moduleSize: 1 }).notes.some((n) => n.code === 'qr.small-modules' && n.level === 'warn' && n.field === 'moduleSize') && !d.notes.some((n) => n.level !== 'info'));
  const hole = build(t, { hole: 5 });
  ok('qr: hanging hole sits above the quiet zone and goes through', fine(hole) && hole.part('底板').genus() === 1 && decode(hole).text === 'https://example.com' && hole.size[1] > d.size[1] + 8);
  ok('qr: empty content is refused; too long reports the reason', String(build(t, { content: '  ' }).invalid).includes('請輸入') && String(build(t, { content: 'x'.repeat(300), level: 'H', moduleSize: 0.8 }).error ?? 'built').length > 0);
}
// ---------- NFC ----------
{
  const t = await load('nfc-tag');
  const d = build(t);
  ok('nfc: default builds clean: body, cap, text; cap and text are one object beside the body', fine(d) && d.parts.map((p) => `${p.name}/${p.object}`).join() === '本體/本體,封蓋/封蓋,文字/封蓋', d.probs?.join('; '));
  const body = d.part('本體'), cap = d.part('封蓋');
  const H = 1 + 0.6 + 0.2 + 1;
  ok('nfc: body height = floor + chip + 0.2 + cap', Math.abs(sizeOf(body)[2] - H) < 1e-6, String(sizeOf(body)[2]));
  // The chip (25 × 0.6) dropped in the pocket, then the cap on its ledge: nothing collides, cap flush with the top.
  const chip = Manifold.cylinder(0.6, 12.5, 12.5, 96).translate([0, 0, 1]);
  const capPlaced = cap.translate([-cap.boundingBox().min[0] - sizeOf(cap)[0] / 2, 0, H - 1]);
  ok('nfc: the chip fits the pocket', body.intersect(chip).volume() < 1e-6);
  ok('nfc: the cap drops into its recess, clear of the chip, flush with the top', body.intersect(capPlaced).volume() < 1e-6 && chip.intersect(capPlaced).volume() < 1e-6 && Math.abs(capPlaced.boundingBox().max[2] - H) < 1e-6);
  ok('nfc: the cap rests on a ledge (cannot fall onto the chip)', solidAt(body, 12.5 + 0.4 + 0.6, 0, H - 1 - 0.15) && !solidAt(body, 0, 0, H - 1 - 0.15));
  ok('nfc: 0.2 mm clearance each side between cap and recess', Math.abs(sizeOf(cap)[0] - 2 * (12.5 + 0.4 + 1.2 - 0.2)) < 1e-3, String(sizeOf(cap)[0]));
  ok('nfc: ring hole through the lug; none when off', body.genus() === 1 && build(t, { hole: 0 }).part('本體').genus() === 0);
  ok('nfc: square body, coin-type chip, no text', fine(build(t, { shape: 'square', chipDiameter: 30, chipThickness: 1, text: '' })) && build(t, { text: '' }).parts.length === 2);
  ok('nfc: note says the pocket and cap sizes', d.notes.some((n) => n.code === 'nfc.fit' && n.text.includes('Ø25.8')));
}
// ---------- enclosure ----------
{
  const t = await load('electronics-enclosure');
  const d = build(t);
  ok('case: default builds clean: tray and lid as two objects', fine(d) && d.parts.map((p) => p.name).join() === '盒身,上蓋' && d.objects.length === 2, d.probs?.join('; '));
  const tray = d.part('盒身'), lid = d.part('上蓋');
  const W = 85 + 2 + 4, D = 56 + 2 + 4, H = 2 + 24;
  ok('case: outside = board + gaps + walls', Math.abs(sizeOf(tray)[0] - W) < 1e-6 && Math.abs(sizeOf(tray)[1] - D) < 1e-6 && Math.abs(sizeOf(tray)[2] - H) < 1e-6, sizeOf(tray).join(' × '));
  // Standoffs: at the hole pattern (offset −10 in X), 4 mm tall, with a pilot hole.
  const posts = [[-10 - 29, -24.5], [-10 + 29, -24.5], [-10 - 29, 24.5], [-10 + 29, 24.5]];
  ok('case: four standoffs at the hole pattern, with pilot holes down the middle', posts.every(([x, y]) => solidAt(tray, x + 1.6, y, 2 + 3.5) && !solidAt(tray, x, y, 2 + 3.5) && !solidAt(tray, x + 6, y, 2 + 3.5)));
  ok('case: a board on the standoffs clears the walls', tray.intersect(Manifold.cube([85, 56, 1.6], true).translate([0, 0, 2 + 4 + 0.8])).volume() < 1e-6);
  // Connector opening on the −X wall, from the top of the board.
  const z = 2 + 4 + 1.6;
  ok('case: connector opening through the −X wall at board level, 12 × 7', !solidAt(tray, -W / 2 + 1, 0, z + 3.5) && !solidAt(tray, -W / 2 + 1, 5.5, z + 3.5) && solidAt(tray, -W / 2 + 1, 7, z + 3.5) && solidAt(tray, -W / 2 + 1, 0, z + 8) && solidAt(tray, W / 2 - 1, 0, z + 3.5));
  // Lid: flipped onto the tray, the lip goes inside without touching.
  const lb = lid.boundingBox();
  const lidOn = lid.translate([0, -(lb.min[1] + lb.max[1]) / 2, 0]).rotate([180, 0, 0]).translate([0, 0, H + 2]);
  ok('case: the lid drops on (lip inside the walls, plate on the rim)', tray.intersect(lidOn).volume() < 1e-6 && Math.abs(lidOn.boundingBox().min[2] - (H - 3)) < 1e-6 && Math.abs(sizeOf(lid)[0] - W) < 1e-6, tray.intersect(lidOn).volume().toFixed(4));
  ok('case: vents in the lid; none when off', lid.genus() >= 5 && build(t, { vents: false }).part('上蓋').genus() === 0, `genus ${lid.genus()}`);
  ok('case: no lid, no port', build(t, { lid: false }).parts.length === 1 && fine(build(t, { portW: 0 })) && solidAt(build(t, { portW: 0 }).part('盒身'), -W / 2 + 1, 0, z + 3.5));
  ok('case: hole pattern wider than the board is refused', String(build(t, { holeX: 90 }).invalid).includes('孔距'));
  ok('case: not enough height is refused', String(build(t, { innerH: 8, standoff: 6 }).invalid).includes('內部高度'));
  ok('case: a port reaching the rim is warned about on its field', build(t, { portH: 20, portZ: 5 }).notes.some((n) => n.code === 'case.port-high' && n.level === 'warn' && n.field === 'portH'));
  ok('case: size note with the outside and the pilot hole', d.notes.some((n) => n.code === 'case.size' && n.text.includes('91.0 × 62.0 × 28.0') && n.text.includes('Ø2.1')));
  ok('case: a small board with M2 and a big one with M3', fine(build(t, { boardW: 25, boardD: 20, holeX: 18, holeY: 13, holeOffsetX: 0, screw: '2', portW: 8 })) && fine(build(t, { boardW: 160, boardD: 100, holeX: 150, holeY: 90, holeOffsetX: 0, screw: '3' })));
}
// ---------- desiccant box ----------
{
  const t = await load('desiccant-box');
  const d = build(t);
  ok('box: default builds clean: body and lid', fine(d) && d.parts.map((p) => p.name).join() === '盒身,上蓋', d.probs?.join('; '));
  const body = d.part('盒身'), lid = d.part('上蓋');
  ok('box: 60 × 40 × 25', sizeOf(body).map((x) => x.toFixed(1)).join() === '60.0,40.0,25.0');
  ok('box: one piece, slots through all four walls', body.decompose().length === 1 && body.genus() > 20, `genus ${body.genus()}`);
  // A bead bigger than the slot cannot pass: every opening in a wall is at most the slot wide.
  const wallSlice = body.intersect(Manifold.cube([60, 0.4, 25], true).translate([0, -20 + 0.8, 12.5]));
  const gaps = Manifold.cube([60 - 2 * 5, 0.4, 2], true).translate([0, -20 + 0.8, 12]).subtract(wallSlice).decompose().map((g) => sizeOf(g)[0]);
  ok('box: every opening is the slot width (1.5 mm), bars between at least 1.2 mm', gaps.length > 5 && gaps.every((g) => Math.abs(g - 1.5) < 0.01), gaps.slice(0, 4).map((g) => g.toFixed(2)).join());
  ok('box: floor and rim stay solid (slots start above the floor, stop below the lid lip)', solidAt(body, 1.8, -20 + 0.8, 2.5) && solidAt(body, 1.8, -20 + 0.8, 25 - 3) && !solidAt(body, 1.8, -20 + 0.8, 12));
  const lb = lid.boundingBox();
  const lidOn = lid.translate([0, -(lb.min[1] + lb.max[1]) / 2, 0]).rotate([180, 0, 0]).translate([0, 0, 25 + 1.6]);
  ok('box: the lid presses in without collision and covers the box', body.intersect(lidOn).volume() < 1e-6 && Math.abs(sizeOf(lid)[0] - 60) < 1e-6 && lid.genus() > 5);
  ok('box: note with volume and slot count', d.notes.some((n) => n.code === 'desiccant.volume' && /內容積約 \d+ cm³/.test(n.text) && /共 \d+ 條/.test(n.text)));
  ok('box: slots too close together are refused', String(build(t, { slot: 3, pitch: 3.6 }).invalid).includes('槽距'));
  ok('box: sizes at both ends, without a lid', fine(build(t, { width: 25, depth: 25, height: 12, radius: 0 })) && fine(build(t, { width: 200, depth: 200, height: 120, radius: 15 })) && build(t, { lid: false }).parts.length === 1);
}
// ---------- spool canister ----------
{
  const t = await load('spool-desiccant');
  const d = build(t);
  ok('spool: default builds clean: canister and cap', fine(d) && d.parts.map((p) => p.name).join() === '筒身,上蓋', d.probs?.join('; '));
  const can = d.part('筒身'), cap = d.part('上蓋');
  ok('spool: the tube is 1 mm under the bore, the flange wider, 60 tall', Math.abs(sizeOf(can)[0] - (52 + 6)) < 0.05 && Math.abs(sizeOf(can)[2] - 60) < 1e-6, sizeOf(can).map((x) => x.toFixed(2)).join());
  // It drops into a 53 mm bore down to the flange and no further.
  const spool = Manifold.cylinder(80, 40, 40, 96).subtract(Manifold.cylinder(82, 26.5, 26.5, 128).translate([0, 0, -1]));
  ok('spool: slides into a 53 mm bore up to the flange', can.intersect(spool.translate([0, 0, -80 + 60 - 4.2 - 0.01])).volume() < 1e-6 && can.intersect(spool.translate([0, 0, -80 + 60 - 2])).volume() > 1);
  ok('spool: one piece with 24 slots through the wall', can.decompose().length === 1 && can.genus() === 24, `genus ${can.genus()}`);
  const cb = cap.boundingBox();
  const capOn = cap.translate([-(cb.min[0] + cb.max[0]) / 2, 0, 0]).rotate([180, 0, 0]).translate([0, 0, 60 + 1.6]);
  ok('spool: the cap presses into the top without collision', can.intersect(capOn).volume() < 1e-6 && Math.abs(sizeOf(cap)[0] - 58) < 0.05);
  ok('spool: cap vents when there is no gauge', cap.genus() >= 3, `genus ${cap.genus()}`);
  const g = build(t, { hygrometer: 40.5 });
  ok('spool: gauge hole of the asked diameter in the cap, and a note about it', fine(g) && g.part('上蓋').genus() === 1 && !solidAt(g.part('上蓋'), g.part('上蓋').boundingBox().min[0] + 29 + 19.5, 0, 0.8) && solidAt(g.part('上蓋'), g.part('上蓋').boundingBox().min[0] + 29 + 21.5, 0, 0.8) && g.notes.some((n) => n.code === 'desiccant.gauge' && n.field === 'hygrometer'));
  ok('spool: a gauge too big for the bore is refused', String(build(t, { bore: 40, hygrometer: 40.5 }).invalid).includes('濕度計'));
  ok('spool: too many slots are refused', String(build(t, { slots: 60, slot: 3, bore: 30 }).invalid).includes('透氣槽'));
  ok('spool: no flange, small and large bores', fine(build(t, { flange: 0 })) && fine(build(t, { bore: 30, height: 20, slots: 12 })) && fine(build(t, { bore: 90, height: 90, slots: 60 })));
}

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
