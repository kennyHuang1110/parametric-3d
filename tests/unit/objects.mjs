// Print objects: grouping key per body, project cleaning, orphan removal, and
// the 3MF ending up with one build item per object (same-named objects apart).
import { unzipSync, strFromU8 } from 'fflate';
import { partObject, objectName, dropOrphanObjects, newObjectName, DEFAULT_OBJECT } from '../../lib/studio/objects.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
import { to3mf } from '../../lib/export/threemf.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };

const B = [];
const mk = (kind, extra = {}) => { const b = makeBody(kind, B, extra); B.push(b); return b; };
const a = mk('box', { name: 'A' });
const b = mk('text', { name: 'B', object: 'o1' });
const c = mk('box', { name: 'C', object: 'o2' });
const d = mk('text', { name: 'D', object: 'gone' });
const p = { version: 1, bodies: B, objects: [{ id: 'o1', name: '葉子' }, { id: 'o2', name: '葉子' }] };

ok('no object → default key and name', JSON.stringify(partObject(p, a.id)) === JSON.stringify({ object: DEFAULT_OBJECT, objectName: DEFAULT_OBJECT }));
ok('object → key carries the id, name is the display name', JSON.stringify(partObject(p, b.id)) === JSON.stringify({ object: 'obj:o1', objectName: '葉子' }));
ok('two objects with the same name have different keys', partObject(p, b.id).object !== partObject(p, c.id).object);
ok('unknown object id → default', partObject(p, d.id).object === DEFAULT_OBJECT);
ok('objectName', objectName(p, 'o2') === '葉子' && objectName(p, 'nope') === DEFAULT_OBJECT && objectName(p, undefined) === DEFAULT_OBJECT);

const n = normalizeProject(JSON.parse(JSON.stringify(p)));
ok('normalize keeps objects', n.objects.length === 2 && n.objects[1].name === '葉子');
ok('normalize drops a body reference to a missing object', n.bodies[3].object === undefined && !('object' in n.bodies[3]));
ok('normalize keeps valid references', n.bodies[1].object === 'o1' && n.bodies[2].object === 'o2');
const n2 = normalizeProject({ version: 1, bodies: [{ ...a, object: 'x' }], objects: [{ id: 5, name: 'bad' }, { id: 'x', name: 'x'.repeat(60) }, null] });
ok('normalize cleans object entries and clamps names', n2.objects.length === 1 && n2.objects[0].name.length === 40 && n2.bodies[0].object === 'x');
ok('normalize omits objects when none', !('objects' in normalizeProject({ version: 1, bodies: [a] })));

const orphan = dropOrphanObjects({ ...p, bodies: [a, b] });
ok('orphan objects dropped', orphan.objects.length === 1 && orphan.objects[0].id === 'o1');
ok('no orphans → same project object', dropOrphanObjects({ ...p, bodies: [b, c] }).objects.length === 2);
ok('all orphans → no objects key', !('objects' in dropOrphanObjects({ ...p, bodies: [a] })));
ok('new object name avoids existing', newObjectName([{ id: '1', name: '物件 1' }, { id: '2', name: '物件 3' }]) === '物件 4' || newObjectName([{ id: '1', name: '物件 1' }, { id: '2', name: '物件 3' }]) === '物件 3' ? newObjectName([{ id: '1', name: '物件 3' }, { id: '2', name: '物件 2' }]) === '物件 4' : false);

// 3MF: one build item per object; same-named objects stay apart; single-part objects reference the mesh directly.
const tri = () => ({ positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2]) });
const parts = [
  { name: 'A底', color: '#111111', object: 'obj:o1', objectName: '葉子', ...tri() },
  { name: 'A字', color: '#eeeeee', object: 'obj:o1', objectName: '葉子', ...tri() },
  { name: 'B底', color: '#222222', object: 'obj:o2', objectName: '葉子', ...tri() },
  { name: 'B字', color: '#dddddd', object: 'obj:o2', objectName: '葉子', ...tri() },
  { name: '單件', color: '#333333', object: DEFAULT_OBJECT, ...tri() },
];
const xml = strFromU8(unzipSync(new Uint8Array(await to3mf(parts).arrayBuffer()))['3D/3dmodel.model']);
const items = xml.match(/<item /g)?.length ?? 0;
const comps = [...xml.matchAll(/<object id="(\d+)" type="model" name="([^"]+)"><components>([\s\S]*?)<\/components>/g)].map((m) => ({ name: m[2], n: (m[3].match(/<component /g) || []).length }));
ok('3 build items', items === 3, String(items));
ok('two components objects, both named 葉子, two parts each', comps.length === 2 && comps.every((c) => c.name === '葉子' && c.n === 2), JSON.stringify(comps));
ok('mesh objects: 5', (xml.match(/<mesh>/g) || []).length === 5);
ok('materials: one per part', (xml.match(/<base /g) || []).length === 5);
process.exitCode = fails ? 1 : 0;
