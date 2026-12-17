// Align / distribute / stack maths on synthetic boxes.
import { worldBox, alignMoves, distributeMoves, stackMoves } from '../../lib/studio/align.ts';
import { makeBody } from '../../lib/studio/types.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
// A box shape in its own frame: bottom at z = 0, centred in x/y (like the studio's shapes).
const corners = (w, d, h) => new Float32Array([-w / 2, -d / 2, 0, w / 2, -d / 2, 0, w / 2, d / 2, 0, -w / 2, d / 2, 0, -w / 2, -d / 2, h, w / 2, -d / 2, h, w / 2, d / 2, h, -w / 2, d / 2, h]);
const B = [];
const mk = (name, pos, size = [20, 10, 5], extra = {}) => { const b = makeBody('box', B, { name, pos, ...extra }); B.push(b); return [b, corners(...size)]; };
const [a, am] = mk('A', [0, 0, 0]);
const [b, bm] = mk('B', [50, 7, 3]);
const [c, cm] = mk('C', [90, -4, 0], [10, 10, 10]);
const boxes = new Map([[a.id, worldBox(a, am)], [b.id, worldBox(b, bm)], [c.id, worldBox(c, cm)]]);
const r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);

ok('world box of a placed box', JSON.stringify(r3(boxes.get(b.id).min)) === '[40,2,3]' && JSON.stringify(r3(boxes.get(b.id).max)) === '[60,12,8]');
const rot = makeBody('box', [], { pos: [0, 0, 0], rot: [0, 0, 90] });
const rb = worldBox(rot, corners(20, 10, 5));
ok('rotated 90° about Z: x and y extents swap', Math.abs(rb.max[0] - rb.min[0] - 10) < 1e-6 && Math.abs(rb.max[1] - rb.min[1] - 20) < 1e-6);
const sc = worldBox(makeBody('box', [], { pos: [0, 0, 0], scale: [2, 1, 1] }), corners(20, 10, 5));
ok('scaled x2: 40 wide', Math.abs(sc.max[0] - sc.min[0] - 40) < 1e-6);
const mir = worldBox(makeBody('box', [], { pos: [15, 0, 0], mirror: 'x' }), corners(20, 10, 5));
ok('mirror across X adds the reflected copy', Math.abs(mir.min[0] + 25) < 1e-6 && Math.abs(mir.max[0] - 25) < 1e-6);
ok('no mesh → null', worldBox(a, undefined) === null);

// Align to the anchor's left edge / centre / right edge, bottom and top.
let m = alignMoves(a, [b, c], boxes, 0, 'min');
ok('align X min: B and C move so their left edges are at −10', m.get(b.id)[0] === -10 + 10 && m.get(c.id)[0] === -10 + 5, `${m.get(b.id)} ${m.get(c.id)}`);
m = alignMoves(a, [b, c], boxes, 0, 'center');
ok('align X centre: both centred on 0', m.get(b.id)[0] === 0 && m.get(c.id)[0] === 0);
m = alignMoves(a, [b], boxes, 2, 'min');
ok('align Z bottom: B drops to the bed', m.get(b.id)[2] === 0);
m = alignMoves(a, [b, c], boxes, 2, 'max');
ok('align Z top: tops at 5 (C is 10 tall → z −5)', m.get(b.id)[2] === 0 && m.get(c.id)[2] === -5, `${m.get(b.id)} ${m.get(c.id)}`);
ok('already aligned → no move entry', !alignMoves(a, [b], boxes, 1, 'center').has(a.id) && alignMoves(a, [{ ...b, pos: [50, 0, 0] }], new Map([[a.id, boxes.get(a.id)], [b.id, worldBox({ ...b, pos: [50, 0, 0] }, bm)]]), 1, 'center').size === 0);
ok('other axes untouched', m.get(c.id)[0] === 90 && m.get(c.id)[1] === -4);

// Distribute: outer two stay, middle goes to the midpoint of centres.
const d = distributeMoves([a, b, c], boxes, 0);
ok('distribute X: only B moves, to the middle', d.size === 1 && d.get(b.id)[0] === 45, `${[...d.values()]}`);
ok('distribute needs 3', distributeMoves([a, b], boxes, 0).size === 0);

// Stack along X with a 2 mm gap: A stays, B starts at A.max + 2, C after B.
const s = stackMoves([a, b, c], boxes, 0, 2);
ok('stack X: B at 10+2+10 = 22, C at 32+2+5 = 39', s.get(b.id)[0] === 22 && s.get(c.id)[0] === 39, `${s.get(b.id)} ${s.get(c.id)}`);
const sz = stackMoves([a, b], boxes, 2, 0);
ok('stack Z no gap: B sits on A (z = 5)', sz.get(b.id)[2] === 5);
process.exitCode = fails ? 1 : 0;
