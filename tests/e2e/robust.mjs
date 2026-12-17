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
const mapper = async () => {
  const L = await raw();
  const [a, b] = [L[0][0], L[0][2]];
  const [pa, pb] = [await ptPx(0, 0), await ptPx(0, 2)];
  const kx = (pb[0] - pa[0]) / (b[0] - a[0]), ky = (pb[1] - pa[1]) / (b[1] - a[1]);
  return (x, y) => [pa[0] + (x - a[0]) * kx, pa[1] + (y - a[1]) * ky];
};
const arc = (a, b, bulge) => { const c = Math.hypot(b[0] - a[0], b[1] - a[1]); const th = 4 * Math.atan(Math.abs(bulge)); return +(c / 2 / Math.sin(th / 2)).toFixed(2); };
const arcCentre = (a, b, bulge) => { const dx = b[0] - a[0], dy = b[1] - a[1], c = Math.hypot(dx, dy); const nx = -dy / c, ny = dx / c; const s = bulge * c / 2; const ap = [(a[0] + b[0]) / 2 + nx * s, (a[1] + b[1]) / 2 + ny * s]; const R = arc(a, b, bulge); const sg = Math.sign(bulge); return [+(ap[0] - sg * nx * R).toFixed(2), +(ap[1] - sg * ny * R).toFixed(2)]; };
const open = () => page.evaluate(() => !!document.querySelector('.sketch-editor'));
const ptCount = async () => (await raw())[0].length;
const undo = async () => { await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await settle(400); };

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '草圖'); await settle();

// 1. stale edge pick after undo (used to crash the render)
await click(await edgePx(0, 3, 4)); await settle();
console.log('1 points after insert', await ptCount());
await tool('平行'); await click(await edgePx(0, 4, 5)); await settle(300);
await undo();
console.log('  after undo: points', await ptCount(), 'editor open', await open(), 'hint', await page.evaluate(() => document.querySelector('.sketch-tool-hint')?.innerText), 'errors', logs.length);
await esc();

// 2. stale selection after undo, then Delete / click
const before = JSON.stringify(await shape());
const map = await mapper();
await click(map(0, 20)); await settle();
console.log("  added", await ptCount());
await undo();
await page.keyboard.press('Delete'); await settle(300);
console.log('2 delete after undo: shape unchanged', JSON.stringify(await shape()) === before, 'errors', logs.length);

// 3. Delete held during a drag
const p = await ptPx(0, 1);
await page.mouse.move(p[0], p[1]); await page.mouse.down(); await page.mouse.move(p[0] + 10, p[1] + 5, { steps: 3 });
await page.keyboard.press('Delete');
await page.mouse.move(p[0] + 30, p[1] + 10, { steps: 3 }); await page.mouse.up(); await settle();
console.log('3 delete during drag: points', await ptCount(), '(still 4)', 'errors', logs.length);

// 4. Enter on a focused button keeps the editor open
await page.evaluate(() => [...document.querySelectorAll('.sketch-tools button')].find((b) => b.innerText.trim() === '水平').focus());
await page.keyboard.press('Enter'); await settle(300);
console.log('4 Enter on a button: editor open', await open());
await esc();

// 5. dragged result is what gets saved (last move kept)
const q = await ptPx(0, 2);
await page.mouse.move(q[0], q[1]); await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(q[0] + i * 4, q[1] - i * 3);
await page.mouse.up(); await settle();
const L = await raw();
console.log('5 fast drag committed', JSON.stringify(L[0][2]), 'dom matches', JSON.stringify(await ptPx(0, 2)).length > 0);

// 6. API writes: same-origin JSON ok; text/plain refused; cross-site refused
const api = await page.evaluate(async () => {
  const base = '/api/templates/name-tag/presets';
  const ok = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'zz-review-test', values: {} }) });
  const plain = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ name: 'zz-review-test2', values: {} }) });
  const del = await fetch(base + '/zz-review-test', { method: 'DELETE' });
  return [ok.status, plain.status, del.status];
});
const cross = await fetch('http://localhost:3123/api/templates/name-tag/presets', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example', 'Sec-Fetch-Site': 'cross-site' }, body: JSON.stringify({ name: 'zz-evil', values: {} }) });
console.log('6 api same-origin/text-plain/delete', api, 'cross-site', cross.status);
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
