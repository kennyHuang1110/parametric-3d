import Module from '../../node_modules/manifold-3d/manifold.js';
import { buildScene } from '../../lib/studio/build.ts';
import { makeBody, normalizeProject } from '../../lib/studio/types.ts';
import { imageLayout, imageSolids, regionAt } from '../../lib/studio/image-body.ts';
const M = await Module(); M.setup();
const deps = { M, text: () => M.CrossSection.square([1, 1]), meshes: {}, template: () => M.Manifold.cube([1, 1, 1]), images: {} };
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const base = makeBody('image', []).shape;
let t0 = performance.now();
const L = imageLayout(M, undefined, base);
ok('leaf: 1 ink + 1 vein region', L.regions.filter((r) => r.kind === 'ink').length === 1 && L.regions.filter((r) => r.kind === 'hole').length === 1, `${L.regions.map((r) => r.kind + ':' + r.area.toFixed(0)).join(' ')} ${(performance.now() - t0).toFixed(0)}ms`);
ok('size', Math.abs(L.w - 50) < 1e-9 && Math.abs(L.h - 50 * 200 / 240) < 1e-9);
// A point on the midrib (u=0.5, v around 0.47) is the vein region; beside it, the leaf.
const vein = regionAt(L, [0.5, 0.47]), leaf = regionAt(L, [0.5 + 0.15, 0.6]);
ok('pick vein / leaf', L.regions[vein]?.kind === 'hole' && L.regions[leaf]?.kind === 'ink', `${vein} ${leaf}`);
let r = imageSolids(M, undefined, base);
ok('default: plate + leaf relief', r.main && r.reliefs[0]?.solid && r.reliefs[0]?.solid.boundingBox().min[2] >= 2.4 - 1e-6, r.reliefs[0]?.solid?.volume().toFixed(1));
const veinsUp = { ...base, regions: [{ at: [0.5, 0.47], role: 'part' }, { at: [0.65, 0.6], role: 'flat' }] };
r = imageSolids(M, undefined, veinsUp);
const vVol = r.reliefs[0]?.solid.volume();
ok('veins only raised', Math.abs(vVol - L.regions[vein].area * 1.2) < 1e-3 * vVol, `${vVol.toFixed(2)} vs ${(L.regions[vein].area * 1.2).toFixed(2)}`);
ok('main is closed', r.main.status() === 'NoError' && r.main.genus() >= 0, `genus ${r.main.genus()}`);
// Scale: doubling the width quadruples the relief footprint, heights stay.
const r2 = imageSolids(M, undefined, { ...veinsUp, width: 100 });
ok('width x2 → relief area x4', Math.abs(r2.reliefs[0]?.solid.volume() / vVol - 4) < 0.08, (r2.reliefs[0]?.solid.volume() / vVol).toFixed(3));
ok('relief stays on the plate', Math.abs(r2.reliefs[0]?.solid.boundingBox().min[2] - 2.4) < 1e-6 && Math.abs(r2.reliefs[0]?.solid.boundingBox().max[2] - 3.6) < 1e-6);
ok('pick survives scale', regionAt(imageLayout(M, undefined, { ...veinsUp, width: 100 }), [0.5, 0.47]) >= 0);
// Engrave and cut.
const eng = imageSolids(M, undefined, { ...base, inkRole: 'flat', regions: [{ at: [0.5, 0.47], role: 'engrave' }] });
const flat = imageSolids(M, undefined, { ...base, inkRole: 'flat' });
ok('engrave removes 0.6 mm over the veins', Math.abs(flat.main.volume() - eng.main.volume() - L.regions[vein].area * 0.6) < 0.02 * L.regions[vein].area, (flat.main.volume() - eng.main.volume()).toFixed(1));
ok('flat: no relief', !flat.reliefs.length);
const cut = imageSolids(M, undefined, { ...base, inkRole: 'flat', regions: [{ at: [0.5, 0.47], role: 'cut' }] });
ok('cut through', Math.abs(flat.main.volume() - cut.main.volume() - L.regions[vein].area * 2.4) < 0.02 * L.regions[vein].area * 2.4);
const none = imageSolids(M, undefined, { ...base, base: 'none' });
ok('no base: relief only', !none.main && none.reliefs[0]?.solid && none.reliefs[0]?.solid.boundingBox().min[2] === 0);
let err = ''; try { imageSolids(M, undefined, { ...base, base: 'none', inkRole: 'flat' }); } catch (e) { err = e.message; }
ok('no base, nothing raised → error', /沒有任何凸起/.test(err));
// In a scene: two coloured parts from one body, moved together.
const b = makeBody('image', [], { pos: [10, 0, 0], shape: veinsUp });
const out = buildScene({ version: 1, bodies: [b] }, deps);
ok('scene: 2 parts, second colour', out.parts.length === 2 && out.parts[1].color === '#f2c14e' && out.parts[1].name.endsWith('另一色'), out.parts.map((p) => p.name).join(','));
ok('parts disjoint', out.parts[0].solid.intersect(out.parts[1].solid).volume() < 1e-6);
const cx = (s) => { const bb = s.boundingBox(); return (bb.min[0] + bb.max[0]) / 2; };
ok('placed', Math.abs(cx(out.parts[0].solid) - 10) < 2);
// Saved and loaded.
const p = normalizeProject(JSON.parse(JSON.stringify({ version: 1, bodies: [{ ...b, shape: { ...b.shape, regions: [...veinsUp.regions, { at: [2, 0], role: 'part' }, { at: [0.1, 0.1], role: 'x' }] } }] })));
ok('load keeps good picks only', p.bodies[0].shape.regions.length === 2 && p.bodies[0].shape.kind === 'image');
process.exit(fails ? 1 : 0);
