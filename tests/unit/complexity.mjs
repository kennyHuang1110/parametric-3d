// Art relief, phase 3 (AI-06): outline measures, thin lines and narrow gaps, the clean-up, optimise suggestions; the API key's format check.
import Module from '../../node_modules/manifold-3d/manifold.js';
import { defaultValues } from '../../lib/template.ts';
import { toNote } from '../../lib/notes.ts';
import { suggest, compare, describe, MODES } from '../../lib/relief/complexity.ts';
import { checkKeyFormat, isLoopbackHost } from '../../lib/ai/key-format.ts';
const M = await Module(); M.setup();
const { Manifold } = M;
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const t = (await import('../../templates/art-relief/index.ts')).default;
const img = (w, h, fn) => { const gray = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gray[y * w + x] = fn(x, y); return { width: w, height: h, gray, alpha: new Float32Array(w * h).fill(1) }; };
function build(extra = {}, image) {
  const v = { ...defaultValues(t.params), ...extra };
  const out = t.build({ v, M, text: () => M.CrossSection.compose([]), images: image ? { image } : {}, meshes: {} });
  const notes = (out.notes ?? []).map(toNote);
  const c = notes.find((n) => n.code === 'relief.complexity');
  const all = Manifold.union(out.parts.map((p) => p.solid));
  const probs = out.parts.filter((p) => p.solid.status() !== 'NoError').map((p) => p.name);
  for (let i = 0; i < out.parts.length; i++) for (let j = i + 1; j < out.parts.length; j++) if (out.parts[i].solid.intersect(out.parts[j].solid).volume() > 1e-3) probs.push('overlap');
  return { v, parts: out.parts, notes, stats: c?.data, rows: c?.rows, all, probs, tri: out.parts.reduce((n, p) => n + p.solid.numTri(), 0) };
}

/* ---------- measures on shapes whose answers are known ---------- */
// A 40 mm disc on an 80 × 80 plate, two levels: one island, outline = its circumference, printed for 8 layers.
const disc = build({ levels: 2, width: 80, smooth: 0 }, img(160, 160, (x, y) => (Math.hypot(x - 79.5, y - 79.5) < 40 ? 1 : 0)));
ok('disc: one island, no holes, outline about π × 40 mm (traced from pixels, so a little longer) on each of 8 layers', disc.rows.length === 2 && disc.rows[1][2] === 1 && disc.rows[1][3] === 0 && near(disc.rows[1][4], Math.PI * 40, 8) && disc.rows[1][1] === 8, JSON.stringify(disc.rows[1]));
ok('…the plate: one island, 320 mm around, 6 layers', disc.rows[0][2] === 1 && near(disc.rows[0][4], 320, 0.5) && disc.rows[0][1] === 6);
ok('totals: length is every layer\'s outline; island-layers 6 + 8; nothing thin, nothing hanging', near(disc.stats.length, 320 * 6 + disc.rows[1][4] * 8, 1) && disc.stats.islandLayers === 14 && disc.stats.maxIslands === 1 && disc.stats.thin < 0.05 && disc.stats.gaps < 0.05 && disc.stats.overhang < 1e-6 && disc.stats.changes === 1 && disc.stats.levels === 2);
ok('a clean shape has no thin-line or gap warning', !disc.notes.some((n) => ['relief.thin-lines', 'relief.narrow-gaps', 'relief.tiny'].includes(n.code)));
// A ring with a hole.
const ring = build({ levels: 2, width: 80, smooth: 0 }, img(160, 160, (x, y) => { const r = Math.hypot(x - 79.5, y - 79.5); return r < 50 && r > 30 ? 1 : 0; }));
ok('ring: one island with one hole, outline = both circles', ring.rows[1][2] === 1 && ring.rows[1][3] === 1 && near(ring.rows[1][4], Math.PI * (50 + 30), 14), JSON.stringify(ring.rows[1]));
// Four bars 0.3 mm wide (thinner than the 0.48 mm feature) and one 4 mm bar; a 0.3 mm slit in a block.
const bars = img(400, 200, (x, y) => (y > 40 && y < 160 && ((x >= 40 && x < 240 && (x - 40) % 50 < 1.5) || (x >= 300 && x < 320)) ? 1 : 0));
const thin = build({ levels: 2, width: 80, smooth: 0, detail: 0.15 }, bars);
ok('lines thinner than the feature are measured and warned about', thin.stats.thin > 20 && thin.notes.some((n) => n.code === 'relief.thin-lines' && n.level === 'warn' && n.field === 'clean'), `${thin.stats.thin.toFixed(1)} mm²`);
const slit = build({ levels: 2, width: 80, smooth: 0, detail: 0.15 }, img(400, 200, (x, y) => (y > 40 && y < 160 && x > 100 && x < 300 && !(x >= 199 && x < 200.5) ? 1 : 0)));
ok('a slit narrower than the feature is measured and warned about', slit.stats.gaps > 4 && slit.notes.some((n) => n.code === 'relief.narrow-gaps' && n.level === 'warn'), `${slit.stats.gaps.toFixed(1)} mm²`);
ok('a wider "smallest feature" finds more; a narrower one less', build({ levels: 2, width: 80, smooth: 0, detail: 0.15, minFeature: 0.2 }, bars).stats.thin < 1 && build({ levels: 2, width: 80, smooth: 0, detail: 0.15, minFeature: 1.2 }, bars).stats.thin > thin.stats.thin - 1e-6);

