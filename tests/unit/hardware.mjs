// Phase 6: hardware pockets from the size tables, grid patterns, the near-edge wall warning, and plane splits with pins / magnets that follow the part.
import Module from '../../node_modules/manifold-3d/manifold.js';
import { SIZES, fastenerSolid, fastenerRadii, fastenerSummary, DEFAULT_FASTENER } from '../../lib/hardware.ts';
import { splitPart, DEFAULT_SPLIT } from '../../lib/studio/split.ts';
import { buildScene } from '../../lib/studio/build.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
const M = await Module(); M.setup();
const text = (str, { size }) => M.CrossSection.square([[...str].length * size * 0.9, size * 0.75], true);
const deps = { M, text, meshes: {}, template: () => M.Manifold.cube([10, 10, 10]) };
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const bb = (m) => m.boundingBox();
const near = (a, b, t = 1e-6) => Math.abs(a - b) < t;

// Tables and radii.
ok('M3 medium clearance hole 3.4', SIZES.M3.hole[1] === 3.4 && fastenerRadii({ ...DEFAULT_FASTENER, clearance: 0 }).shaft === 1.7);
ok('compensation adds to every radius', fastenerRadii({ ...DEFAULT_FASTENER, clearance: 0.1 }).shaft === 1.8);
ok('counterbore mouth = cap head radius', near(fastenerRadii({ ...DEFAULT_FASTENER, type: 'counterbore', clearance: 0 }).mouth, 2.75));
ok('nut mouth is across corners', near(fastenerRadii({ ...DEFAULT_FASTENER, type: 'nut', clearance: 0 }).mouth, 2.75 / Math.cos(Math.PI / 6)));
ok('summary mentions size and diameter', /M3 通孔 Ø3.6/.test(fastenerSummary(DEFAULT_FASTENER)), fastenerSummary(DEFAULT_FASTENER));

// Solids: mouth at z = 0, going down; 1 mm above the surface.
const th = fastenerSolid(M, { ...DEFAULT_FASTENER, length: 10, clearance: 0 });
ok('through: Ø3.4, from −10 to +1', near(bb(th).max[0] - bb(th).min[0], 3.4, 0.02) && near(bb(th).min[2], -10) && near(bb(th).max[2], 1));
const cb = fastenerSolid(M, { ...DEFAULT_FASTENER, type: 'counterbore', length: 10, clearance: 0 });
ok('counterbore: head Ø5.5 at the top, 3 deep', near(bb(cb).max[0] - bb(cb).min[0], 5.5, 0.02) && near(cb.slice(-2.9).area(), Math.PI * 2.75 * 2.75, 0.5) && near(cb.slice(-3.1).area(), Math.PI * 1.7 * 1.7, 0.2));
const cs = fastenerSolid(M, { ...DEFAULT_FASTENER, type: 'countersink', length: 10, clearance: 0 });
ok('countersink: Ø6 at the surface narrowing to the shaft', near(cs.slice(-0.01).area(), Math.PI * 9, 0.5) && near(cs.slice(-1.3).area(), Math.PI * 1.7 * 1.7, 0.3), `${cs.slice(-0.01).area().toFixed(1)} ${cs.slice(-1.3).area().toFixed(1)}`);
const nut = fastenerSolid(M, { ...DEFAULT_FASTENER, type: 'nut', length: 10, clearance: 0 });
ok('nut pocket: hexagon (across flats 5.5) 2.7 deep, then the shaft', near(nut.slice(-1).area(), (3 * Math.sqrt(3) / 2) * Math.pow(2.75 / Math.cos(Math.PI / 6), 2), 0.2) && near(nut.slice(-2.8).area(), Math.PI * 1.7 * 1.7, 0.2));
const ins = fastenerSolid(M, { ...DEFAULT_FASTENER, type: 'insert', length: 10, clearance: 0 });
ok('insert: Ø4 for 4 mm then a Ø3 pilot', near(ins.slice(-2).area(), Math.PI * 4, 0.3) && near(ins.slice(-6).area(), Math.PI * 2.25, 0.2));
const mag = fastenerSolid(M, { ...DEFAULT_FASTENER, type: 'magnet', magnetD: 8, magnetH: 3, clearance: 0 });
ok('magnet pocket Ø8 × 3', near(bb(mag).max[0] - bb(mag).min[0], 8, 0.02) && near(bb(mag).min[2], -3));

// In a scene: a plate with a 2×2 grid of countersunk holes placed on its top; the wall check warns near the edge.
const B = [];
const mk = (kind, shape, extra = {}) => { const b = makeBody(kind, B, { shape: { ...makeBody(kind, B).shape, ...shape }, ...extra }); B.push(b); return b; };
const plate = mk('box', { w: 60, d: 40, h: 6 }, { name: '板' });
const holes = mk('fastener', { type: 'countersink', size: 'M3', length: 10, clearance: 0.1, wall: 1.5 }, { name: '孔', pos: [-20, -10, 6], pattern: { kind: 'grid', nx: 2, ny: 2, dx: 40, dy: 20 } });
let r = buildScene({ version: 1, bodies: [plate, holes] }, deps);
const platePart = () => r.parts.find((p) => p.bodyId === plate.id).solid;
ok('four holes through the plate', near(platePart().volume(), 60 * 40 * 6 - 4 * (Math.PI * 1.8 * 1.8 * 6 + (Math.PI / 3) * (3.1 - 1.8) * (3.1 * 3.1 + 3.1 * 1.8 + 1.8 * 1.8) - Math.PI * 1.8 * 1.8 * (3.1 - 1.8)), 40), platePart().volume().toFixed(0));
ok('holes far from the edge: no wall warning', !r.steps.some((n) => /孔邊/.test(n.msg)), JSON.stringify(r.steps));
const nearEdge = { ...holes, pos: [-28.5, -10, 6] }; // mouth radius 3.1 at x = −28.5 → 1.6 mm... minus hole 1.5: ok; move closer
r = buildScene({ version: 1, bodies: [plate, { ...nearEdge, pos: [-29, -10, 6] }] }, deps);
ok('hole within 1.5 mm of the edge → warning', r.steps.some((n) => /孔邊離零件外緣不到 1.5/.test(n.msg)), JSON.stringify(r.steps));
ok('grid pattern cleans on load', normalizeProject({ version: 1, bodies: [holes] }).bodies[0].pattern.kind === 'grid' && normalizeProject({ version: 1, bodies: [{ ...holes, pattern: { kind: 'grid', nx: 99, ny: 'x', dx: 5 } }] }).bodies[0].pattern.ny === 2);

