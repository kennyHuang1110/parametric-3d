// "My designs" list in localStorage: save, overwrite by name, list newest first, remove, bad entries skipped.
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = globalThis;
const { listDesigns, saveDesign, removeDesign, getDesign } = await import('../../lib/studio/designs.ts');
const { makeBody } = await import('../../lib/studio/types.ts');
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const proj = (n) => ({ version: 1, bodies: Array.from({ length: n }, (_, i) => makeBody('box', [], { name: `b${i}` })) });

ok('empty at first', listDesigns().length === 0);
const r1 = saveDesign('葉子鑰匙圈', proj(2));
ok('save ok with id', r1.ok && typeof r1.id === 'string');
const r2 = saveDesign('杯墊', proj(1));
ok('newest first', listDesigns().map((d) => d.name).join() === '杯墊,葉子鑰匙圈');
const r3 = saveDesign('葉子鑰匙圈', proj(3));
ok('same name overwrites, keeps id', r3.ok && r3.id === r1.id && listDesigns().length === 2 && getDesign(r1.id).project.bodies.length === 3);
const r4 = saveDesign('改名', proj(1), r2.id);
ok('save with id renames', r4.ok && getDesign(r2.id).name === '改名');
ok('blank name refused', saveDesign('   ', proj(1)).ok === false);
removeDesign(r1.id);
ok('remove', listDesigns().length === 1 && !getDesign(r1.id));
store.set('p3d:designs', JSON.stringify([{ id: 'x', name: 'bad', project: { nope: true } }, { id: 'y', name: 'good', savedAt: 't', project: proj(1) }, 'junk']));
ok('bad entries skipped on read', listDesigns().map((d) => d.id).join() === 'y');
store.set('p3d:designs', '{not json');
ok('corrupt storage → empty list', listDesigns().length === 0);
process.exitCode = fails ? 1 : 0;
