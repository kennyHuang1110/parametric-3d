// Review 2026-12-22, P0: a model's layout remarks carry a code, a level and a field, and one rule
// (batchVerdict) decides what a batch does with a row. Real font, real jersey template, no browser.
import fs from 'node:fs';
import opentype from 'opentype.js';
import Module from '../../node_modules/manifold-3d/manifold.js';
import { layoutText, textToCrossSection } from '../../lib/text.ts';
import { defaultValues } from '../../lib/template.ts';
import { toNote, noteText, worstLevel, notesAt, batchVerdict, layoutNote } from '../../lib/notes.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const buf = fs.readFileSync(new URL('../../public/fonts/NotoSansTC-Bold.otf', import.meta.url));
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const M = await Module(); M.setup();
const text = (s, o) => textToCrossSection(M, font, s, o);
const codes = (notes) => notes.map((n) => `${toNote(n).code}:${toNote(n).level}`).join(' ');

// ----- helpers -----
ok('a plain string (older templates) is information and keeps its text', toNote('模型已重建').level === 'info' && toNote('模型已重建').code === 'note' && noteText('模型已重建') === '模型已重建');
ok('worst level', worstLevel([]) === null && worstLevel(['x']) === 'info' && worstLevel(['x', { code: 'a', level: 'warn', text: '' }]) === 'warn' && worstLevel([{ code: 'a', level: 'error', text: '' }, { code: 'b', level: 'warn', text: '' }]) === 'error');
ok('notesAt filters by level', notesAt(['x', { code: 'a', level: 'warn', text: 'w' }], 'warn').length === 1);
const W = { code: 'text.merged', level: 'warn', text: '黏字' }, E = { code: 'text.overflow', level: 'error', text: '放不下' }, I = { code: 'text.shrunk', level: 'info', text: '縮字' };
ok('verdict: nothing or information only → ok', batchVerdict([]).status === 'ok' && batchVerdict([I, '舊提示']).status === 'ok' && batchVerdict([I]).info.join() === '縮字');
ok('verdict: a warning → warn, with the reason', batchVerdict([I, W]).status === 'warn' && batchVerdict([I, W]).reasons.join() === '黏字');
ok('verdict: an error wins and lists every reason', batchVerdict([W, E]).status === 'error' && batchVerdict([W, E]).reasons.join() === '放不下,黏字');
ok('verdict: other warnings (over the bed) make an ok row a warn row', batchVerdict([], ['超出成型範圍']).status === 'warn' && batchVerdict([E], ['超出成型範圍']).reasons.length === 2);
ok('layout note: outside the solid is an error, inside the margin a warning, neither nothing', layoutNote(3, 5, 'f', '文字', '縮小').code === 'layout.outside' && layoutNote(3, 5, 'f', '文字', '縮小').level === 'error' && layoutNote(0, 5, 'f', '文字', '縮小').code === 'layout.margin' && layoutNote(0, 5, 'f', '文字', '縮小').level === 'warn' && layoutNote(0.2, 0.3, 'f', '文字', '縮小') === null);

// ----- text layout says what it did, in codes -----
const fits = layoutText(font, 'RIVER RUNNERS', { size: 6.5, fit: { width: 25.2, minSize: 3 } });
ok('shrunk and fits: information with the actual size', fits.notes.length === 1 && fits.notes[0].code === 'text.shrunk' && fits.notes[0].level === 'info' && fits.notes[0].data.size < 6.5 && fits.notes[0].text.includes('字級 6.5 →'), JSON.stringify(fits.notes));
const over = layoutText(font, '新北市週末匹克球代表隊', { size: 6.5, fit: { width: 25.2, minSize: 3 } });
ok('too wide at the smallest size: an error with the room and the excess', over.notes[0].code === 'text.overflow' && over.notes[0].level === 'error' && Math.abs(over.notes[0].data.room - 25.2) < 1e-9 && over.notes[0].data.over > 5 && over.notes[0].text.includes('25.2 mm'), JSON.stringify(over.notes[0]));
ok('plain text that fits: no notes', layoutText(font, 'AMY', { size: 6.5, fit: { width: 25.2, minSize: 3 } }).notes.length === 0);
const notes = [];
text('RIVER RUNNERS', { size: 6.5, bold: 0.2, fit: { width: 25.2, minSize: 3 }, notes, field: 'player' });
ok('bold merging strokes: a warning, and every remark names the field', codes(notes) === 'text.shrunk:info text.merged:warn' && notes.every((n) => n.field === 'player') && notes[1].data.after < notes[1].data.before, JSON.stringify(notes));
const light = [];
text('RIVER RUNNERS', { size: 6.5, bold: 0, fit: { width: 25.2, minSize: 3 }, notes: light, field: 'player' });
ok('the same text without bold only shrinks', codes(light) === 'text.shrunk:info');
const noField = [];
text('口口', { size: 4, bold: 0.6, notes: noField });
ok('no field named: remarks still come, without one', noField.length > 0 && noField.every((n) => n.field === undefined), codes(noField));

