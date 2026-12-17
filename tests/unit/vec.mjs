import { roundLoop } from '../../lib/studio/sketch.ts';
import { parseSvg, parseDxf, importVector } from '../../lib/studio/vector-import.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const area = (l) => { const p = roundLoop(l, 256); let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const bbox = (ls) => { const xs = ls.flat().map(p => p[0]), ys = ls.flat().map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const near = (a, b, t = 1e-2) => Math.abs(a - b) <= t * Math.max(1, Math.abs(b));

// 1. rect in mm via viewBox; y flip
let r = parseSvg('<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 100 50"><rect x="10" y="5" width="30" height="20"/></svg>');
ok('rect one loop', r.loops.length === 1 && r.loops[0].length === 4, JSON.stringify(r.loops));
ok('rect area', near(Math.abs(area(r.loops[0])), 600));
ok('rect y flipped', near(bbox(r.loops)[1], -25) && near(bbox(r.loops)[3], -5), JSON.stringify(bbox(r.loops)));
// 2. px default 96 dpi
r = parseSvg('<svg><polygon points="0,0 96,0 96,96"/></svg>');
ok('96dpi', near(Math.abs(area(r.loops[0])), 25.4 * 25.4 / 2), area(r.loops[0]));
// 3. circle → circle preset
r = parseSvg('<svg width="100mm" viewBox="0 0 100 100"><circle cx="50" cy="50" r="10"/></svg>');
ok('circle', r.loops.length === 1 && near(Math.abs(area(r.loops[0])), Math.PI * 100, 2e-3), area(r.loops[0]));
// 4. rounded rect → arc bulges
r = parseSvg('<svg width="100mm" viewBox="0 0 100 100"><rect x="0" y="0" width="40" height="20" rx="5"/></svg>');
ok('rounded rect arcs', r.loops[0].filter(p => p[3]).length === 4 && r.loops[0].length === 8, JSON.stringify(r.loops[0]));
ok('rounded rect area', near(Math.abs(area(r.loops[0])), 800 - (4 - Math.PI) * 25, 2e-3), area(r.loops[0]));
// 5. path with arc commands, compact flags, relative + transform
r = parseSvg('<svg width="100mm" viewBox="0 0 100 100"><g transform="translate(10 10) rotate(30)"><path d="M0 0h20a10 10 0 1020 0h20v20H0z"/></g></svg>');
const a5 = 60 * 20 + Math.PI * 100 / 2 * 0; // arc goes upward? compute both
const ar = Math.abs(area(r.loops[0]));
ok('path arc kept', r.loops[0].some(p => p[3]), JSON.stringify(r.loops[0]));
ok('path arc area', near(ar, 1200 + Math.PI * 50, 2e-3) || near(ar, 1200 - Math.PI * 50, 2e-3), ar);
// 6. hole: two subpaths
r = parseSvg('<svg width="100mm" viewBox="0 0 100 100"><path d="M0 0H50V50H0Z M10 10H20V20H10Z"/></svg>');
ok('two subpaths', r.loops.length === 2);
// 7. cubic bezier circle approx → thinned
r = parseSvg('<svg width="100mm" viewBox="0 0 100 100"><path d="M10 0C15.5 0 20 4.5 20 10S15.5 20 10 20 0 15.5 0 10 4.5 0 10 0Z"/></svg>');
ok('bezier circle area', near(Math.abs(area(r.loops[0])), Math.PI * 100, 0.01), `${area(r.loops[0])} pts ${r.loops[0].length}`);
// 8. display none, defs ignored
r = parseSvg('<svg width="100mm" viewBox="0 0 100 100"><defs><rect width="5" height="5"/></defs><rect width="5" height="5" style="display:none"/><g display="none"><rect width="9" height="9"/></g><rect width="7" height="7"/></svg>');
ok('hidden skipped', r.loops.length === 1 && near(Math.abs(area(r.loops[0])), 49));
// 9. ellipse flattened
r = parseSvg('<svg width="100mm" viewBox="0 0 100 100"><ellipse cx="0" cy="0" rx="20" ry="10"/></svg>');
ok('ellipse', near(Math.abs(area(r.loops[0])), Math.PI * 200, 0.01), area(r.loops[0]));
// 10. mirror transform keeps arcs correct
r = parseSvg('<svg width="100mm" viewBox="0 0 100 100"><path transform="scale(-1 1)" d="M0 0H20A10 10 0 0 1 0 0Z"/></svg>');
ok('mirrored arc', near(Math.abs(area(r.loops[0])), Math.PI * 50, 2e-3), area(r.loops[0]));

