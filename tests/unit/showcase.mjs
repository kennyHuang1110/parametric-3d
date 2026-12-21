// UI-08: showcase presets and validation.
import { BACKGROUNDS, LIGHTS, FINISHES, DEFAULT_SHOWCASE, EDIT_LOOK, normalizeShowcase, lookOf, pictureName } from '../../lib/showcase.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const uniq = (l) => new Set(l.map((i) => i.id)).size === l.length && new Set(l.map((i) => i.label)).size === l.length;

ok('preset ids and labels are unique', uniq(BACKGROUNDS) && uniq(LIGHTS) && uniq(FINISHES));
ok('backgrounds are #rrggbb or transparent; exactly one transparent', BACKGROUNDS.every((b) => b.color === null || /^#[0-9a-f]{6}$/.test(b.color)) && BACKGROUNDS.filter((b) => b.color === null).length === 1);
ok('finishes stay in range', FINISHES.every((f) => f.roughness >= 0 && f.roughness <= 1 && f.metalness >= 0 && f.metalness <= 1));
ok('every key light shines from above', LIGHTS.every((l) => l.key.dir[2] > 0 && l.key.intensity > 0));
ok('editing look is the first preset of each list, grid on', EDIT_LOOK.background === '#1b1d22' && EDIT_LOOK.light.id === 'soft' && EDIT_LOOK.roughness === 0.55 && EDIT_LOOK.metalness === 0.05 && EDIT_LOOK.grid);
ok('no settings means the editing look', lookOf(null) === EDIT_LOOK && lookOf(undefined) === EDIT_LOOK);
ok('default showcase differs from editing: light backdrop, no grid', lookOf(DEFAULT_SHOWCASE).background !== EDIT_LOOK.background && !lookOf(DEFAULT_SHOWCASE).grid);
ok('default finish and light match editing (only the backdrop and grid change at first)', lookOf(DEFAULT_SHOWCASE).roughness === EDIT_LOOK.roughness && lookOf(DEFAULT_SHOWCASE).light === EDIT_LOOK.light);
ok('normalize: junk falls back to defaults', JSON.stringify(normalizeShowcase({ background: 'nope', light: 5, finish: null, grid: 'yes' })) === JSON.stringify(DEFAULT_SHOWCASE) && JSON.stringify(normalizeShowcase(null)) === JSON.stringify(DEFAULT_SHOWCASE));
ok('normalize keeps valid choices', JSON.stringify(normalizeShowcase({ background: 'none', light: 'side', finish: 'silk', grid: true })) === JSON.stringify({ background: 'none', light: 'side', finish: 'silk', grid: true }));
const l = lookOf({ background: 'none', light: 'side', finish: 'silk', grid: true });
ok('look: transparent, side light, silk, grid', l.background === null && l.light.id === 'side' && l.roughness === 0.28 && l.metalness === 0.35 && l.grid);
ok('picture name: design name, safe characters', pictureName('名牌 / 鑰匙圈') === '名牌 鑰匙圈-成品圖.png' && pictureName('a:b*c?"<>|') === 'a b c-成品圖.png', pictureName('a:b*c?"<>|'));
ok('picture name: empty falls back', pictureName('  ') === '成品-成品圖.png');

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
