// Colour mode of image bodies: median-cut separation, background detection, layers with jobs, specks dropped, multi-colour reliefs.
import Module from '../../node_modules/manifold-3d/manifold.js';
import { quantize, labelField } from '../../lib/image.ts';
import { imageLayout, imageSolids, isColorMode } from '../../lib/studio/image-body.ts';
import { defaultShape, normalizeProject, makeBody } from '../../lib/studio/types.ts';
const M = await Module(); M.setup();
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };

// 60×40 picture: transparent outside; a green plate (10..50 × 5..35), a gold bar inside it, a cream square, and a 2-px cream speck.
function pic(opaqueBg) {
  const w = 60, h = 40, gray = new Float32Array(w * h), alpha = new Float32Array(w * h), rgb = new Uint8ClampedArray(w * h * 3);
  const put = (x, y, r, g, b, a = 1) => { const i = y * w + x; rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b; alpha[i] = a; gray[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (opaqueBg) put(x, y, 120, 120, 120); else put(x, y, 0, 0, 0, 0);
    if (x >= 10 && x < 50 && y >= 5 && y < 35) put(x, y, 24, 58, 42); // green plate
    if (x >= 15 && x < 45 && y >= 10 && y < 14) put(x, y, 232, 194, 124); // gold bar
    if (x >= 20 && x < 30 && y >= 20 && y < 30) put(x, y, 240, 236, 220); // cream square
    if (x >= 40 && x < 43 && y >= 25 && y < 28) put(x, y, 240, 236, 220); // cream speck (3×3 px: survives tracing, below minArea)
  }
  return { width: w, height: h, gray, alpha, rgb };
}

const pal = quantize(pic(false), 4);
ok('three colours found (transparent ignored), biggest first', pal.colors.length === 3 && pal.counts[0] > pal.counts[1] && pal.counts[1] > pal.counts[2], JSON.stringify(pal.colors) + ' ' + pal.counts);
ok('palette near the sources', pal.colors[0] === '#183a2a' && pal.colors[1] === '#e8c27c' && pal.colors[2] === '#f0ecdc', pal.colors.join());
ok('transparent border → no background', pal.background === -1);
ok('label field sums to the count', labelField(pal.labels, 1).reduce((a, b) => a + b, 0) === pal.counts[1]);
const pal2 = quantize(pic(true), 4);
ok('opaque grey border → background is the grey cluster', pal2.background >= 0 && pal2.colors[pal2.background] === '#787878', JSON.stringify({ colors: pal2.colors, background: pal2.background }));
ok('merge joins close colours (gold + cream at 120)', quantize(pic(true), 4, 120).colors.length === 3, quantize(pic(true), 4, 120).colors.join());

// Layout: layers with default jobs, speck dropped, outline from the kept layers.
const shape = { ...defaultShape('image'), src: 'x', width: 60, colors: 4, minArea: 10, smooth: 0, reliefH: 1.2 };
ok('isColorMode', isColorMode(shape) && !isColorMode({ colors: 0 }));
const lay = imageLayout(M, pic(false), shape);
ok('three layers, all default to part', lay.layers.length === 3 && lay.layers.every((l) => l.role === 'part' && l.color === l.key), JSON.stringify(lay.layers.map((l) => [l.key, l.role])));
const cream = lay.layers[2];
ok('speck (9 mm²) below minArea 10 dropped (counted)', cream.dropped === 1 && Math.abs(cream.area - 100) < 3, `dropped ${cream.dropped} area ${cream.area.toFixed(1)}`);
ok('outline is the plate rectangle', lay.outers.length === 1 && Math.abs(Math.abs(lay.outers[0].reduce((a, [x, y], i, p) => { const [x2, y2] = p[(i + 1) % p.length]; return a + (x * y2 - x2 * y); }, 0)) / 2 - 1200) < 5);
const lay2 = imageLayout(M, pic(true), { ...shape, src: 'y' }); // a different src: the trace cache is keyed by it
ok('opaque background layer defaults to skip and stays out of the outline', lay2.layers.find((l) => l.background).role === 'skip' && lay2.outers.length === 1);

// Solids: plate + two coloured reliefs; a layer switched to engrave becomes a pocket; a cut goes through.
const withJobs = { ...shape, layers: { '#183a2a': { role: 'flat', color: '#183a2a', h: 1 }, '#e8c27c': { role: 'part', color: '#ffaa00', h: 0.8 }, '#f0ecdc': { role: 'part', color: '#f0ecdc', h: 1.2 } } };
let r = imageSolids(M, pic(false), withJobs);
ok('plate plus two reliefs with their colours', r.main && r.reliefs.length === 2 && r.reliefs.map((x) => x.color).join() === '#ffaa00,#f0ecdc', r.reliefs.map((x) => x.color).join());
ok('relief heights follow the layer', Math.abs(r.reliefs[0].solid.boundingBox().max[2] - (2.4 + 0.8)) < 1e-6 && Math.abs(r.reliefs[1].solid.boundingBox().max[2] - 3.6) < 1e-6);
ok('reliefs do not overlap each other or the plate', r.reliefs[0].solid.intersect(r.reliefs[1].solid).volume() < 1e-6 && r.main.intersect(r.reliefs[0].solid).volume() < 1e-6);
const plateVol = r.main.volume();
r = imageSolids(M, pic(false), { ...withJobs, layers: { ...withJobs.layers, '#e8c27c': { role: 'engrave', color: '#e8c27c', h: 1 } } });
ok('engrave layer: pocket in the plate, one relief left', r.reliefs.length === 1 && r.main.volume() < plateVol - 50, `${r.main.volume().toFixed(0)} vs ${plateVol.toFixed(0)}`);
r = imageSolids(M, pic(false), { ...withJobs, layers: { ...withJobs.layers, '#e8c27c': { role: 'cut', color: '#e8c27c', h: 1 } } });
ok('cut layer: through hole', r.main.volume() < plateVol - 100);
let threw = '';
try { imageSolids(M, pic(false), { ...withJobs, layers: Object.fromEntries(Object.keys(withJobs.layers).map((k) => [k, { role: 'skip', color: k, h: 1 }])) }); } catch (e) { threw = e.message; }
ok('everything skipped → clear error', /沒有留下任何顏色層/.test(threw), threw);

// Cleaning on load keeps valid layer settings only.
const b = makeBody('image', [], { shape: { ...withJobs, layers: { ...withJobs.layers, 'bad': { role: 'part' }, '#123456': { role: 'nope', color: 'red', h: -1 } } } });
const n = normalizeProject({ version: 1, bodies: [b] });
const L = n.bodies[0].shape.layers;
ok('normalize: bad key dropped, unknown role/colour/height defaulted', !L.bad && L['#123456'].role === 'part' && L['#123456'].color === '#123456' && L['#123456'].h === 1.2 && L['#e8c27c'].color === '#ffaa00', JSON.stringify(L));
ok('normalize keeps colors / minArea', n.bodies[0].shape.colors === 4 && n.bodies[0].shape.minArea === 10);
process.exitCode = fails ? 1 : 0;
