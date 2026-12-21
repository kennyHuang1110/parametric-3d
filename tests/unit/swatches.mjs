// Named colours and the project colour operations: replace, swap, and what must not move.
import { SWATCHES, COLOR_PAIRS, colorLabel, nearestSwatch, usedColors, replaceColor, swapColors, mapColors, colorKeys, schemeOf, sameScheme } from '../../lib/swatches.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
import { templates } from '../../templates/index.ts';
import { defaultValues } from '../../lib/template.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };

ok('swatch names and colours are unique', new Set(SWATCHES.map((s) => s.name)).size === SWATCHES.length && new Set(SWATCHES.map((s) => s.color)).size === SWATCHES.length);
ok('pair names are unique, codes valid', new Set(COLOR_PAIRS.map((p) => p.name)).size === COLOR_PAIRS.length && COLOR_PAIRS.every((p) => p.colors.every((c) => /^#[0-9a-f]{6}$/.test(c))));
ok('exact colour gets its name (any case)', colorLabel('#E67E22') === '橘' && nearestSwatch('#e67e22').exact);
ok('near colour says 接近', colorLabel('#e87f20') === '接近橘' && colorLabel('#fefefe') === '接近白' && colorLabel('#101010') === '接近黑', [colorLabel('#e87f20'), colorLabel('#fefefe'), colorLabel('#101010')].join());
ok('not a colour: blank', colorLabel('red') === '');

// A project: two plates in one colour, text in another, a cut, a hidden body; grouped and in objects.
const bodies = [];
const add = (kind, patch) => { const b = makeBody(kind, bodies, patch); bodies.push(b); return b; };
const a = add('box', { color: '#1f3a2a', group: 'g1', object: 'o1' });
const b = add('box', { color: '#1F3A2A', group: 'g1', object: 'o1' });
const t = add('text', { color: '#e6cba0', object: 'o1' });
const cut = add('cylinder', { op: 'cut', color: '#ff0000' });
const hid = add('sphere', { color: '#00ff00', hidden: true });
const project = normalizeProject({ bodies, objects: [{ id: 'o1', name: '名牌' }], colors: { mode: 'parts', base: '#2f3b52', changes: [{ z: 2.4, color: '#f2c14e' }], layerH: 0.2, firstH: 0.2 } });
ok('project is valid', !!project && project.bodies.length === 5);

const used = usedColors(project);
ok('used: plate colour twice (case folded), text once; cut and hidden left out', used.length === 2 && used[0].color === '#1f3a2a' && used[0].count === 2 && used[1].color === '#e6cba0', JSON.stringify(used));

const rep = replaceColor(project, '#1f3a2a', '#C0392B');
ok('replace: both plates change, text stays', rep.bodies[0].color === '#c0392b' && rep.bodies[1].color === '#c0392b' && rep.bodies[2].color === '#e6cba0');
const strip = (p) => JSON.stringify({ ...p, bodies: p.bodies.map(({ color, ...rest }) => rest) });
ok('replace: nothing but colours moved (groups, objects, order, height plan)', strip(rep) === strip(project));
ok('replace: the height plan is untouched in parts mode', JSON.stringify(rep.colors) === JSON.stringify(project.colors));
ok('replace: untouched bodies keep their identity', rep.bodies[2] === project.bodies[2] && rep.bodies[3] === project.bodies[3]);
ok('replace with the same colour or junk is a no-op', replaceColor(project, '#1f3a2a', '#1F3A2A') === project && replaceColor(project, '#1f3a2a', 'blue') === project);

const sw = swapColors(project, used[0].color, used[1].color);
ok('swap: plates take the text colour and back', sw.bodies[0].color === '#e6cba0' && sw.bodies[1].color === '#e6cba0' && sw.bodies[2].color === '#1f3a2a');
ok('swap twice is the original colours', JSON.stringify(swapColors(sw, used[0].color, used[1].color).bodies.map((x) => x.color.toLowerCase())) === JSON.stringify(project.bodies.map((x) => x.color.toLowerCase())));

// Colour by height: the plan's colours are the ones in use; bodies and heights stay.
const byH = { ...project, colors: { ...project.colors, mode: 'height' } };
const usedH = usedColors(byH);
ok('height mode: base and change colours are listed', usedH.map((u) => u.color).join() === '#2f3b52,#f2c14e' && usedH[0].where[0] === '底色', JSON.stringify(usedH));
const repH = replaceColor(byH, '#f2c14e', '#f5f5f5');
ok('height mode: change colour replaced, height kept, bodies untouched', repH.colors.changes[0].color === '#f5f5f5' && repH.colors.changes[0].z === 2.4 && repH.bodies === byH.bodies);
const swH = swapColors(byH, '#2f3b52', '#f2c14e');
ok('height mode: swap base and change', swH.colors.base === '#f2c14e' && swH.colors.changes[0].color === '#2f3b52');

// Picture bodies: the second colour and the colour layers.
const img = add('image', { color: '#ffffff' });
const p2 = normalizeProject({ bodies: [{ ...img, shape: { ...img.shape, reliefColor: '#e67e22' } }] });
ok('picture: 另一色 is used and replaceable', usedColors(p2).some((u) => u.color === '#e67e22') && replaceColor(p2, '#e67e22', '#27ae60').bodies[0].shape.reliefColor === '#27ae60');
ok('mapColors with identity returns equal bodies', mapColors(project, (c) => c).bodies.every((x, i) => x === project.bodies[i]));

// Templates: colour params and schemes.
const tag = templates.find((x) => x.id === 'name-tag');
const v = defaultValues(tag.params);
ok('name tag: plate and text colours are colour keys', ['plateColor', 'textColor'].every((k) => colorKeys(tag.params, v).includes(k)));
ok('engrave hides the text colour key', !colorKeys(tag.params, { ...v, style: 'engrave' }).includes('textColor'));
const cal = templates.find((x) => x.id === 'desk-calendar');
ok('office templates: scheme carries the palette choice', 'palette' in schemeOf(cal.params, defaultValues(cal.params)));
ok('sameScheme ignores case, sees a difference', sameScheme({ a: '#ABCDEF' }, { a: '#abcdef' }) && !sameScheme({ a: '#abcdef' }, { a: '#abcdee' }));

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
