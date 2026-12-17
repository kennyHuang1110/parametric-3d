// Exposed params: cleaning, values, setting values (text, font, colour, visibility, variable) with errors.
import { cleanParams, freeLabel, paramValue, setParamValue, resolveFont } from '../../lib/studio/params.ts';
import { makeBody } from '../../lib/studio/types.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const B = [];
const mk = (kind, extra = {}) => { const b = makeBody(kind, B, extra); B.push(b); return b; };
const plate = mk('box', { name: '底板', color: '#184c3d' });
const name = mk('text', { name: '名字' });
name.shape = { ...name.shape, text: 'Amy', font: 'font:' + 'a'.repeat(64) + '/MyFont.ttf' };
const moon = mk('cylinder', { name: '月亮' });
const p = { version: 1, bodies: B, vars: [{ name: '長度', expr: '65' }] };
const params = [
  { label: '姓名', kind: 'text', target: name.id },
  { label: '字型', kind: 'font', target: name.id },
  { label: '主色', kind: 'color', target: plate.id },
  { label: '月亮裝飾', kind: 'visible', target: moon.id },
  { label: '長度', kind: 'var', target: '長度', min: 40, max: 100, step: 1 },
];

const c = cleanParams([...params, { label: '姓名', kind: 'text', target: name.id }, { label: '壞', kind: 'text', target: plate.id }, { label: '沒了', kind: 'var', target: 'x' }, { label: '檔名', kind: 'nope', target: plate.id }, null], p);
ok('clean keeps valid, unique, existing targets; text/font need a text body', c.length === 5 && c.map((x) => x.label).join() === '姓名,字型,主色,月亮裝飾,長度', JSON.stringify(c.map((x) => x.label)));
ok('clean keeps the var range', c[4].min === 40 && c[4].max === 100 && c[4].step === 1);
ok('clean → undefined when nothing', cleanParams([], p) === undefined && cleanParams('x', p) === undefined);
ok('free label avoids reserved and taken', freeLabel(params, '姓名') === '姓名 2' && freeLabel(params, '檔名') === '檔名 2' && freeLabel(params, '新的') === '新的');

ok('values', paramValue(p, params[0]) === 'Amy' && paramValue(p, params[1]) === 'MyFont.ttf' && paramValue(p, params[2]) === '#184c3d' && paramValue(p, params[3]) === '是' && paramValue(p, params[4]) === '65');

let r = setParamValue(p, params[0], 'Kenny');
ok('set text', r.project && r.project.bodies[1].shape.text === 'Kenny' && p.bodies[1].shape.text === 'Amy');
r = setParamValue(p, params[1], 'Noto Sans TC 粗體');
ok('set font by built-in label', r.project && r.project.bodies[1].shape.font === 'noto-sans-tc-bold');
r = setParamValue(p, params[1], 'MyFont.ttf');
ok('set font by imported file name', r.project && r.project.bodies[1].shape.font.startsWith('font:'));
r = setParamValue(p, params[1], 'Comic.ttf');
ok('unknown font → error listing options', r.error && /找不到字型「Comic.ttf」/.test(r.error) && r.error.includes('MyFont.ttf'), r.error);
r = setParamValue(p, params[2], '23394A');
ok('set colour without #', r.project && r.project.bodies[0].color === '#23394a');
r = setParamValue(p, params[2], 'red');
ok('bad colour → error', r.error && /色碼/.test(r.error), r.error);
r = setParamValue(p, params[3], '否');
ok('visibility 否 hides', r.project && r.project.bodies[2].hidden === true);
r = setParamValue(p, params[3], 'on');
ok('visibility on shows', r.project && r.project.bodies[2].hidden === false);
r = setParamValue(p, params[3], 'maybe');
ok('bad visibility → error', !!r.error);
r = setParamValue(p, params[4], '長度*2');
ok('set variable formula', r.project && r.project.vars[0].expr === '長度*2');
ok('resolveFont unknown → null', resolveFont(p, 'nope') === null && resolveFont(p, 'noto-sans-tc-bold') === 'noto-sans-tc-bold');
process.exitCode = fails ? 1 : 0;