/* ---------- the clean-up ---------- */
const cleaned = build({ levels: 2, width: 80, smooth: 0, detail: 0.15, clean: 0.6 }, bars);
ok('去除細線 0.6: the thin bars go, the 4 mm bar stays whole, no warning left', cleaned.probs.length === 0 && cleaned.rows[1][2] === 1 && cleaned.stats.thin < 0.5 && !cleaned.notes.some((n) => n.code === 'relief.thin-lines') && near(cleaned.parts[1].solid.volume(), 4 * 24 * 1.6, 8), `${cleaned.rows[1][2]} island(s), ${cleaned.parts[1].solid.volume().toFixed(0)} mm³`);
const closed = build({ levels: 2, width: 80, smooth: 0, detail: 0.15, clean: 0.6 }, img(400, 200, (x, y) => (y > 40 && y < 160 && x > 100 && x < 300 && !(x >= 199 && x < 200.5) ? 1 : 0)));
ok('…and the narrow slit closes', closed.stats.gaps < 0.5 && closed.rows[1][2] === 1 && closed.probs.length === 0);
ok('cleaning keeps every level inside the one below', build({ clean: 0.8, levels: 8 }).stats.overhang < 1e-6 && build({ clean: 0.8, levels: 8 }).probs.length === 0);

/* ---------- the default and the modes ---------- */
const d = build();
ok('the sample reports its measures and has no warning', d.stats && d.stats.length > 1000 && d.stats.levels === 8 && d.rows.length === 8 && !d.notes.some((n) => n.level !== 'info'), d.notes.filter((n) => n.level !== 'info').map((n) => n.code).join());
ok('three modes; 精緻優先 proposes nothing', MODES.map((m) => m.id).join() === 'fine,balanced,fast' && Object.keys(suggest(d.v, 'fine')).length === 0);
const bal = suggest(d.v, 'balanced'), fast = suggest(d.v, 'fast');
ok('balanced: a little smoothing, specks and lines under the feature removed; levels kept', bal.smooth === 0.3 && near(bal.clean, 0.48) && bal.speck > 0.3 && bal.levels === undefined && bal.detail === undefined, JSON.stringify(bal));
ok('fast: more of each, at most 5 levels, coarser sampling', fast.smooth === 0.6 && near(fast.clean, 0.8) && fast.levels === 5 && fast.detail === 0.4 && fast.speck > bal.speck, JSON.stringify(fast));
ok('a mode never makes a setting finer than it is', Object.keys(suggest({ ...d.v, smooth: 2, speck: 10, clean: 1.5, levels: 3, detail: 0.8 }, 'fast')).length === 0 && suggest({ ...d.v, nozzle: '0.6' }, 'balanced').clean > bal.clean);
// A noisy picture: the modes must really simplify it.
const noisy = img(300, 150, (x, y) => Math.min(1, Math.max(0, 0.5 + 0.3 * Math.sin(x / 17) * Math.cos(y / 13) + (((x * 7919 + y * 104729) % 97) / 97 - 0.5) * 0.5)));
const n0 = build({ smooth: 0 }, noisy), n1 = build({ smooth: 0, ...suggest({ ...d.v, smooth: 0 }, 'balanced') }, noisy), n2 = build({ smooth: 0, ...suggest({ ...d.v, smooth: 0 }, 'fast') }, noisy);
ok('noisy picture: balanced cuts outline length and islands, fast cuts further; all still valid solids', n1.probs.length === 0 && n2.probs.length === 0 && n1.stats.length < n0.stats.length * 0.6 && n2.stats.length < n1.stats.length && n1.stats.islandLayers < n0.stats.islandLayers * 0.3 && n2.stats.maxIslands <= n1.stats.maxIslands && n2.tri < n1.tri && n1.tri < n0.tri, `${(n0.stats.length / 1000).toFixed(1)} → ${(n1.stats.length / 1000).toFixed(1)} → ${(n2.stats.length / 1000).toFixed(1)} m; islands×layers ${n0.stats.islandLayers} → ${n1.stats.islandLayers} → ${n2.stats.islandLayers}; tri ${n0.tri} → ${n1.tri} → ${n2.tri}`);
ok('…and what could not print is gone after balancing', n0.notes.some((n) => n.code === 'relief.thin-lines' || n.code === 'relief.tiny') && n1.stats.thin < n0.stats.thin * 0.2);
const rows = compare(n0.stats, n1.stats);
ok('comparison: one row per measure with the percent change; length in metres', rows.length === 8 && rows[0].key === 'length' && rows[0].unit === 'm' && near(rows[0].before, n0.stats.length / 1000) && rows[0].change < -40 && rows.find((r) => r.key === 'levels').change === 0 && describe(n0.stats).length === 8);
ok('same values, same measures', JSON.stringify(build({ smooth: 0 }, noisy).stats) === JSON.stringify(n0.stats));

