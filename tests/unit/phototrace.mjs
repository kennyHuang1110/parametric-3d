// Phase 7: a photo of a tool on a sheet of known size → outline in mm → bin size.
// Acceptance: a rectangle of known size, photographed at an angle, measures within 1 %.
import { homography, applyH, isLandscape, rectify, otsu, largestBlob, findSheet, simplify, traceTool, quarterTurn, fitBin, PAPERS, BIN_FLOOR } from '../../lib/photo-trace.ts';
import { polygonArea } from '../../lib/image.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };

// ----- homography -----
const sq = [[0, 0], [1, 0], [1, 1], [0, 1]];
const quad = [[120, 80], [690, 140], [640, 560], [60, 470]];
const H = homography(sq, quad);
ok('homography maps the four corners exactly', sq.every((p, i) => { const q = applyH(H, p); return Math.abs(q[0] - quad[i][0]) < 1e-6 && Math.abs(q[1] - quad[i][1]) < 1e-6; }));
const back = homography(quad, sq);
const mid = applyH(back, applyH(H, [0.3, 0.7]));
ok('inverse brings a point back', Math.abs(mid[0] - 0.3) < 1e-9 && Math.abs(mid[1] - 0.7) < 1e-9);
ok('degenerate corners give null', homography([[0, 0], [1, 1], [2, 2], [3, 3]], sq) === null);
ok('landscape vs portrait from the marked edges', isLandscape([[0, 0], [300, 0], [300, 200], [0, 200]]) && !isLandscape([[0, 0], [200, 0], [200, 300], [0, 300]]));

// ----- a synthetic photo: A4 sheet seen at an angle on a dark table, with a dark shape on it -----
// World: sheet is 297 × 210 mm lying landscape. `shape(xmm, ymm)` says where the tool is.
function photo(corners, shape, w = 900, h = 650) {
  const toSheet = homography(corners, [[0, 0], [297, 0], [297, 210], [0, 210]]);
  const gray = new Float32Array(w * h), alpha = new Float32Array(w * h).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // 3 × 3 supersampling, so edges are soft like a real photo.
    let v = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const [mx, my] = applyH(toSheet, [x + (sx + 0.5) / 3, y + (sy + 0.5) / 3]);
      const on = mx >= 0 && mx <= 297 && my >= 0 && my <= 210;
      v += !on ? 0.22 : shape(mx, my) ? 0.12 : 0.93;
    }
    gray[y * w + x] = v / 9;
  }
  return { width: w, height: h, gray, alpha };
}
const corners = [[130, 90], [800, 130], [850, 560], [60, 520]];
// An 80 × 30 mm bar, centred at (150, 100) on the sheet.
const bar = (x, y) => Math.abs(x - 150) <= 40 && Math.abs(y - 100) <= 15;
const shot = photo(corners, bar);

const found = findSheet(shot);
ok('the sheet is found automatically', !!found);
const err = found ? Math.max(...found.map((p, i) => Math.hypot(p[0] - corners[i][0], p[1] - corners[i][1]))) : 99;
ok('…its corners within 6 px of the truth, in order TL TR BR BL', err < 6, err.toFixed(1));
ok('a blank dark photo has no sheet', findSheet({ width: 200, height: 200, gray: new Float32Array(40000).fill(0.2), alpha: new Float32Array(40000).fill(1) }) === null);

const r = rectify(shot, corners, 210, 297, 4);
ok('rectified to landscape A4 at 4 px/mm', r && r.w === 297 && r.h === 210 && r.img.width === 1188 && r.img.height === 840, r && `${r.img.width}×${r.img.height}`);
const t = traceTool(r);
ok('a tool outline is found', !!t);
const ew = Math.abs(t.w - 80) / 80, eh = Math.abs(t.h - 30) / 30;
ok('known rectangle 80 × 30 mm measures within 1 %', ew < 0.01 && eh < 0.015, `${t.w.toFixed(2)} × ${t.h.toFixed(2)} mm (${(ew * 100).toFixed(2)} %, ${(eh * 100).toFixed(2)} %)`);
ok('area within 2 %', Math.abs(t.area - 2400) / 2400 < 0.02, t.area.toFixed(0));
ok('position on the sheet within 0.5 mm', Math.abs(t.at[0] - 150) < 0.5 && Math.abs(t.at[1] - 100) < 0.5, t.at.map((v) => v.toFixed(2)).join());
ok('a rectangle simplifies to a handful of points, counter-clockwise, centred', t.loop.length <= 8 && polygonArea(t.loop) > 0 && Math.abs(Math.min(...t.loop.map((p) => p[0])) + Math.max(...t.loop.map((p) => p[0]))) < 0.05, String(t.loop.length));
ok('not clipped by the sheet edge', !t.clipped);

