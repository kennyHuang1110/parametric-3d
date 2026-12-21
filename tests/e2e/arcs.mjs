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

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '草圖'); await settle();
console.log('0 vol', await vol(), 'dof:', await dofText());

// 1. top edge → arc (outwards)
await tool('圓弧');
await click(await edgePx(0, 2, 4)); await settle();
await esc();
let L = await raw();
console.log('1 bulge on pt2', L[0][2][3], 'R', arc(L[0][2], L[0][3], L[0][2][3]), 'apex handles', await page.$$eval('.sk-apex', (a) => a.length), 'vol', await vol(), '(> 6.0)');

// 2. drag the handle up 30 px → rounder
await drag(await apexPx(), [0, -30]);
L = await raw();
console.log('2 after drag bulge', L[0][2][3], 'R', arc(L[0][2], L[0][3], L[0][2][3]), 'vol', await vol());

// 3. radius label → 20
await page.evaluate(() => [...document.querySelectorAll('.sk-r')].find((t) => /R\d/.test(t.textContent)).dispatchEvent(new MouseEvent('click', { bubbles: true })));
await typeInline(20);
L = await raw();
console.log('3 R', arc(L[0][2], L[0][3], L[0][2][3]), 'want 20', 'vol', await vol());
await page.evaluate(() => [...document.querySelectorAll('.sk-r')].find((t) => /R\d/.test(t.textContent)).dispatchEvent(new MouseEvent('click', { bubbles: true })));
await typeInline(10);
console.log('  R 10 < half chord 15:', await warn());

// 4. click on the arc to insert a point: both halves stay on one circle
const ap = await apexPx();
await click([ap[0] - 25, ap[1] + 2]); await settle();
L = await raw();
const p = L[0];
console.log('4 points', p.length, 'bulges', p.map((q) => q[3] ?? 0), 'centres', JSON.stringify([arcCentre(p[2], p[3], p[2][3]), arcCentre(p[3], p[4], p[3][3])]), 'radii', arc(p[2], p[3], p[2][3]), arc(p[3], p[4], p[3][3]));
await (await page.$('.stage')).screenshot({ path: `${out}/arcs-1.png` });

// 5. fully defined: lock width/height of a new rectangle, centre it on both axes
await clickText('.sketch-presets button', '矩形'); await settle();
const ln = (await raw()).length - 1;
for (const [txt, v] of [['30', 30], ['20', 20]]) {
  await page.evaluate((txt) => [...document.querySelectorAll('.sk-loop.active ~ * .sk-len, .sk-len')].find((t) => t.textContent === txt).dispatchEvent(new MouseEvent('click', { bubbles: true })), txt);
  await typeInline(v);
}
console.log('5 dof after sizes:', await dofText());
await tool('左右對稱'); await click(await centrePx(ln)); await click(await centrePx(ln)); await settle(); await esc();
await tool('上下對稱'); await click(await centrePx(ln)); await click(await centrePx(ln)); await settle(); await esc();
const fixed = await page.evaluate((ln) => [...document.querySelectorAll('.sk-loop')[ln].querySelectorAll('.sk-pt')].map((c) => c.classList.contains('fixed')), ln);
console.log('  after centring:', await dofText(), 'rect points fixed', JSON.stringify(fixed), 'warn:', await warn());
// remove the first loop so only the anchored rect is left → whole sketch fully defined
await clickText('.sketch-loops li:nth-child(1) button.link', '刪'); await settle();
console.log('  only the anchored rect left:', await dofText());

// 6. half profile with ends on the Y axis → mirror into one loop
await clickText('.sketch-presets button', '空白'); await settle(300);
const map = await mapper();
for (const [x, y] of [[0, -20], [20, -20], [20, -5], [10, 5], [0, 5]]) await click(map(x, y));
await settle();
L = await raw();
console.log('6 half', JSON.stringify(L.at(-1).map((q) => q.slice(0, 2))));
await clickText('.sketch-tools button', '鏡射 ⇆'); await settle();
L = await raw();
const whole = L.at(-1);
const syms = (await shape()).dims.filter((d) => d.kind === 'sym').length;
console.log('  joined', whole.length, 'points', JSON.stringify(whole.map((q) => q.slice(0, 2))), 'sym ties', syms, 'loops', L.length, 'vol', await vol());
// drag the (20,-20) corner: its mirror follows
const wl = L.length - 1;
await drag(await ptPx(wl, 1), [20, 15]);
L = await raw();
const w = L[wl];
console.log('  after drag pt1', w[1].slice(0, 2), 'mirror pt', w[7].slice(0, 2), 'mirrored', Math.abs(w[1][0] + w[7][0]) < 0.02 && Math.abs(w[1][1] - w[7][1]) < 0.02);

// 7. mirror copy across an edge of the anchored rect (its top edge)
await clickText('.sketch-loops .tree-main', `輪廓 ${wl + 1}（8 點）`); await sleep(200);
await tool('對邊鏡射');
console.log('7 hint', await page.evaluate(() => document.querySelector('.sketch-tool-hint')?.innerText));
await click(await edgePx(0, 2, 4)); await settle();
L = await raw();
const copy = L.at(-1), top = L[0][2][1];
console.log('  copy', copy.length, 'points; mirrored about y =', top, copy.every((q, j) => true) && Math.abs(copy[0][1] + L[wl][7][1] - 2 * top) < 0.05, 'symL ties', (await shape()).dims.filter((d) => d.kind === 'symL').length, 'vol', await vol());

// 8. circle preset stays round when its corner is dragged
await clickText('.sketch-presets button', '圓'); await settle();
const cl = (await raw()).length - 1;
await drag(await ptPx(cl, 2), [30, -5]);
L = await raw();
const cw = L[cl];
console.log('8 circle after drag', +(cw[1][0] - cw[0][0]).toFixed(2), '×', +(cw[2][1] - cw[1][1]).toFixed(2), 'eq tie', (await shape()).dims.some((d) => d.kind === 'eq' && d.a.loop === cl));
await (await page.$('.stage')).screenshot({ path: `${out}/arcs-2.png` });

// 9. reload keeps arcs
await page.keyboard.press('Enter'); await settle();
const before = JSON.stringify((await shape()).loops);
await page.reload({ waitUntil: 'networkidle0' }); await settle(1500);
console.log('9 reload same loops', JSON.stringify((await shape()).loops) === before, 'vol', await vol());
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
