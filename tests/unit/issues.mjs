import Module from '../../node_modules/manifold-3d/manifold.js';
import { analyzeParts } from '../../lib/analysis.ts';
import { featureIssues, markIssues, sliceLevels } from '../../lib/issues.ts';
const M = await Module(); M.setup();
const { Manifold, CrossSection } = M;
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const mesh = (m) => { const g = m.getMesh(); const n = g.vertProperties.length / g.numProp; const positions = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = g.vertProperties[i * g.numProp + k]; return { positions, indices: new Uint32Array(g.triVerts) }; };
// Key ring plate 40×20×2.4 with a 4 mm hole whose edge is 0.8 mm from the outside.
const plate = CrossSection.square([40, 20], true).subtract(CrossSection.circle(2, 48).translate([20 - 0.8 - 2, 0])).extrude(2.4);
// Raised "strokes" on top: one 0.5 mm wide (too thin), one 2 mm wide.
const strokes = CrossSection.square([0.5, 10], true).translate([-10, 0]).add(CrossSection.square([2, 10], true).translate([0, 0])).extrude(1).translate([0, 0, 2.4]);
const parts = [mesh(plate), mesh(strokes)];
ok('levels', JSON.stringify(sliceLevels(parts[0].positions)) === '[1.2]', JSON.stringify(sliceLevels(parts[0].positions)));
const f = featureIssues(M, parts, { minWall: 0.8, minRing: 1.5 });
console.log(JSON.stringify(f.map((i) => ({ k: i.kind, p: i.part, s: i.size?.toFixed(2), c: i.center.map((v) => v.toFixed(1)).join(',') }))));
const ring = f.find((i) => i.kind === 'ring');
ok('ring found at the hole', ring && ring.part === 0 && Math.abs(ring.size - 0.8) < 0.05 && Math.abs(ring.center[0] - 17.2) < 0.3, ring && ring.size);
const narrow = f.filter((i) => i.kind === 'narrow' && i.part === 1);
ok('thin stroke found, wide one not', narrow.length === 1 && Math.abs(narrow[0].center[0] + 10) < 0.3 && Math.abs(narrow[0].size - 0.5) < 0.1, JSON.stringify(narrow.map((n) => [n.center, n.size])));
ok('the 0.8 mm bridge beside the hole is also narrow? (ok either way)', true, f.filter((i) => i.kind === 'narrow' && i.part === 0).length);
const f2 = featureIssues(M, parts, { minWall: 0.8, minRing: 0.5 });
ok('ring ok when limit lower', !f2.some((i) => i.kind === 'ring'));
// Square plate: no issues.
const clean = featureIssues(M, [mesh(Manifold.cube([30, 20, 3]))], { minWall: 0.8, minRing: 1.5 });
ok('clean plate', clean.length === 0, JSON.stringify(clean));
// Letter-like non-round counter is not a hanging hole.
const o = CrossSection.square([6, 3], true).subtract(CrossSection.square([4.6, 1.6], true)).extrude(2);
ok('rectangular counter ignored', !featureIssues(M, [mesh(o)], { minWall: 0.5, minRing: 1.5 }).some((i) => i.kind === 'ring'));
// Patches: thin wall patches grouped with depth.
const cup = Manifold.cylinder(20, 10, 10, 64).subtract(Manifold.cylinder(20, 9.6, 9.6, 64).translate([0, 0, 2]));
const cm = [mesh(cup)];
const an = analyzeParts(cm, { overhangDeg: 45, minWall: 0.8 });
const mi = markIssues(cm, an);
const thin = mi.filter((i) => i.kind === 'thin');
ok('thin patch with depth', thin.length >= 1 && thin[0].size < 0.45 && thin[0].size > 0.35, JSON.stringify(thin.map((t) => [t.size, t.area.toFixed(0)])));
// Overhang patch: a shelf.
const shelf = Manifold.cube([20, 20, 2]).add(Manifold.cube([5, 20, 10]).translate([0, 0, 0])).add(Manifold.cube([20, 20, 1]).translate([0, 0, 10]));
const sm = [mesh(shelf)];
const oi = markIssues(sm, analyzeParts(sm, { overhangDeg: 45, minWall: 0.8 }));
ok('bridge patch located', oi.some((i) => i.kind === 'bridge' && Math.abs(i.center[2] - 10) < 0.01), JSON.stringify(oi.map((i) => [i.kind, i.center, i.area.toFixed(0)])));
// Round counter in raised text sitting on a plate: not a hanging hole.
const letter = CrossSection.circle(2.5, 48).subtract(CrossSection.circle(1.6, 48)).extrude(1).translate([0, 0, 2]);
const under = Manifold.cube([20, 20, 2], true).translate([0, 0, 1]);
ok('counter over a plate ignored', !featureIssues(M, [mesh(under), mesh(letter)], { minWall: 0.5, minRing: 1.5 }).some((i) => i.kind === 'ring'));
ok('same ring alone is a hole', featureIssues(M, [mesh(letter)], { minWall: 0.5, minRing: 1.5 }).some((i) => i.kind === 'ring'));
process.exit(fails ? 1 : 0);
