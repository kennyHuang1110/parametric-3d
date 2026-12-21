// UI-07: the order problems are walked in, stepping, their one-line text, and filament per colour.
import { orderIssues, issueText, stepIssue, areaText } from '../../lib/issues.ts';
import { byFilament, AMS_SLOTS } from '../../lib/filament.ts';
// A stand-in for lib/estimate (which imports a JSON config): solid print at 1.24 g/cm³.
const estimate = (volume) => ({ grams: (volume / 1000) * 1.24, meters: volume / 2405 });
const DEFAULT_PRINT = estimate;
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const it = (kind, part, extra = {}) => ({ kind, part, center: [1, 2, 3.25], min: [0, 0, 3], max: [2, 4, 3.5], area: 12, ...extra });

const mixed = [it('overhang', 0), it('bridge', 0), it('narrow', 1, { size: 0.42 }), it('thin', 0, { size: 0.6, area: 250 }), it('ring', 0, { size: 0.8 }), it('overlap', 0, { other: 1, size: 5.25 })];
const ord = orderIssues(mixed);
ok('order: overlap, ring, thin, narrow, overhang; bridges are not listed', ord.map((i) => i.kind).join() === 'overlap,ring,thin,narrow,overhang');
ok('order keeps same-kind items in their order', orderIssues([it('thin', 0, { size: 1 }), it('thin', 1, { size: 2 })]).map((i) => i.part).join() === '0,1');
ok('nothing in, nothing out', orderIssues([]).length === 0);

ok('step forward wraps', stepIssue(0, 1, 3) === 1 && stepIssue(2, 1, 3) === 0);
ok('step back wraps', stepIssue(0, -1, 3) === 2 && stepIssue(1, -1, 3) === 0);
ok('one item stays put; none is 0', stepIssue(0, 1, 1) === 0 && stepIssue(0, -1, 1) === 0 && stepIssue(0, 1, 0) === 0);

const names = ['底板', '文字'];
ok('text: ring with what is left and the height', issueText(ord[1], names) === '孔邊只剩 0.80 mm（Z 3.3）' || issueText(ord[1], names) === '孔邊只剩 0.80 mm（Z 3.2）', issueText(ord[1], names));
ok('text: thin wall with area in cm² above 100 mm²', issueText(ord[2], names) === '壁厚 0.60 mm・2.5 cm²', issueText(ord[2], names));
ok('text: overlap names the other part', issueText(ord[0], names) === '和「文字」重疊 5.3 mm³' || issueText(ord[0], names) === '和「文字」重疊 5.2 mm³', issueText(ord[0], names));
ok('area text switches units', areaText(99) === '99 mm²' && areaText(100) === '1.0 cm²');

// Filament per colour.
const parts = [
  { name: '底板', color: '#1F3A2A', volume: 4000, area: 3000 },
  { name: '文字', color: '#e6cba0', volume: 300, area: 900 },
  { name: '邊框', color: '#1f3a2a', volume: 1000, area: 1500 },
];
const f = byFilament(parts, DEFAULT_PRINT);
ok('same colour (any case) shares a spool; heaviest first', f.length === 2 && f[0].color === '#1f3a2a' && f[0].parts.join() === '底板,邊框', JSON.stringify(f.map((x) => [x.color, x.parts])));
const total = parts.reduce((n, p) => n + estimate(p.volume).grams, 0);
ok('per-colour grams add up to the total', Math.abs(f.reduce((n, x) => n + x.grams, 0) - total) < 1e-9);
ok('metres follow grams', f.every((x) => x.meters > 0) && f[0].meters > f[1].meters);
ok('one AMS has four slots', AMS_SLOTS === 4);
ok('no parts, no filaments', byFilament([], DEFAULT_PRINT).length === 0);

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
