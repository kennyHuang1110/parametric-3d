import puppeteer from 'puppeteer-core';
import path from 'node:path';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 900 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (ms = 900) => { await sleep(ms); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(300); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const shape = () => page.evaluate(() => JSON.parse(localStorage.getItem('p3d:studio')).bodies.at(-1).shape);
const raw = async () => { await sleep(500); return (await shape()).loops; };
const vol = () => page.evaluate(() => document.querySelector('.hud dl')?.innerText.match(/體積\s*([\d.]+)/)?.[1]);
const warn = () => page.evaluate(() => document.querySelector('.sketch-warn')?.innerText ?? '');
const dofText = () => page.evaluate(() => document.querySelector('.sketch-dof')?.innerText ?? '');
const selectAll = async () => { await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); };
const typeInline = async (v) => { await page.waitForSelector('.sk-inline', { timeout: 3000 }); await selectAll(); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const ptPx = (l, i) => page.evaluate((l, i) => { const c = document.querySelectorAll('.sk-loop')[l].querySelectorAll('.sk-pt')[i].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; }, l, i);
const edgePx = async (l, i, n) => { const a = await ptPx(l, i), b = await ptPx(l, (i + 1) % n); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
const centrePx = (k) => page.evaluate((k) => { const c = document.querySelectorAll('.sk-centre')[k].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; }, k);
const apexPx = (k = 0) => page.evaluate((k) => { const c = document.querySelectorAll('.sk-apex')[k].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; }, k);
const tool = (label) => clickText('.sketch-tools button', label);
const click = async ([x, y]) => { await page.mouse.click(x, y); await sleep(250); };
const esc = async () => { await page.keyboard.press('Escape'); await sleep(200); };
const drag = async ([x, y], [dx, dy]) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 4 }); await page.mouse.up(); await settle(); };
/** mm → screen px, from two known points of loop 0. */
/** Zoom the sketch view out a little so points outside the starting shape are on screen, whatever the editor size. */
const zoomOut = async () => { const b = await page.$eval('.sketch-editor svg', (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await page.mouse.move(b[0], b[1]); await page.mouse.wheel({ deltaY: 400 }); await sleep(300); };
const mapper = async () => {
  await zoomOut();
  const L = await raw();
  const [a, b] = [L[0][0], L[0][2]];
  const [pa, pb] = [await ptPx(0, 0), await ptPx(0, 2)];
  const kx = (pb[0] - pa[0]) / (b[0] - a[0]), ky = (pb[1] - pa[1]) / (b[1] - a[1]);
  return (x, y) => [pa[0] + (x - a[0]) * kx, pa[1] + (y - a[1]) * ky];
};
const arc = (a, b, bulge) => { const c = Math.hypot(b[0] - a[0], b[1] - a[1]); const th = 4 * Math.atan(Math.abs(bulge)); return +(c / 2 / Math.sin(th / 2)).toFixed(2); };
const arcCentre = (a, b, bulge) => { const dx = b[0] - a[0], dy = b[1] - a[1], c = Math.hypot(dx, dy); const nx = -dy / c, ny = dx / c; const s = bulge * c / 2; const ap = [(a[0] + b[0]) / 2 + nx * s, (a[1] + b[1]) / 2 + ny * s]; const R = arc(a, b, bulge); const sg = Math.sign(bulge); return [+(ap[0] - sg * nx * R).toFixed(2), +(ap[1] - sg * ny * R).toFixed(2)]; };
const sDir = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const tStart = (a, b) => sDir(a, b) + 2 * Math.atan(a[3] ?? 0);
const tEnd = (a, b) => sDir(a, b) - 2 * Math.atan(a[3] ?? 0);
const angDiff = (x, y) => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y)));
const dimNames = () => page.$$eval('.sketch-dims .sk-dim-name', (a) => a.map((x) => x.textContent));
const rLabel = () => page.evaluate(() => [...document.querySelectorAll('.sk-r')].map((t) => t.textContent).filter((t) => t.includes('R')));
const clickR = () => page.evaluate(() => [...document.querySelectorAll('.sk-r')].find((t) => /R\d/.test(t.textContent)).dispatchEvent(new MouseEvent('click', { bubbles: true })));

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '草圖'); await settle();
await zoomOut();

// 1. Arc on the top edge, lock R 20, drag a corner: R stays 20
await tool('圓弧'); await click(await edgePx(0, 2, 4)); await settle(); await esc();
let L = await raw();
console.log('1 arc R', arc(L[0][2], L[0][3], L[0][2][3]));
await clickR(); await typeInline(20);
L = await raw();
console.log('  locked:', await rLabel(), 'R', arc(L[0][2], L[0][3], L[0][2][3]), 'dims', JSON.stringify((await shape()).dims.filter((d) => d.kind === 'arcR')), 'list', await dimNames());
const cBefore = Math.hypot(L[0][3][0] - L[0][2][0], L[0][3][1] - L[0][2][1]);
await drag(await ptPx(0, 2), [40, 0]);
L = await raw();
const cAfter = Math.hypot(L[0][3][0] - L[0][2][0], L[0][3][1] - L[0][2][1]);
console.log('  after drag: chord', cBefore.toFixed(2), '→', cAfter.toFixed(2), 'R', arc(L[0][2], L[0][3], L[0][2][3]), '(want 20)', 'label', await rLabel());
await clickR(); await typeInline(5);
console.log('  R 5 too small:', await warn());
await (await page.$('.stage')).screenshot({ path: `${out}/rules-1.png` });