// ----- the review's four rows on the jersey (body width 30, number 88) -----
const t = (await import('../../templates/team-jersey/index.ts')).default;
const row = (player, extra = {}) => { const out = t.build({ v: { ...defaultValues(t.params), player, number: '88', width: 30, ...extra }, M, text, images: {}, meshes: {} }); return { notes: out.notes ?? [], verdict: batchVerdict(out.notes ?? []) }; };
const r1 = row('AMY'), r2 = row('RIVER RUNNERS'), r3 = row('新北市週末匹克球隊'), r4 = row('新北市週末匹克球代表隊');
ok('short name: no remarks → ok', r1.notes.length === 0 && r1.verdict.status === 'ok');
ok('long English name: shrunk (info) and merged (warn) → warn', r2.verdict.status === 'warn' && codes(r2.notes) === 'text.shrunk:info text.merged:warn', codes(r2.notes));
ok('nine-character team name: wider than its room at the smallest size → error', r3.verdict.status === 'error' && r3.notes.some((n) => n.code === 'text.overflow' && Math.abs(n.data.room - 25.2) < 0.05 && Math.abs(n.data.over - 1.8) < 0.15), codes(r3.notes));
ok('eleven characters: overflow and beyond the jersey itself → error', r4.verdict.status === 'error' && r4.notes.some((n) => n.code === 'text.overflow' && Math.abs(n.data.over - 7.8) < 0.15) && r4.notes.some((n) => n.code === 'layout.outside'), codes(r4.notes));
ok('default mode packs only the first; with warnings included, the second too', [r1, r2, r3, r4].filter((r) => r.verdict.status === 'ok').length === 1 && [r1, r2, r3, r4].filter((r) => r.verdict.status !== 'error').length === 2);
const w14 = row('WWWWWWWWWWWWWW');
ok('fourteen W: overflow error; inside the jersey but in the margin is a separate warning', w14.verdict.status === 'error' && w14.notes.some((n) => n.code === 'text.overflow' && Math.abs(n.data.over - 13.2) < 0.2) && w14.notes.some((n) => n.code === 'layout.margin' && n.level === 'warn') && !w14.notes.some((n) => n.code === 'layout.outside'), codes(w14.notes));
ok('remarks name the field they are about', r4.notes.every((n) => n.field === 'player'));
ok('a lighter bold clears the merged warning on the long English name', row('RIVER RUNNERS', { bold: 0 }).verdict.status === 'ok');
// Strokes of one character touching is not neighbours fused (follow-up to the review).
const team = ['王小明', '林大同'].map((n) => row(n, { width: 44, number: '100' }));
ok('ordinary Chinese names at the default bold: strokes joined inside characters is information → ok', team.every((r) => r.verdict.status === 'ok' && codes(r.notes) === 'text.strokes-joined:info'), team.map((r) => codes(r.notes)).join(' | '));
ok('…and says so in words', team[0].notes[0].text.includes('同一個字裡有筆畫相連') && team[0].notes[0].text.includes('字與字之間沒有黏住'));
const filled = row('陳小明', { width: 44, number: '100' });
ok('a counter filled by the bold is still a warning', filled.verdict.status === 'warn' && filled.notes.some((n) => n.code === 'text.holes-filled'), codes(filled.notes));
const pairs = [];
text('AB', { size: 10, spacing: 0, bold: 1.2, notes: pairs });
ok('neighbours fused names which characters', pairs.some((n) => n.code === 'text.merged' && n.text.includes('第 1、2 個字') && n.data.pairs === 1), JSON.stringify(pairs.map((n) => n.text)));
const { fusedNeighbours } = await import('../../lib/text.ts');
const lay = layoutText(font, 'A B', { size: 10 });
ok('layout gives outlines per character (spaces have none), the same polygons as the whole line', lay.glyphs.length === 2 && lay.glyphs.flat().length === lay.contours.length && Math.abs(lay.glyphs.flat().flat().reduce((s, p) => s + p[0], 0) - lay.contours.flat().reduce((s, p) => s + p[0], 0)) < 1e-6);
ok('far apart: no fused pair even with a heavy bold; arcs give per-character outlines too', fusedNeighbours(M, layoutText(font, 'A B', { size: 10, spacing: 8 }).glyphs, 1).length === 0 && layoutText(font, 'ABC', { size: 6, arc: { radius: 20, side: 'top' } }).glyphs.length === 3);

// The leaf with sixteen W (the other case in the review).
const leaf = (await import('../../templates/leaf-keyring/index.ts')).default;
const lo = leaf.build({ v: { ...defaultValues(leaf.params), text: 'WWWWWWWWWWWWWWWW' }, M, text, images: {}, meshes: {} });
ok('leaf with sixteen W: overflow by about 19.4 mm → error', batchVerdict(lo.notes).status === 'error' && lo.notes.some((n) => n.code === 'text.overflow' && Math.abs(n.data.over - 19.4) < 0.3 && n.field === 'text'), codes(lo.notes));

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