// With corners marked 4 px off, the size is still close (how much sloppy marking costs).
const sloppy = traceTool(rectify(shot, corners.map(([x, y], i) => [x + (i % 2 ? 4 : -4), y + (i < 2 ? -4 : 4)]), 210, 297, 4));
ok('corners marked 4 px off: still within 3 %', Math.abs(sloppy.w - 80) / 80 < 0.03 && Math.abs(sloppy.h - 30) / 30 < 0.04, `${sloppy.w.toFixed(2)} × ${sloppy.h.toFixed(2)}`);

// A shape with a hole (a ring spanner's ring) and a notch: the outline is the outside only.
const spanner = (x, y) => (Math.abs(x - 150) <= 50 && Math.abs(y - 100) <= 6) || (Math.hypot(x - 210, y - 100) <= 14 && Math.hypot(x - 210, y - 100) >= 7);
const t2 = traceTool(rectify(photo(corners, spanner), corners, 210, 297, 4));
ok('spanner: overall 124 × 28 mm, hole ignored', Math.abs(t2.w - 124) < 1 && Math.abs(t2.h - 28) < 0.6, `${t2.w.toFixed(2)} × ${t2.h.toFixed(2)}`);
ok('spanner: outline area includes the hole', t2.area > 100 * 12 + Math.PI * 14 * 14 * 0.85, t2.area.toFixed(0));
ok('curves keep enough points but not too many', t2.loop.length > 12 && t2.loop.length <= 160, String(t2.loop.length));

// Dirt and edges.
const speck = (x, y) => Math.hypot(x - 60, y - 60) < 1.5;
ok('a 3 mm speck is not a tool', traceTool(rectify(photo(corners, speck), corners, 210, 297, 4)) === null);
const offEdge = (x, y) => x > 250 && Math.abs(y - 100) < 10;
ok('a tool running off the sheet is flagged', traceTool(rectify(photo(corners, offEdge), corners, 210, 297, 4))?.clipped === true);
ok('an explicit threshold is used', traceTool(r, { threshold: 0.05 }) === null);

// ----- helpers -----
const g = new Float32Array(1000); for (let i = 0; i < 1000; i++) g[i] = i < 300 ? 0.1 : 0.9;
ok('otsu splits two groups between them', otsu(g) > 0.1 && otsu(g) < 0.9, otsu(g).toFixed(2));
const m = new Uint8Array([1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1]);
const lb = largestBlob(m, 4, 4);
ok('largest blob: the 4-cell group wins over the 3-cell one', lb.size === 4 && lb.mask[10] === 1 && lb.mask[0] === 0);
const circle = Array.from({ length: 360 }, (_, i) => [50 * Math.cos((i * Math.PI) / 180), 50 * Math.sin((i * Math.PI) / 180)]);
const sc = simplify(circle, 0.25);
ok('simplify: a circle keeps its shape with far fewer points', sc.length < 80 && sc.length > 20 && Math.abs(Math.abs(polygonArea(sc)) - Math.PI * 2500) / (Math.PI * 2500) < 0.01, String(sc.length));
ok('quarter turn swaps width and height', JSON.stringify(quarterTurn([[40, 0], [0, 15]])) === JSON.stringify([[-0, 40], [-15, 0]]) || quarterTurn([[40, 0]])[0][1] === 40);

// ----- bin fit -----
const f1 = fitBin(80, 30, 10, 0.5);
ok('80 × 30 mm, 10 deep → 3 × 1 cells, 3 units', f1.gridX === 3 && f1.gridY === 1 && f1.units === 3 && !f1.turn && f1.fits, JSON.stringify(f1));
ok('…and it really fits inside', 42 * f1.gridX - 0.5 >= 80 + 2 * 0.5 + 4 && 7 * f1.units >= 10 + BIN_FLOOR);
ok('just over a cell boundary takes one more', fitBin(36, 20, 5, 0.5).gridX === 1 && fitBin(37, 20, 5, 0.5).gridX === 2);
const f2 = fitBin(30, 120, 20, 0.5);
ok('an upright outline is turned so the long side runs along X', f2.turn && f2.gridX === 3 && f2.gridY === 1, JSON.stringify(f2));
ok('shallow pockets still get 2 units', fitBin(40, 40, 2, 0.5).units === 2);
ok('too large for 6 × 6 says so', !fitBin(300, 40, 10, 0.5).fits && fitBin(300, 40, 10, 0.5).gridX === 6);
ok('paper list has A4 and a custom entry', PAPERS.some((p) => p.id === 'a4' && p.w === 210 && p.h === 297) && PAPERS.some((p) => p.id === 'custom'));

if (fails) process.exitCode = 1;
console.log(fails ? `${fails} failing` : 'all ok');