// Split: a 60×40×20 box cut at z = 12 with two pins; the upper half is its own print object.
const box = mk('box', { w: 60, d: 40, h: 20 }, { name: '盒' });
const cut = mk('split', { axis: 'z', join: 'pins', count: 2, pinD: 3, pinH: 4, clearance: 0.15, inset: 4 }, { name: '分割', pos: [0, 0, 12] });
r = buildScene({ version: 1, bodies: [box, cut] }, deps);
const lower = r.parts.find((p) => p.name === '盒'), upper = r.parts.find((p) => p.name === '盒・分割');
ok('two parts: lower keeps the name, upper is named after the split', lower && upper, r.parts.map((p) => p.name).join());
ok('upper half is its own print object', upper.object?.key === `obj:split:${cut.id}` && upper.object.name === '分割');
ok('lower: 12 mm plus 4 mm pins; upper: from 12 to 20', near(bb(lower.solid).max[2], 16) && near(bb(upper.solid).min[2], 12) && near(bb(upper.solid).max[2], 20));
const pinVol = 2 * Math.PI * 1.5 * 1.5 * 4;
ok('pins add their volume to the lower half', near(lower.solid.volume(), 60 * 40 * 12 + pinVol, 5), lower.solid.volume().toFixed(1));
ok('upper half has two holes with clearance', near(upper.solid.volume(), 60 * 40 * 8 - 2 * Math.PI * 1.65 * 1.65 * 4.15, 5), upper.solid.volume().toFixed(1));
ok('pins along the long side, inset 4 from the edge', (() => { const s = lower.solid.slice(14).decompose(); return s.length === 2 && s.every((c) => { const b = c.bounds(); return near(Math.abs((b.min[0] + b.max[0]) / 2), 26, 0.1); }); })(), lower.solid.slice(14).decompose().map((c) => ((c.bounds().min[0] + c.bounds().max[0]) / 2).toFixed(1)).join());
ok('no complaints', r.steps.length === 0, JSON.stringify(r.steps));
// Wider box: the pins move with the face.
r = buildScene({ version: 1, bodies: [{ ...box, shape: { ...box.shape, w: 100 } }, cut] }, deps);
const lower2 = r.parts.find((p) => p.name === '盒');
ok('wider box: pins follow (centres at ±46)', lower2.solid.slice(14).decompose().every((c) => { const b = c.bounds(); return near(Math.abs((b.min[0] + b.max[0]) / 2), 46, 0.1); }), lower2.solid.slice(14).decompose().map((c) => ((c.bounds().min[0] + c.bounds().max[0]) / 2).toFixed(1)).join());
// Magnets: pockets in both halves, no pins.
r = buildScene({ version: 1, bodies: [box, { ...cut, shape: { ...cut.shape, join: 'magnets', magnetD: 6, magnetH: 2 } }] }, deps);
const lo = r.parts.find((p) => p.name === '盒'), up = r.parts.find((p) => p.name === '盒・分割');
ok('magnet pockets: both halves lose a pocket each', lo.solid.volume() < 60 * 40 * 12 - 100 && up.solid.volume() < 60 * 40 * 8 - 100 && near(bb(lo.solid).max[2], 12));
// Misses: plane outside the part, vertical split, no join.
r = buildScene({ version: 1, bodies: [box, { ...cut, pos: [0, 0, 30] }] }, deps);
ok('plane above the part → warning, nothing split', r.steps.some((n) => /沒有穿過/.test(n.msg)) && r.parts.length === 1);
r = buildScene({ version: 1, bodies: [box, { ...cut, shape: { ...cut.shape, axis: 'x', join: 'none' }, pos: [10, 0, 0] }] }, deps);
const L = r.parts.find((p) => p.name === '盒'), U = r.parts.find((p) => p.name === '盒・分割');
ok('vertical split at x = 10, no join: 40 and 20 wide', near(bb(L.solid).max[0], 10) && near(bb(U.solid).min[0], 10) && near(L.solid.volume() + U.solid.volume(), 48000, 1e-3));
// Direct API on a ring face: pins that would fall in the hole are skipped with a note.
const ring = M.Manifold.cylinder(20, 20, 20, 64).subtract(M.Manifold.cylinder(20, 14, 14, 64));
const sr = splitPart(M, ring, { ...DEFAULT_SPLIT, count: 3, inset: 1 }, [0, 0, 10]);
ok('ring: pins only on solid material, the rest noted', sr.spots.length < 3 && sr.notes.some((n) => /落在切面外/.test(n)), `${sr.spots.length} ${sr.notes.join()}`);
process.exitCode = fails ? 1 : 0;