// 2. Unlock the radius; tangency on the same arc: right side at its start, left side at its end
const kinds = async () => (await shape()).dims.map((d) => d.kind + (d.end ? ':' + d.end : '')).join(',');
await page.evaluate(() => { const li = [...document.querySelectorAll('.sketch-dims li')].find((x) => x.textContent.includes('圓弧半徑')); li.querySelector('button').click(); });
await settle(300);
console.log('2 after unlock dims:', await kinds());
const rl = 0;
await tool('相切');
console.log('  hint', await page.evaluate(() => document.querySelector('.sketch-tool-hint')?.innerText));
await click(await apexPx(0));
console.log('  hint after arc', await page.evaluate(() => document.querySelector('.sketch-tool-hint')?.innerText));
await click(await edgePx(rl, 1, 4)); await settle();
L = await raw();
let r = L[rl];
console.log('  tangent start: bulge', r[2][3], 'start tangent vs right side', angDiff(tStart(r[2], r[3]), sDir(r[1], r[2])).toFixed(4), 'dims', await kinds(), 'warn', await warn());
await click(await apexPx(0)); await click(await edgePx(rl, 3, 4)); await settle();
await esc();
L = await raw();
r = L[rl];
console.log('  both: end tangent vs left side', angDiff(tEnd(r[2], r[3]), sDir(r[3], r[0])).toFixed(4), 'dims', await kinds(), 'marks', await page.$$eval('.sk-tan.ring', (a) => a.length), 'list', (await dimNames()).filter((n) => n.includes('相切')));
await drag(await ptPx(rl, 2), [30, -20]);
L = await raw();
r = L[rl];
console.log('  after drag: start', angDiff(tStart(r[2], r[3]), sDir(r[1], r[2])).toFixed(4), 'end', angDiff(tEnd(r[2], r[3]), sDir(r[3], r[0])).toFixed(4), 'width', +(r[2][0] - r[3][0]).toFixed(2), 'warn', await warn(), 'dims', await kinds());
// Lock the (half circle) radius too: consistent, so it applies
await clickR(); await typeInline(+(Math.hypot(r[2][0] - r[3][0], r[2][1] - r[3][1]) / 2).toFixed(2));
console.log('  + radius lock:', await rLabel(), 'warn', await warn(), 'dims', await kinds());
// non-adjacent edges → warning
await tool('相切'); await click(await apexPx(0)); await click(await edgePx(rl, 0, 4)); await settle(300);
console.log('  non-adjacent:', await warn()); await esc(); await esc();
await (await page.$('.stage')).screenshot({ path: `${out}/rules-2.png` });

// 3. Half outline closed by a diagonal edge, mirrored about that edge → one loop
const map = await mapper();
await clickText('.sketch-presets button', '空白'); await settle(300);
await clickText('.sketch-loops li:nth-child(1) button.link', '刪'); await settle();
const O = [-12, -8];
for (const [x, y] of [[0, 0], [20, 0], [25, 10], [10, 10]]) await click(map(O[0] + x, O[1] + y));
await settle();
L = await raw();
const hl = L.length - 1;
console.log('3 half', JSON.stringify(L[hl].map((q) => q.slice(0, 2))), 'loops', L.length);
await tool('對邊鏡射');
await click(await edgePx(hl, 3, 4)); await settle();
L = await raw();
const jl = L[hl];
const ties = (await shape()).dims.filter((d) => d.kind === 'symL');
console.log('  joined', jl.length, 'points, loops', L.length, 'ties', ties.length, 'thru', JSON.stringify(ties[0]?.thru), 'list', (await dimNames()).filter((n) => n.includes('對稱')), 'dof', await dofText());
const mir = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy); return [2 * (a[0] + dx * t) - p[0], 2 * (a[1] + dy * t) - p[1]]; };
await drag(await ptPx(hl, 1), [25, 10]);
L = await raw();
const w = L[hl];
const want = mir(w[1], w[0], w[3]);
const pair = ties.find((d) => d.a.pt === 1 || d.b.pt === 1);
const other = pair.a.pt === 1 ? pair.b.pt : pair.a.pt;
console.log('  after drag pt1', w[1].slice(0, 2), 'mirror', w[other].slice(0, 2), 'want', want.map((v) => +v.toFixed(2)), 'ok', Math.hypot(w[other][0] - want[0], w[other][1] - want[1]) < 0.05, 'vol', await vol());
// drag an end of the line: the mirror line turns, pairs follow
await drag(await ptPx(hl, 3), [10, -10]);
L = await raw();
const w2 = L[hl], want2 = mir(w2[1], w2[0], w2[3]);
console.log('  after moving the line end: ok', Math.hypot(w2[other][0] - want2[0], w2[other][1] - want2[1]) < 0.05, 'warn', await warn());
await (await page.$('.stage')).screenshot({ path: `${out}/rules-3.png` });

// 4. reload keeps everything
await page.keyboard.press('Enter'); await settle();
const before = JSON.stringify(await shape());
await page.reload({ waitUntil: 'networkidle0' }); await settle(1500);
const after = await shape();
console.log('4 reload same', JSON.stringify(after) === before, 'dims kinds', [...new Set(after.dims.map((d) => d.kind))].join(','));
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
