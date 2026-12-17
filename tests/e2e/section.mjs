import puppeteer from 'puppeteer-core';
import path from 'node:path';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 900 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); else if (m.text().startsWith('DBG')) console.log(m.text().slice(0, 400)); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (ms = 900) => { await sleep(ms); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(300); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const shape = () => page.evaluate(() => JSON.parse(localStorage.getItem('p3d:studio')).bodies.at(-1).shape);
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(1200); };
const pts = () => page.evaluate(() => JSON.parse(document.querySelector('.measure-out')?.dataset.pts ?? '[]'));
const outText = () => page.evaluate(() => document.querySelector('.measure-out')?.innerText ?? '');
await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '方塊'); await settle();
await typeIn('input[aria-label="寬（X）數值"]', 40);
await typeIn('input[aria-label="深（Y）數值"]', 30);
await typeIn('input[aria-label="高（Z）數值"]', 20);
await typeIn('input[aria-label="抽殼壁厚數值"]', 2);
await page.select('#param-finish-open', 'top'); await settle(); await page.click('canvas', { offset: { x: 5, y: 300 } }); await settle(300);
await page.keyboard.press('Escape'); await settle(300);
await page.keyboard.press('f'); await settle(800);
await clickText('.gizmo-bar button', '剖面'); await settle(600);
console.log('section pos', await page.$eval('input[aria-label="剖面位置數值"]', (e) => e.value), 'range', await page.$eval('input[aria-label="剖面位置"]', (e) => [e.min, e.max].join('..')));
await page.screenshot({ path: path.join(out, 'section.png') });
// measure: click a grid of points around the canvas centre until two land on the model
await clickText('.gizmo-bar button', '量測'); await settle(300);
const canvas = await page.$('canvas');
const bb = await canvas.boundingBox();
const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
const hits = [];
for (const [dx, dy] of [[0, 0], [-40, 10], [40, 10], [0, -30], [-80, 20], [80, 20]]) {
  await page.mouse.click(cx + dx, cy + dy); await sleep(250);
  const p = await pts();
  hits.push(p.at(-1));
  if (p.length === 2) break;
}
const p2 = await pts();
console.log('points', JSON.stringify(p2));
console.log('every point visible side (y >= -0.001):', p2.every((q) => q[1] >= -0.001), 'on cap (y=0) count', p2.filter((q) => Math.abs(q[1]) < 1e-3).length);
const inside = (q) => Math.abs(q[0]) <= 20.001 && Math.abs(q[1]) <= 15.001 && q[2] >= -0.001 && q[2] <= 20.001;
console.log('on the box', p2.every(inside));
console.log('text:', await outText());
await page.screenshot({ path: path.join(out, 'measure.png') });
await page.keyboard.press('Escape'); await sleep(200);
// Scan the canvas for clicks that land on the cut face (y = 0).
const capHits = [];
for (let y = Math.round(cy - 150); y <= cy + 150 && capHits.length < 40; y += 15)
  for (let x = Math.round(cx - 300); x <= cx + 300; x += 15) {
    const before = JSON.stringify(await pts());
    await page.mouse.click(x, y); await sleep(60);
    const q = await pts();
    if (JSON.stringify(q) !== before && Math.abs(q.at(-1)[1]) < 1e-3) capHits.push([x, y, q.at(-1)]);
  }
console.log('cap hits found', capHits.length, 'x range of cut points', Math.min(...capHits.map((h) => h[2][0])).toFixed(2), Math.max(...capHits.map((h) => h[2][0])).toFixed(2), 'z range', Math.min(...capHits.map((h) => h[2][2])).toFixed(2), Math.max(...capHits.map((h) => h[2][2])).toFixed(2));
const inWall = capHits.every(([, , p]) => Math.abs(p[0]) >= 17.99 || p[2] <= 2.001);
console.log('cut points all inside the walls (|x| >= 18 or z <= 2):', inWall);
const L = capHits.find((h) => h[2][0] < 0), R = capHits.find((h) => h[2][0] > 0);
await page.keyboard.press('Escape'); await sleep(100);
if (L && R) { await page.mouse.click(L[0], L[1]); await sleep(200); await page.mouse.click(R[0], R[1]); await sleep(300); }
const caps = await pts();
console.log('left-to-right cut points', JSON.stringify(caps), 'all y=0:', caps.length === 2 && caps.every((q) => Math.abs(q[1]) < 1e-3), await outText());
// flip: other half
await clickText('.gizmo-bar button', '換另一半'); await settle(300);
await page.keyboard.press('Escape'); await settle(200);
await page.mouse.click(cx, cy); await sleep(300);
console.log('flipped pick y <= 0:', JSON.stringify(await pts()));
await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(200);
console.log('measuring off:', !(await page.$('.measure-out')));
// axis Z
await page.select('select[aria-label="剖面方向"]', 'z'); await settle(300);
console.log('z pos', await page.$eval('input[aria-label="剖面位置數值"]', (e) => e.value));
await page.screenshot({ path: path.join(out, 'section-z.png') });
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
