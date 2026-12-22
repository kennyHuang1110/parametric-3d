// Text layout with the real bundled font: spacing, missing glyphs, shrink-to-fit, arcs, bold checks.
import fs from 'node:fs';
import opentype from 'opentype.js';
import Module from '../../node_modules/manifold-3d/manifold.js';
import { layoutText, textWidth, missingGlyphs, textToCrossSection } from '../../lib/text.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const buf = fs.readFileSync(new URL('../../public/fonts/NotoSansTC-Bold.otf', import.meta.url));
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const M = await Module(); M.setup();
const bbox = (contours) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of contours) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; };

// Straight line.
const plain = layoutText(font, 'Amy', { size: 10 });
const pb = bbox(plain.contours);
ok('straight: centred on x = 0', Math.abs(pb.x0 + pb.x1) < 1.5, `${pb.x0.toFixed(2)}..${pb.x1.toFixed(2)}`);
ok('straight: width is the advance width', Math.abs(plain.width - textWidth(font, 'Amy', 10)) < 1e-9);
ok('straight: no notes', plain.notes.length === 0);
const spaced = layoutText(font, 'Amy', { size: 10, spacing: 2 });
ok('spacing widens by 2 mm per gap', Math.abs(spaced.width - plain.width - 2 * 2) < 0.5, (spaced.width - plain.width).toFixed(2));
ok('left align starts at 0', Math.abs(bbox(layoutText(font, 'Amy', { size: 10, align: 'left' }).contours).x0) < 1.5);

// Missing glyphs.
ok('missing glyphs listed', missingGlyphs(font, 'A∰b𝔸').join('') === '∰𝔸');
const miss = layoutText(font, 'A∰', { size: 10 });
ok('… and noted', miss.notes.map((n) => n.text).some((n) => n.includes('字型沒有這些字') && n.includes('∰')), miss.notes.map((n) => n.text).join());

// Shrink to fit: spacing first, then size.
const long = 'Evangelina Montgomery';
const w0 = textWidth(font, long, 8, 1);
const fit1 = layoutText(font, long, { size: 8, spacing: 1, fit: { width: w0 - 5, minSize: 4 } });
ok('a little too wide: spacing gives first, size kept', fit1.size === 8 && fit1.spacing < 1 && fit1.width <= w0 - 5 + 0.01, `size ${fit1.size} spacing ${fit1.spacing.toFixed(2)} w ${fit1.width.toFixed(1)}`);
const fit2 = layoutText(font, long, { size: 8, spacing: 1, fit: { width: 60, minSize: 4 } });
ok('much too wide: size shrinks until it fits', fit2.size < 8 && fit2.size >= 4 && fit2.width <= 60.01, `size ${fit2.size.toFixed(2)} w ${fit2.width.toFixed(1)}`);
ok('… with a note saying what changed', fit2.notes.map((n) => n.text).some((n) => n.includes('字級 8 →')), fit2.notes.map((n) => n.text).join());
const fit3 = layoutText(font, long, { size: 8, fit: { width: 20, minSize: 6 } });
ok('cannot fit: stops at the minimum size and says how much is missing', fit3.size === 6 && fit3.notes.map((n) => n.text).some((n) => /文字放不下.*多 \d+\.\d mm/.test(n)), fit3.notes.map((n) => n.text).join());
ok('fits already: untouched', layoutText(font, 'Amy', { size: 10, fit: { width: 100 } }).size === 10);

// Arc: every point near the circle, centred on top / bottom, turnable.
const R = 40;
const top = layoutText(font, 'Hello', { size: 8, arc: { radius: R, side: 'top' } });
const dist = (contours) => contours.flat().map(([x, y]) => Math.hypot(x, y));
const dt = dist(top.contours);
ok('top arc: all points within the glyph height of the radius', Math.min(...dt) > R - 8 && Math.max(...dt) < R + 8, `${Math.min(...dt).toFixed(1)}..${Math.max(...dt).toFixed(1)}`);
const tb = bbox(top.contours);
ok('top arc: sits above the centre, symmetric about x = 0', tb.y0 > 0 && Math.abs(tb.x0 + tb.x1) < 1.5, JSON.stringify(tb));
ok('top arc: spans the arc length', Math.abs(tb.w - 2 * R * Math.sin(top.width / (2 * R))) < 6, `${tb.w.toFixed(1)} vs chord ${(2 * R * Math.sin(top.width / (2 * R))).toFixed(1)}`);
const bot = layoutText(font, 'Hello', { size: 8, arc: { radius: R, side: 'bottom' } });
const bb = bbox(bot.contours);
ok('bottom arc: below the centre', bb.y1 < 0 && Math.abs(bb.x0 + bb.x1) < 1.5, JSON.stringify(bb));
// Upright: the first glyph of top text is left of the last; for bottom text too (reads left to right).
const firstLast = (lay) => { const pts = lay.contours; return [pts[0][0][0], pts[pts.length - 1][0][0]]; };
ok('top arc reads left to right', firstLast(top)[0] < firstLast(top)[1]);
ok('bottom arc reads left to right', firstLast(bot)[0] < firstLast(bot)[1]);
const turned = layoutText(font, 'Hello', { size: 8, arc: { radius: R, side: 'top', turn: -90 } });
const tr = bbox(turned.contours);
ok('turn −90°: the arc moves to the right side', tr.x0 > 0 && Math.abs(tr.y0 + tr.y1) < 1.5, JSON.stringify(tr));
const wrap = layoutText(font, 'A very long line of text indeed', { size: 10, arc: { radius: 10 } });
ok('longer than the circle: noted', wrap.notes.map((n) => n.text).some((n) => n.includes('圓周')), wrap.notes.map((n) => n.text).join());

// Bold through manifold: holes filled and pieces merged are noted.
const notes = [];
const cs = textToCrossSection(M, font, '口O8', { size: 10, bold: 2, notes });
ok('heavy bold fills counters → note', notes.some((n) => n.code === 'text.holes-filled' && n.text.includes('內孔被填掉')), notes.map((n) => n.text).join(' | '));
ok('bold result is a cross-section with area', cs.area() > 0);
const notes2 = [];
textToCrossSection(M, font, 'AB', { size: 10, spacing: 0, bold: 1.2, notes: notes2 });
ok('bold merging neighbours → note', notes2.some((n) => n.code === 'text.merged' && n.text.includes('黏在一起')), notes2.map((n) => n.text).join(' | '));
const notes3 = [];
const thin = textToCrossSection(M, font, 'Amy', { size: 10, bold: -0.2, notes: notes3 });
ok('slight thinning keeps the letters', thin.area() > 0 && thin.area() < textToCrossSection(M, font, 'Amy', { size: 10 }).area());
const notes4 = [];
textToCrossSection(M, font, 'Amy', { size: 10, bold: 0.2, notes: notes4 });
ok('mild bold: no complaints', notes4.length === 0, notes4.join());
process.exitCode = fails ? 1 : 0;
