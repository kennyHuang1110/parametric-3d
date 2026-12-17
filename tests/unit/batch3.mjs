// Batch CSV with exposed params: text / font / colour / visibility / variable columns, a copy count, errors by row.
import { batchColumns, parseStudioBatch, studioBatchTemplate } from '../../lib/studio/batch.ts';
import { parseCsv } from '../../lib/csv.ts';
import { makeBody } from '../../lib/studio/types.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const B = [];
const mk = (kind, extra = {}) => { const b = makeBody(kind, B, extra); B.push(b); return b; };
const plate = mk('box', { name: '底板', color: '#184c3d' });
const name = mk('text', { name: '名字' });
name.shape = { ...name.shape, text: 'Amy' };
const moon = mk('cylinder', { name: '月亮' });
const p = {
  version: 1,
  bodies: B,
  vars: [{ name: '長度', expr: '65' }, { name: '厚度', expr: '3' }],
  params: [
    { label: '姓名', kind: 'text', target: name.id },
    { label: '字型', kind: 'font', target: name.id },
    { label: '主色', kind: 'color', target: plate.id },
    { label: '月亮裝飾', kind: 'visible', target: moon.id },
    { label: '長度', kind: 'var', target: '長度', min: 40, max: 100 },
  ],
};
const cols = batchColumns(p);
ok('columns: params, then the un-exposed variable; the exposed text body is not listed twice', cols.params.length === 5 && cols.vars.join() === '厚度' && cols.texts.length === 0 && cols.conflicts.length === 0, JSON.stringify({ vars: cols.vars, texts: cols.texts, conflicts: cols.conflicts }));
const tpl = parseCsv(studioBatchTemplate(p, 'leaf'));
ok('template header', tpl[0].join() === '檔名,數量,姓名,字型,主色,月亮裝飾,長度,厚度', tpl[0].join());
ok('template row has current values', tpl[1].join() === 'leaf,1,Amy,Noto Sans TC 粗體,#184c3d,是,65,3', tpl[1].join());

const csv = ['檔名,姓名,數量,字型,主色,月亮裝飾,長度', 'leaf-amy,Amy,2,Noto Sans TC 粗體,#184C3D,是,65', 'leaf-kenny,Kenny,1,Noto Sans TC 粗體,#23394A,否,60'].join('\n');
const r = parseStudioBatch(csv, p, () => undefined, (i) => `row-${i}`);
ok('two rows → three files with unique names', !r.error && r.rows.map((x) => x.name).join() === 'leaf-amy-1,leaf-amy-2,leaf-kenny', r.error ?? r.rows.map((x) => x.name).join());
ok('copies share the row\'s project', r.rows[0].project === r.rows[1].project && r.rows[0].line === 2 && r.rows[1].line === 2);
ok('values applied: text, colour, visibility, variable', r.rows[2].project.bodies[1].shape.text === 'Kenny' && r.rows[2].project.bodies[0].color === '#23394a' && r.rows[2].project.bodies[2].hidden === true && r.rows[2].project.vars[0].expr === '60');
ok('no errors on good rows', r.rows.every((x) => x.errors.length === 0), JSON.stringify(r.rows.map((x) => x.errors)));

const bad = parseStudioBatch(['檔名,姓名,數量,字型,主色,月亮裝飾', 'a,Amy,0,Noto Sans TC 粗體,#184C3D,是', 'b,Amy,2,Comic Sans,#184C3D,是', 'c,Amy,1,Noto Sans TC 粗體,green,是', 'd,Amy,1,Noto Sans TC 粗體,#184C3D,maybe', 'e,Amy,x,,,'].join('\n'), p, () => undefined, (i) => `row-${i}`);
const byName = Object.fromEntries(bad.rows.map((x) => [x.name, x]));
ok('count 0 → error on that line', byName.a.errors.some((m) => /整數/.test(m)) && byName.a.line === 2, JSON.stringify(byName.a.errors));
ok('unknown font → error naming the font, still 2 copies listed', byName['b-1'].errors.some((m) => /找不到字型「Comic Sans」/.test(m)) && byName['b-2'], JSON.stringify(byName['b-1']?.errors));
ok('bad colour → error', byName.c.errors.some((m) => /色碼/.test(m)));
ok('bad visibility → error', byName.d.errors.some((m) => /是／否/.test(m)));
ok('count x → error, empty cells keep values', byName.e.errors.some((m) => /整數/.test(m)) && byName.e.project.bodies[1].shape.text === 'Amy');
const many = parseStudioBatch('檔名,數量\nz,99', p, () => undefined, () => 'x');
ok('count above 50 clamps with a warning', many.rows.length === 50 && many.rows[0].warnings.some((m) => /最多 50/.test(m)));
ok('a param named like the count column conflicts', batchColumns({ ...p, params: [{ label: '數量', kind: 'text', target: name.id }] }).conflicts.length === 1);
ok('unknown column lists params among the usable ones', /可用：檔名、數量、姓名/.test(parseStudioBatch('檔名,顏色\na,b', p, () => undefined, () => 'x').error));
process.exitCode = fails ? 1 : 0;