// DXF helpers
const dxf = (ents, units) => ['0','SECTION','2','HEADER', ...(units ? ['9','$INSUNITS','70',String(units)] : []), '0','ENDSEC','0','SECTION','2','ENTITIES', ...ents.flat(), '0','ENDSEC','0','EOF'].join('\n');
const line = (x1,y1,x2,y2) => ['0','LINE','8','0','10',x1,'20',y1,'30','0','11',x2,'21',y2,'31','0'].map(String);
const arc = (cx,cy,R,a0,a1) => ['0','ARC','10',cx,'20',cy,'40',R,'50',a0,'51',a1].map(String);
// 11. LWPOLYLINE with bulge (slot) 
r = parseDxf(dxf([['0','LWPOLYLINE','90','4','70','1','10','0','20','0','10','20','20','0','42','1','10','20','20','10','10','0','20','10','42','1']]));
ok('lwpoly slot area', near(Math.abs(area(r.loops[0])), 200 + Math.PI * 25, 2e-3), area(r.loops[0]));
// 12. loose lines + arc chained, inch units
r = parseDxf(dxf([line(0,0,2,0), arc(2,1,1,270,90), line(0,2,2,2), line(0,2,0,0)], 1));
ok('chained', r.loops.length === 1, JSON.stringify(r));
ok('chained area inch', near(Math.abs(area(r.loops[0])), (4 + Math.PI / 2) * 645.16, 2e-3), area(r.loops[0]));
ok('unit note', r.note.some(n => n.includes('英吋')));
// 13. circle
r = parseDxf(dxf([['0','CIRCLE','10','5','20','5','40','3']]));
ok('dxf circle', near(Math.abs(area(r.loops[0])), Math.PI * 9, 2e-3));
// 14. open chain dropped with note
r = parseDxf(dxf([line(0,0,10,0), line(10,0,10,10), ['0','CIRCLE','10','5','20','5','40','3']]));
ok('open dropped', r.loops.length === 1 && r.note.some(n => n.includes('沒有接成')), JSON.stringify(r.note));
// 15. mirrored OCS arc slot
r = parseDxf(dxf([line(0,0,20,0), ['0','ARC','10','-20','20','5','40','5','50','90','51','270','230','-1'], line(20,10,0,10), arc(0,5,5,90,270)]));
ok('ocs mirrored arc', r.loops.length === 1 && near(Math.abs(area(r.loops[0])), 200 + Math.PI * 25, 2e-3), JSON.stringify(r));
// 16. importVector detection / errors
ok('detect svg', importVector('x.txt', '<?xml version="1.0"?>\n<svg width="10mm" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>').loops.length === 1);
let threw = ''; try { importVector('a.dxf', 'garbage'); } catch (e) { threw = e.message; }
ok('bad file throws', !!threw, threw);
threw = ''; try { importVector('a.svg', '<svg><line x1="0" y1="0" x2="5" y2="5"/></svg>'); } catch (e) { threw = e.message; }
ok('no loops throws', threw.includes('封閉'), threw);
// 17. stray numbers after Z don't hang
r = parseSvg('<svg width="10mm" viewBox="0 0 10 10"><path d="M0 0H5V5Z 3 3"/></svg>');
ok('stray after Z', r.loops.length === 1);
console.log(fails ? `${fails} FAIL` : 'all ok');