/* ---------- API key format ---------- */
const good = 'AIza' + 'Sy'.repeat(4) + '_abcDEF-1234567890abcdefgXYZ';
ok('a key-shaped string passes, with spaces and quotes around it removed', checkKeyFormat(good).ok && checkKeyFormat(`  "${good}" \n`).key === good);
ok('both Google key styles pass: "AIza…" and the newer "AQ.…" with a dot', checkKeyFormat('AIza' + 'x'.repeat(35)).ok && checkKeyFormat('AQ.' + 'x'.repeat(40)).key === 'AQ.' + 'x'.repeat(40));
ok('a key in the other company\'s field is refused; OpenAI keys pass in their own', checkKeyFormat('sk-proj-' + 'x'.repeat(156), 'openai').ok && !checkKeyFormat('sk-proj-' + 'x'.repeat(40), 'google').ok && !checkKeyFormat('AQ.' + 'x'.repeat(40), 'openai').ok && !checkKeyFormat('AIza' + 'x'.repeat(35), 'openai').ok);
ok('refused: empty, too short, too long, spaces or other characters inside, not a string', [checkKeyFormat(''), checkKeyFormat('   '), checkKeyFormat('abc123'), checkKeyFormat('a'.repeat(401)), checkKeyFormat(good.slice(0, 20) + ' ' + good.slice(20)), checkKeyFormat(good + '\nGEMINI_API_KEY=x'), checkKeyFormat(good + '<script>'), checkKeyFormat(undefined), checkKeyFormat(12345678901234567890)].every((r) => !r.ok && r.error.length > 3));
ok('the error never repeats what was typed', !checkKeyFormat('secret value with spaces 1234567890').error.includes('secret'));
ok('only this computer\'s own names count as local', ['localhost', 'localhost:3000', '127.0.0.1:3123', '[::1]:3000'].every(isLoopbackHost) && ['example.com', '192.168.1.5:3000', 'localhost.evil.com', 'evil.com:localhost', '', null, '127.0.0.1.evil.com'].every((h) => !isLoopbackHost(h)));

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
