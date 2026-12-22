// Phase 8: sweep a fixed section along a sketch path. Three cases with their figures
// (rebuild time, mesh size, closed), plus the warnings for paths that cross or bend too tightly.
import Module from '../../node_modules/manifold-3d/manifold.js';
import { pathPoints, cleanPath, sweepIssues, profilePolys, profileSection, profileHalfWidth, sweepSolid, pathLength } from '../../lib/studio/sweep.ts';
import { buildScene } from '../../lib/studio/build.ts';
import { makeBody, normalizeProject, SWEEP_DEFAULTS } from '../../lib/studio/types.ts';
import { rectLoop } from '../../lib/studio/sketch.ts';
import { polygonArea } from '../../lib/image.ts';
const M = await Module(); M.setup();
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const area = (polys) => Math.abs(polygonArea(polys[0])) - polys.slice(1).reduce((s, p) => s + Math.abs(polygonArea(p)), 0);
const closedSolid = (m) => m.status() === 'NoError' && !m.isEmpty() && m.genus() >= 0;
const timed = (f) => { const t = performance.now(); const r = f(); return [r, performance.now() - t]; };
const rel = (a, b) => Math.abs(a - b) / b;

// ----- path -----
const L = [[0, 0, 0], [60, 0, 0], [60, 40, 0]];
ok('open path of an L: three points, the closing edge left out', JSON.stringify(pathPoints(L, true)) === JSON.stringify([[0, 0], [60, 0], [60, 40]]));
ok('closed path of a rectangle: four points', pathPoints(rectLoop(40, 20), false).length === 4);
const rounded = pathPoints([[0, 0, 0], [60, 0, 10], [60, 40, 0]], true);
ok('a rounded corner on an open path becomes an arc; the ends stay put', rounded.length > 6 && rounded[0].join() === '0,0' && rounded[rounded.length - 1].join() === '60,40', String(rounded.length));
ok('rounding at the two ends of an open path is ignored', JSON.stringify(pathPoints([[0, 0, 5], [60, 0, 0], [60, 40, 5]], true)) === JSON.stringify([[0, 0], [60, 0], [60, 40]]));
ok('cleanPath drops repeated points', cleanPath([[0, 0], [0, 0], [5, 0], [5, 0]], false).length === 2);
ok('path length: open L is 100, closed 40 × 20 is 120', pathLength(pathPoints(L, true), false) === 100 && pathLength(pathPoints(rectLoop(40, 20), false), true) === 120);

// ----- sections -----
ok('rect section area', Math.abs(area(profilePolys('rect', 6, 4, 1)) - 24) < 1e-9);
ok('channel section: U with 1.2 walls', Math.abs(area(profilePolys('channel', 12, 10, 1.2)) - (12 * 10 - 9.6 * 8.8)) < 1e-9);
ok('tube section: ring', rel(area(profilePolys('tube', 10, 0, 1.5)), Math.PI * (25 - 12.25)) < 0.01);
ok('all sections sit on v = 0', ['rect', 'round', 'channel', 'tube'].every((p) => Math.abs(Math.min(...profilePolys(p, 8, 6, 1).flat().map((q) => q[1]))) < 1e-9));

// ----- case 1: cable channel along an open L with a rounded corner -----
{
  const path = pathPoints([[0, 0, 0], [80, 0, 12], [80, 60, 0]], true);
  const polys = profilePolys('channel', 12, 10, 1.2);
  const [m, ms] = timed(() => sweepSolid(M, path, false, profileSection(M, 'channel', 12, 10, 1.2), 6));
  const want = area(polys) * pathLength(path, false);
  console.log(`   cable channel: ${ms.toFixed(0)} ms, ${m.numTri()} triangles, volume ${m.volume().toFixed(1)} mm³ (section × length ${want.toFixed(1)})`);
  ok('case 1 cable channel: closed solid', closedSolid(m));
  ok('case 1: volume = section area × path length within 1 %', rel(m.volume(), want) < 0.01, `${m.volume().toFixed(1)} vs ${want.toFixed(1)}`);
  const b = m.boundingBox();
  ok('case 1: sits on z = 0, 10 mm tall, ends flat at the path ends', Math.abs(b.min[2]) < 1e-6 && Math.abs(b.max[2] - 10) < 1e-6 && Math.abs(b.min[0]) < 1e-3 && Math.abs(b.max[1] - 60) < 1e-3, JSON.stringify(b));
  ok('case 1: no warnings for a 12 mm bend radius', sweepIssues(path, false, 6).length === 0);
  ok('case 1: the channel is open on top (a probe dropped in from above fits)', m.intersect(M.Manifold.cube([4, 4, 20], true).translate([40, 0, 12])).volume() < 4 * 4 * 1.3);
}
// ----- case 2: closed frame (rectangular bar round a rectangle), mitred corners -----
{
  const path = pathPoints(rectLoop(60, 40), false);
  const [m, ms] = timed(() => sweepSolid(M, path, true, profileSection(M, 'rect', 6, 4, 0), 3));
  console.log(`   frame: ${ms.toFixed(0)} ms, ${m.numTri()} triangles, volume ${m.volume().toFixed(1)} mm³`);
  ok('case 2 frame: closed solid with one hole through it', closedSolid(m) && m.genus() === 1, `genus ${m.genus()}`);
  ok('case 2: volume = 24 mm² × 200 mm', rel(m.volume(), 4800) < 0.005, m.volume().toFixed(1));
  const b = m.boundingBox();
  ok('case 2: outer size is the path plus half a width each side (sharp mitres)', Math.abs(b.max[0] - 33) < 0.02 && Math.abs(b.max[1] - 23) < 0.02, JSON.stringify(b.max));
}
// ----- case 3: round rod along a ring (handle / ring) -----
{
  const ring = pathPoints(rectLoop(50, 50, 0, 0, 25), false); // a circle, r = 25
  const [m, ms] = timed(() => sweepSolid(M, ring, true, profileSection(M, 'round', 6, 0, 0), 3));
  const want = Math.PI * 9 * 2 * Math.PI * 25;
  console.log(`   ring: ${ms.toFixed(0)} ms, ${m.numTri()} triangles, ${ring.length} path points, volume ${m.volume().toFixed(1)} mm³ (torus ${want.toFixed(1)})`);
  ok('case 3 ring: closed, a torus (genus 1)', closedSolid(m) && m.genus() === 1);
  ok('case 3: volume within 1 % of the torus', rel(m.volume(), want) < 0.01, `${m.volume().toFixed(1)} vs ${want.toFixed(1)}`);
  // Time is printed above for the record, not asserted: it depends on what else the machine is doing.
}

