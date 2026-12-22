// Review of 9f227ee, P0: a template used as a body in the studio must report the same layout remarks as
// on its own page, bound to the body: on a cache hit too, never mixed up between bodies, gone when the
// body is hidden, deleted or fixed. Real font, real jersey template.
import fs from 'node:fs';
import opentype from 'opentype.js';
import Module from '../../node_modules/manifold-3d/manifold.js';
import { textToCrossSection, layoutText } from '../../lib/text.ts';
import { buildScene } from '../../lib/studio/build.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
import { getTemplate } from '../../templates/index.ts';
import { normalizeValues } from '../../lib/template.ts';
import { exportGate } from '../../lib/studio/export-gate.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const buf = fs.readFileSync(new URL('../../public/fonts/NotoSansTC-Bold.otf', import.meta.url));
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const M = await Module(); M.setup();
const text = (s, o) => textToCrossSection(M, font, s, o);
// The same thing the worker does for a template body.
let builds = 0;
const template = (id, values) => { builds++; const t = getTemplate(id); const v = normalizeValues(t.params, values); const out = t.build({ v, M, text, images: {}, meshes: {} }); return { solid: M.Manifold.union(out.parts.map((p) => p.solid)), notes: out.notes ?? [] }; };
const deps = { M, text, meshes: {}, template };
const jersey = (name, player, extra = {}) => makeBody('template', [], { name, shape: { kind: 'template', templateId: 'team-jersey', values: { player, number: '88', width: 30 } }, ...extra });
const scene = (bodies) => buildScene(normalizeProject({ bodies }), deps);
const codes = (out, id) => out.issues.filter((n) => n.bodyId === id).map((n) => `${n.code}:${n.level}`).join(' ');

// The review's two project files, as bodies.
const long = jersey('球衣 long', 'WWWWWWWWWWWWWW');
let out = scene([long]);
ok('fourteen W: overflow (error), merged and near-the-edge (warn) reach the studio, on the body', codes(out, long.id) === 'text.overflow:error text.merged:warn layout.margin:warn', codes(out, long.id));
ok('…with field, figures and the body id kept', out.issues.every((n) => n.bodyId === long.id && n.field === 'player') && Math.abs(out.issues[0].data.over - 13.2) < 0.2);
ok('…and as step warnings, so the status cannot be a green tick', out.steps.filter((s) => s.bodyId === long.id && s.level === 'warn').length === 3 && out.steps.some((s) => s.msg.includes('文字放不下')), JSON.stringify(out.steps.map((s) => s.level)));
const gate = exportGate({ busy: false, error: null, partial: false, partCount: out.parts.length, steps: out.steps, formulaErrors: [], overBed: null, name: () => '球衣 long' });
ok('the export gate lists them as warnings (single export stays possible, after asking)', gate.blocked.length === 0 && gate.warnings.length === 3 && gate.warnings[0].startsWith('「球衣 long」'));
const zh = jersey('球衣 中文', '新北市週末匹克球代表隊');
out = scene([zh]);
ok('eleven Chinese characters: overflow and outside the solid, both errors', out.issues.some((n) => n.code === 'text.overflow' && Math.abs(n.data.over - 7.8) < 0.15) && out.issues.some((n) => n.code === 'layout.outside' && n.level === 'error'), codes(out, zh.id));
ok('the solid is still built (remarks are not failures of the step)', out.parts.length === 1 && !out.parts[0].solid.isEmpty() && !out.steps.some((s) => s.level === 'error'));

// Cache hit: built once, reported every time.
const before = builds;
const again = scene([long]);
ok('second build is a cache hit and still reports the remarks', builds === before && codes(again, long.id) === 'text.overflow:error text.merged:warn layout.margin:warn', `${builds - before} rebuilds`);

// Two bodies, same template: each gets its own; the same values share the cached remarks without sharing ids.
const fineBody = jersey('球衣 A', 'AMY', { pos: [80, 0, 0] });
const twin = { ...jersey('球衣 long 2', 'WWWWWWWWWWWWWW'), pos: [0, 80, 0] };
out = scene([long, fineBody, twin]);
ok('a clean body beside a bad one has no remarks', codes(out, fineBody.id) === '' && !out.steps.some((s) => s.bodyId === fineBody.id));
ok('two bodies with the same values both report, each under its own id', codes(out, long.id) === codes(out, twin.id) && codes(out, twin.id) !== '' && out.issues.filter((n) => n.bodyId === twin.id).length === 3 && out.issues.length === 6);

// Hidden, deleted, fixed.
out = scene([{ ...long, hidden: true }, fineBody]);
ok('a hidden body leaves no remarks', out.issues.length === 0 && out.steps.length === 0, JSON.stringify(out.issues.map((n) => n.code)));
ok('a deleted body leaves no remarks', scene([fineBody]).issues.length === 0);
const fixed = { ...long, shape: { ...long.shape, values: { ...long.shape.values, player: 'AMY' } } };
out = scene([fixed]);
ok('changing the name back clears the layout remarks', out.issues.length === 0 && out.steps.length === 0);
// A geometry warning of another kind stays when the layout is fixed.
const cut = makeBody('cylinder', [fixed], { name: '沒碰到的孔', op: 'cut', pos: [200, 200, 0] });
out = scene([fixed, cut]);
ok('…while other step warnings (a cut that touches nothing) stay', out.issues.length === 0 && out.steps.length === 1 && out.steps[0].bodyId === cut.id);

// Information is kept as an issue but is not a step warning.
const qr = makeBody('template', [], { name: 'QR', shape: { kind: 'template', templateId: 'qr-plate', values: {} } });
out = scene([qr]);
ok('information (QR size) is listed but is not a step warning', out.issues.some((n) => n.code === 'qr.size' && n.level === 'info') && out.steps.length === 0);
// An older deps.template that returns just a solid still works.
const plain = buildScene(normalizeProject({ bodies: [jersey('舊', 'BEN')] }), { ...deps, template: (id, v) => template(id, v).solid });
ok('a template function returning only a solid (older callers) still builds, without remarks', plain.parts.length === 1 && plain.issues.length === 0);

// P2: where the fused characters are, in the text as typed.
const notes = [];
text('A WW', { size: 10, spacing: 0, bold: 1.2, notes, field: 'player' });
const m = notes.find((n) => n.code === 'text.merged');
ok('"A WW": the fused pair is named and counted with the space (3rd and 4th), not as 2nd and 3rd', !!m && m.text.includes('「W」與「W」（第 3、4 個字）') && !m.text.includes('第 2、3'), m?.text);
ok('…with the range of those characters for highlighting the field', JSON.stringify(m?.range) === '[2,4]');
const lay = layoutText(font, ' A  W', { size: 10 });
ok('positions count leading and repeated spaces', lay.glyphChars.join() === '1,4' && lay.glyphs.length === 2);
const arc = layoutText(font, 'A B', { size: 6, arc: { radius: 20, side: 'top' } });
ok('bent text keeps positions too', arc.glyphChars.join() === '0,2');
const zhNotes = [];
text('口口', { size: 6, spacing: 0, bold: 0.8, notes: zhNotes });
ok('Chinese characters are named as typed', zhNotes.some((n) => n.code === 'text.merged' && n.text.includes('「口」與「口」（第 1、2 個字）')), zhNotes.map((n) => n.text).join(' | '));

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
