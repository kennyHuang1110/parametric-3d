// Library catalogue and search: every template is catalogued, and people find what they type.
import { CATALOG, CATEGORIES, catalogOf, categoryLabel, fold, searchCards } from '../../lib/catalog.ts';
import { templates } from '../../templates/index.ts';
import { ago } from '../../lib/library-prefs.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };

const ids = templates.map((t) => t.id);
const cats = CATEGORIES.map((c) => c.id);
ok('every template has a catalogue entry', ids.every((id) => CATALOG[id]), ids.filter((id) => !CATALOG[id]).join(','));
ok('no catalogue entry for a missing template', Object.keys(CATALOG).every((id) => ids.includes(id)));
ok('every entry has a known category and a use line', ids.every((id) => cats.includes(catalogOf(id).category) && catalogOf(id).use.length > 3));
ok('every category has at least one template', cats.every((c) => ids.some((id) => catalogOf(id).category === c)));

const items = templates.map((t) => {
  const c = catalogOf(t.id);
  return { id: t.id, name: t.name, description: t.description, use: c.use, category: categoryLabel(c.category), keywords: c.keywords, fields: Object.values(t.params).map((p) => p.label) };
});
const find = (q) => searchCards(items, q).map((i) => items[i].id);

const coaster = find('杯墊');
ok('「杯墊」 finds the coaster first', coaster[0] === 'plate-coaster', coaster.join(','));
const key = find('鑰匙圈');
ok('「鑰匙圈」 finds the name tag first and the image outline too', key[0] === 'name-tag' && key.includes('image-outline'), key.join(','));
ok('「收納」 finds the storage templates', ['storage-box', 'gridfinity-bin'].every((id) => find('收納').includes(id)));
ok('category names are searchable (禮物玩具)', find('禮物玩具').includes('maze-box'));
ok('several words must all match (gridfinity 抽屜)', find('gridfinity 抽屜').every((id) => id.startsWith('gridfinity')) && find('gridfinity 抽屜').length === 2);
ok('full-width and capitals fold (ＧＲＩＤ)', find('ＧＲＩＤ').includes('gridfinity-bin'));
ok('"名牌 / 鑰匙圈" matches without the slash', find('名牌鑰匙圈')[0] === 'name-tag');
ok('no match gives nothing', find('不存在的東西xyz').length === 0);
ok('empty query keeps every card in order', find('  ').join() === ids.join());
ok('fold drops spaces and separators', fold('Ａ b／C、d') === 'abcd');

const now = Date.parse('2026-12-21T12:00:00Z');
ok('ago: just now / minutes / hours / days', ago('2026-12-21T11:59:50Z', now) === '剛剛' && ago('2026-12-21T11:55:00Z', now) === '5 分鐘前' && ago('2026-12-21T09:00:00Z', now) === '3 小時前' && ago('2026-12-19T12:00:00Z', now) === '2 天前');
ok('ago: bad input is blank', ago('nope', now) === '');

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
