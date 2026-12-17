// Batch columns: ambiguous names are reported as conflicts instead of being skipped.
import { batchColumns, parseStudioBatch } from '../../lib/studio/batch.ts';
import { makeBody } from '../../lib/studio/types.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const B = [];
const mk = (kind, extra = {}) => { const b = makeBody(kind, B, extra); B.push(b); return b; };
const plate = mk('box', { name: '底板' });
const t1 = mk('text', { name: '名字' });
const proj = (bodies, vars = []) => ({ version: 1, bodies, vars });

const clean = batchColumns(proj([plate, t1], [{ name: '直徑', expr: '60' }]));
ok('no conflicts: columns as before', clean.conflicts.length === 0 && clean.vars.join() === '直徑' && clean.texts.map((t) => t.name).join() === '名字');

const t2 = mk('text', { name: '名字' });
const dupe = batchColumns(proj([plate, t1, t2]));
ok('two text bodies with one name → conflict, column kept once', dupe.conflicts.length === 1 && /2 個文字物件都叫「名字」/.test(dupe.conflicts[0]) && dupe.texts.length === 1, JSON.stringify(dupe.conflicts));

const clash = batchColumns(proj([plate, t1], [{ name: '名字', expr: '1' }]));
ok('text body named like a variable → conflict, not silently dropped', clash.conflicts.length === 1 && /和變數「名字」同名/.test(clash.conflicts[0]), JSON.stringify(clash.conflicts));

const res = batchColumns(proj([plate, mk('text', { name: '檔名' })], [{ name: 'name', expr: '1' }]));
ok('names that are the file-name column → conflicts', res.conflicts.length === 2 && res.conflicts.every((c) => /檔名／數量欄位/.test(c)), JSON.stringify(res.conflicts));

const parsed = parseStudioBatch('檔名,名字\na,Amy', proj([plate, t1, t2]), () => undefined, () => 'x');
ok('parse refuses while columns conflict', parsed.rows.length === 0 && /欄位名稱有衝突/.test(parsed.error), parsed.error);
const fine = parseStudioBatch('檔名,名字\na,Amy', proj([plate, t1]), () => undefined, () => 'x');
ok('parse works once unique', fine.rows.length === 1 && fine.rows[0].project.bodies[1].shape.text === 'Amy');
process.exitCode = fails ? 1 : 0;
