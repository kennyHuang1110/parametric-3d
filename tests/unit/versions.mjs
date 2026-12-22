// Phase 8: comparing two versions of a design: variables, bodies (by id), holes, text, colours, figures.
import { diffProjects, diffStats } from '../../lib/studio/versions.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };

const B = [];
const add = (kind, patch) => { const b = makeBody(kind, B, patch); B.push(b); return b; };
const plate = add('box', { name: '底板', color: '#1f3a2a' });
const text = add('text', { name: '名字', color: '#e6cba0' });
const hole = add('fastener', { name: '螺絲孔', pos: [10, 5, 10] });
const a = normalizeProject({ bodies: B, vars: [{ name: '寬', expr: '60' }, { name: '壁厚', expr: '2' }] });
const clone = () => structuredClone(a);
const find = (rows, label) => rows.find((r) => r.label === label);

ok('same project: no rows', diffProjects(a, clone()).length === 0);

// Variables.
{
  const b = clone();
  b.vars = [{ name: '寬', expr: '80' }, { name: '高', expr: '寬/2' }];
  const rows = diffProjects(a, b);
  ok('variable changed', find(rows, '寬')?.before === '60' && find(rows, '寬')?.after === '80' && find(rows, '寬').kind === 'changed');
  ok('variable added and removed', find(rows, '高')?.kind === 'added' && find(rows, '高').after === '寬/2' && find(rows, '壁厚')?.kind === 'removed');
  ok('only variable rows', rows.every((r) => r.group === '變數') && rows.length === 3);
}
// Text, colour, size, position (a hole moving).
{
  const b = clone();
  b.bodies[1].shape.text = 'Amy';
  b.bodies[1].color = '#F5F5F5';
  b.bodies[0].shape.w = 45;
  b.bodies[2].pos = [12, 5, 10];
  b.bodies[2].shape.size = 'M4';
  const rows = diffProjects(a, b);
  ok('text content', find(rows, '名字・內容')?.after === 'Amy' || rows.some((r) => r.label.startsWith('名字・') && r.after === 'Amy'), JSON.stringify(rows.map((r) => r.label)));
  ok('colour', find(rows, '名字・顏色')?.before === '#e6cba0' && find(rows, '名字・顏色').after === '#F5F5F5');
  ok('box width with its field label', rows.some((r) => r.label.startsWith('底板・') && r.before === '30' && r.after === '45'), JSON.stringify(rows.filter((r) => r.label.startsWith('底板'))));
  ok('hole position', find(rows, '螺絲孔・位置')?.before === '10, 5, 10' && find(rows, '螺絲孔・位置').after === '12, 5, 10');
  ok('hole size shows the option', rows.some((r) => r.label.startsWith('螺絲孔・') && r.after.includes('M4')), JSON.stringify(rows.filter((r) => r.label.startsWith('螺絲孔'))));
  ok('five rows, all changed', rows.length === 5 && rows.every((r) => r.kind === 'changed'), String(rows.length));
}
// Same colour in another case is not a change; a cut body's colour does not matter.
{
  const b = clone();
  b.bodies[0].color = '#1F3A2A';
  b.bodies[2].color = '#000000';
  ok('colour case and cut-body colour are not changes', diffProjects(a, b).length === 0, JSON.stringify(diffProjects(a, b)));
}
// Bodies added, removed, renamed, reordered.
{
  const b = clone();
  b.bodies[0].name = '大底板';
  b.bodies.splice(2, 1);
  b.bodies.push(makeBody('cylinder', b.bodies, { name: '吊孔', op: 'cut' }));
  b.bodies = [b.bodies[1], b.bodies[0], b.bodies[2]];
  const rows = diffProjects(a, b);
  ok('rename is a change of the same body', find(rows, '大底板・名稱')?.before === '底板');
  ok('added body with what it is', find(rows, '吊孔')?.kind === 'added' && find(rows, '吊孔').after === '圓柱・挖掉');
  ok('removed body', find(rows, '螺絲孔')?.kind === 'removed');
  ok('order of the bodies both have', find(rows, '時間軸順序')?.before === '底板 → 名字' && find(rows, '時間軸順序').after === '名字 → 大底板');
}
// Sketch outline, colour plan, formulas, print objects, exposed fields.
{
  const S = [];
  const sk = makeBody('sketch', S, { name: '外框' });
  const p1 = normalizeProject({ bodies: [sk] });
  const p2 = structuredClone(p1);
  p2.bodies[0].shape.loops[0].push([5, 30, 0]);
  p2.bodies[0].exprs = { 'shape:h': '壁厚*2' };
  p2.colors = { mode: 'height', base: '#2f3b52', changes: [{ z: 2.4, color: '#f2c14e' }], layerH: 0.2, firstH: 0.2 };
  p2.objects = [{ id: 'o1', name: '名牌' }];
  p2.params = [{ label: '姓名', kind: 'var', target: '寬' }];
  const rows = diffProjects(p1, p2);
  ok('sketch outline: counts of points', find(rows, '外框・草圖輪廓')?.before === '1 個輪廓、4 點' && find(rows, '外框・草圖輪廓').after === '1 個輪廓、5 點');
  ok('formula bound', find(rows, '外框・公式 h')?.after === '壁厚*2' && find(rows, '外框・公式 h').before === '（無）');
  ok('colour mode', find(rows, '分色方式')?.after === '依高度換色');
  ok('print objects and exposed fields', find(rows, '列印物件')?.after === '名牌' && find(rows, '姓名')?.kind === 'added' && find(rows, '姓名').after === '變數：寬');
  const p3 = structuredClone(p2);
  p3.colors.changes[0].z = 3;
  ok('change height', diffProjects(p2, p3).length === 1 && find(diffProjects(p2, p3), '第 1 個換色')?.after.includes('要求 Z 3 mm'));
}
// A picture is not dumped into the table.
{
  const I = [];
  const img = makeBody('image', I, { name: 'Logo' });
  const p1 = normalizeProject({ bodies: [img] });
  const p2 = structuredClone(p1);
  p2.bodies[0].shape.src = 'data:image/png;base64,' + 'A'.repeat(5000);
  const rows = diffProjects(p1, p2);
  ok('picture change is shown as （圖片）, not the data', rows.length === 1 && rows[0].after === '（圖片）', JSON.stringify(rows).slice(0, 120));
}