// ----- problems are located -----
const bow = [[0, 0], [40, 30], [40, 0], [0, 30]];
const x = sweepIssues(bow, false, 2).find((i) => i.kind === 'cross');
ok('a path crossing itself is reported where it crosses', !!x && Math.abs(x.at[0] - 20) < 1e-6 && Math.abs(x.at[1] - 15) < 1e-6 && x.text.includes('(20.0, 15.0)'), x?.text);
ok('…and the solid is still closed', closedSolid(sweepSolid(M, bow, false, profileSection(M, 'rect', 4, 3, 0), 2)));
const zig = [[0, 0], [30, 0], [30, 3], [0, 3]];
const t = sweepIssues(zig, false, 6).find((i) => i.kind === 'tight');
ok('a hairpin tighter than the section is reported with its place and sizes', !!t && t.text.includes('轉得太急') && t.text.includes('6.0 mm'), t?.text);
ok('the same hairpin with a thin section is fine', sweepIssues(zig, false, 1).length === 0);
const tightArc = pathPoints([[0, 0, 0], [40, 0, 3], [40, 40, 0]], true);
ok('a 3 mm corner radius under a 12 mm wide section is too tight; 8 mm is not', sweepIssues(tightArc, false, 6).some((i) => i.kind === 'tight') && sweepIssues(pathPoints([[0, 0, 0], [40, 0, 8], [40, 40, 0]], true), false, 6).length === 0);
ok('a square frame of long edges has no issue even with a wide section', sweepIssues(pathPoints(rectLoop(60, 40), false), true, 8).length === 0);
let threw = '';
try { sweepSolid(M, [[0, 0], [0, 0]], false, profileSection(M, 'rect', 4, 3, 0), 2); } catch (e) { threw = e.message; }
ok('a path of one point says so', threw.includes('至少要兩個'), threw);
ok('half width', profileHalfWidth('rect', 8) === 4 && profileHalfWidth('tube', 10) === 5);

// ----- through the project build: a sketch body in sweep mode, with step notes -----
{
  const B = [];
  const sk = (loops, extra) => makeBody('sketch', B, { shape: { kind: 'sketch', loops, dims: [], mode: 'sweep', h: 10, dir: 'up', taper: 100, twist: 0, angle: 360, grow: 0, ...SWEEP_DEFAULTS, ...extra } });
  B.push(sk([[[0, 0, 0], [80, 0, 12], [80, 60, 0]]], { profile: 'channel', pw: 12, ph: 10, pwall: 1.2, open: true }));
  B.push({ ...sk([[[0, 0, 0], [30, 0, 0], [30, 3, 0], [0, 3, 0]]], { profile: 'rect', pw: 12, ph: 3, open: true }), pos: [0, 100, 0] });
  const project = normalizeProject({ bodies: B, vars: [] });
  ok('sweep fields survive normalising', project.bodies[0].shape.mode === 'sweep' && project.bodies[0].shape.profile === 'channel' && project.bodies[0].shape.open === true && project.bodies[0].shape.pw === 12);
  const out = buildScene(project, { M, text: () => M.CrossSection.square([1, 1]), template: () => M.Manifold.cube([1, 1, 1]), meshes: {} });
  ok('both sweeps build into parts', out.parts.length === 2 && out.parts.every((p) => !p.solid.isEmpty()), String(out.parts.length));
  ok('the hairpin body carries a step warning; the channel has none', out.steps.some((s) => s.bodyId === B[1].id && s.msg.includes('轉得太急')) && !out.steps.some((s) => s.bodyId === B[0].id), JSON.stringify(out.steps.map((s) => s.msg)));
  const old = normalizeProject({ bodies: [{ ...B[0], shape: { kind: 'sketch', loops: [rectLoop(30, 20)], dims: [], mode: 'extrude', h: 10, dir: 'up', taper: 100, twist: 0, angle: 360 } }], vars: [] });
  ok('older sketches (no sweep fields) load with defaults and still extrude', old.bodies[0].shape.mode === 'extrude' && old.bodies[0].shape.profile === 'rect' && old.bodies[0].shape.open === false);
}

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