// Review 2026-12-22: three changes that used to compare as "no difference".
{
  const P = [];
  const mk = (kind, patch) => { const x = makeBody(kind, P, patch); P.push(x); return x; };
  const p1 = mk('box', { name: '底板 A' }), t1 = mk('text', { name: '文字 A' }), p2 = mk('box', { name: '底板 B' }), t2 = mk('text', { name: '文字 B' });
  const base = normalizeProject({ bodies: P, colors: { mode: 'height', base: '#2f3b52', changes: [{ z: 2, color: '#f2c14e' }], layerH: 0.2, firstH: 0.2 } });
  ok('control: the same project still compares as identical', diffProjects(base, structuredClone(base)).length === 0);

  // 1. Layer height 0.20 → 0.16 moves the real change from 2.00 to 1.96 mm.
  const b = structuredClone(base);
  b.colors.layerH = 0.16;
  const rows = diffProjects(base, b);
  ok('layer height change is listed', find(rows, '層高')?.before === '0.2 mm' && find(rows, '層高').after === '0.16 mm', JSON.stringify(rows));
  const ch = find(rows, '第 1 個換色');
  ok('…with the asked-for and the actual change height on both sides', ch && ch.before.includes('要求 Z 2 mm') && ch.before.includes('實際 Z 2 mm') && ch.after.includes('要求 Z 2 mm') && ch.after.includes('實際 Z 1.96 mm'), JSON.stringify(ch));
  const { colorBands } = await import('../../lib/studio/colors.ts');
  ok('the actual height shown is the one the export cuts at', colorBands(b.colors)[0].z1 === 1.96 && colorBands(base.colors)[0].z1 === 2);
  const f = structuredClone(base);
  f.colors.firstH = 0.28;
  ok('first layer change is listed too', find(diffProjects(base, f), '首層高度')?.after === '0.28 mm' && !!find(diffProjects(base, f), '第 1 個換色'));
  const same = structuredClone(base);
  same.colors.changes[0].z = 2.04; // snaps to the same layer, but what was asked for changed
  ok('a different request landing on the same layer still shows (request differs)', find(diffProjects(base, same), '第 1 個換色')?.after.includes('要求 Z 2.04 mm'));
  const more = structuredClone(base);
  more.colors.changes.push({ z: 3, color: '#c0392b' });
  ok('an added change is an added row', find(diffProjects(base, more), '第 2 個換色')?.kind === 'added');

  // 2. A field with the same label re-bound from one text body to the other.
  const d = structuredClone(base), e = structuredClone(base);
  d.params = [{ label: '文字', kind: 'text', target: t1.id }];
  e.params = [{ label: '文字', kind: 'text', target: t2.id }];
  const pr = diffProjects(normalizeProject(d), normalizeProject(e));
  ok('re-bound field shows the old and the new body', pr.length === 1 && pr[0].group === '可調欄位' && pr[0].label === '文字' && pr[0].before === '文字：文字 A' && pr[0].after === '文字：文字 B', JSON.stringify(pr));
  const k = structuredClone(d);
  k.params = [{ label: '文字', kind: 'font', target: t1.id }];
  ok('same label and body but another kind shows', diffProjects(normalizeProject(d), normalizeProject(k))[0]?.after === '字型：文字 A');
  ok('field added / removed', diffProjects(base, normalizeProject(d))[0]?.kind === 'added' && diffProjects(normalizeProject(d), base)[0]?.kind === 'removed');

  // 3. Editing groups, by members.
  const g = structuredClone(base);
  g.bodies[0].group = 'g'; g.bodies[1].group = 'g';
  const gr = diffProjects(base, g);
  ok('two bodies grouped: one 編輯群組 row naming them', gr.length === 1 && gr[0].group === '編輯群組' && gr[0].kind === 'added' && gr[0].after === '底板 A、文字 A', JSON.stringify(gr));
  const g2 = structuredClone(g);
  g2.bodies[0].group = 'zz'; g2.bodies[1].group = 'zz';
  ok('only the group code changed, same members: no row', diffProjects(g, g2).length === 0, JSON.stringify(diffProjects(g, g2)));
  const g3 = structuredClone(g);
  g3.bodies[2].group = 'g';
  const m3 = diffProjects(g, g3);
  ok('a member added: changed, before and after members', m3.length === 1 && m3[0].kind === 'changed' && m3[0].before === '底板 A、文字 A' && m3[0].after === '底板 A、文字 A、底板 B', JSON.stringify(m3));
  ok('group dissolved: removed', diffProjects(g, base)[0]?.kind === 'removed' && diffProjects(g, base)[0].before === '底板 A、文字 A');
  const o = structuredClone(g);
  o.objects = [{ id: 'o1', name: '名牌' }]; o.bodies[0].object = 'o1';
  ok('print objects stay their own rows, apart from editing groups', diffProjects(g, normalizeProject(o)).every((r) => r.group !== '編輯群組') && diffProjects(g, normalizeProject(o)).length >= 1);
}

// Figures.
const s1 = { size: [60, 30, 4], volume: 7200, grams: 6.1, parts: 2 };
const s2 = { size: [80, 30, 4], volume: 9600, grams: 8.3, parts: 3 };
const st = diffStats(s1, s2);
ok('figures: size with which axis changed', st[0].before === '60.0 × 30.0 × 4.0' && st[0].after === '80.0 × 30.0 × 4.0' && st[0].delta.startsWith('X +20.0'), st[0].delta);
ok('figures: volume, weight, parts', st[1].delta === '+2.4 cm³' && st[2].delta === '+2.2 g' && st[3].delta === '+1', st.map((r) => r.delta).join(' | '));
ok('figures: smaller shows a minus', diffStats(s2, s1)[2].delta === '−2.2 g');
ok('figures: same has no delta', diffStats(s1, s1).every((r) => r.delta === ''));
ok('figures: missing on either side gives nothing; unknown weight is left out', diffStats(undefined, s1).length === 0 && diffStats({ ...s1, grams: null }, s2).length === 3);

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
