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
const loops = async () => { await sleep(500); return (await shape()).loops.map((l) => l.map((p) => p.slice(0, 2))); };
const vol = () => page.evaluate(() => document.querySelector('.hud dl')?.innerText.match(/體積\s*([\d.]+)/)?.[1]);
const warn = () => page.evaluate(() => document.querySelector('.sketch-warn')?.innerText ?? '');
const hint = () => page.evaluate(() => document.querySelector('.sketch-tool-hint')?.innerText ?? '');
const selectAll = async () => { await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); };
const typeInline = async (v) => { await page.waitForSelector('.sk-inline', { timeout: 3000 }); await selectAll(); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const ptPx = (l, i) => page.evaluate((l, i) => { const c = document.querySelectorAll('.sk-loop')[l].querySelectorAll('.sk-pt')[i].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; }, l, i);
/** Screen px of loop l's centre cross (the k-th drawn cross belongs to the k-th loop with ≥3 points). */
const centrePx = (k) => page.evaluate((k) => { const c = document.querySelectorAll('.sk-centre')[k].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; }, k);
const tool = (label) => clickText('.sketch-tools button', label);
const click = async ([x, y]) => { await page.mouse.click(x, y); await sleep(250); };
const centre = (L) => { const xs = L.map((p) => p[0]), ys = L.map((p) => p[1]); return [+((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(2), +((Math.min(...ys) + Math.max(...ys)) / 2).toFixed(2)]; };
const sides = (L) => L.map((p, i) => +Math.hypot(L[(i + 1) % L.length][0] - p[0], L[(i + 1) % L.length][1] - p[1]).toFixed(2));
const items = () => page.evaluate(() => [...document.querySelectorAll('.sketch-dims li')].map((li) => li.querySelector('.sk-dim-name').innerText + (li.querySelector('input') ? ' =' + li.querySelector('input').value : '')));

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '草圖'); await settle();
// Bigger plate: lock width 60, height 40 via the length labels.
for (const [txt, v] of [['30', 60], ['20', 40]]) {
  await page.evaluate((txt) => [...document.querySelectorAll('.sk-len')].find((t) => t.textContent === txt).dispatchEvent(new MouseEvent('click', { bubbles: true })), txt);
  await typeInline(v);
}
await clickText('.sketch-presets button', '圓'); await settle();
await clickText('.sketch-presets button', '圓'); await settle();
let L = await loops();
console.log('0 plate', JSON.stringify(L[0]), 'holes', centre(L[1]), centre(L[2]), 'vol', await vol());

// 1. hole 1 centre: 12 right / 10 up of the plate's corner 0
await tool('水平距離');
console.log('1 hint', await hint(), 'centres shown', await page.$$eval('.sk-centre', (c) => c.length));
await click(await ptPx(0, 0)); await click(await centrePx(1));
await typeInline(12);
await tool('垂直距離');
await click(await ptPx(0, 0)); await click(await centrePx(1));
await typeInline(10);
await page.keyboard.press('Escape'); await sleep(200);
L = await loops();
console.log('1 hole1 centre', centre(L[1]), 'want', [L[0][0][0] + 12, L[0][0][1] + 10], 'round', sides(L[1]), 'r', (await shape()).loops[1].map((p) => p[2]));

// 2. hole 2 mirrors hole 1 left–right (centre to centre)
await tool('左右對稱');
await click(await centrePx(1)); await click(await centrePx(2)); await settle();
await page.keyboard.press('Escape'); await sleep(200);
L = await loops();
console.log('2 hole2 centre', centre(L[2]), 'mirror of', centre(L[1]), 'round', sides(L[2]), 'warn:', await warn());

// 3. plate's corner 0 & corner 1 symmetric → plate centred on the Y axis (holes follow)
await tool('左右對稱');
await click(await ptPx(0, 0)); await click(await ptPx(0, 1)); await settle();
await page.keyboard.press('Escape'); await sleep(200);
L = await loops();
console.log('3 plate', JSON.stringify(L[0]), 'centre x', centre(L[0])[0], 'hole1', centre(L[1]), 'hole2', centre(L[2]), 'warn:', await warn());

// 4. put the plate's centre on the X axis (same centre twice)
await tool('上下對稱');
console.log('4 hint', await hint());
await click(await centrePx(0)); await click(await centrePx(0)); await settle();
await page.keyboard.press('Escape'); await sleep(200);
L = await loops();
console.log('4 plate centre', centre(L[0]), 'want [0,0]; holes', centre(L[1]), centre(L[2]), 'vol', await vol());
await clickText('.sketch-loops .tree-main', '輪廓 1（4 點）'); await sleep(200);
console.log('  list', await items());
await (await page.$('.stage')).screenshot({ path: `${out}/centre-1.png` });

// 5. dragging a plate corner: everything symmetric stays, holes keep their offsets
let [x, y] = await ptPx(0, 2);
await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 15, y - 10, { steps: 5 }); await page.mouse.up(); await settle();
L = await loops();
console.log('5 drag corner → plate', JSON.stringify(L[0]), 'centre', centre(L[0]), 'holes', centre(L[1]), centre(L[2]), 'warn:', await warn());

// 6. delete hole 1 → constraints on it go, hole 2's refs renumber
await clickText('.sketch-loops li:nth-child(2) button.link', '刪'); await settle();
const ds = (await shape()).dims;
console.log('6 after deleting hole 1:', JSON.stringify(ds.map((d) => [d.kind ?? 'len', d.a?.loop, d.a?.pt, d.b?.loop, d.b?.pt])), 'loops', (await shape()).loops.length);
await page.keyboard.press('Enter'); await settle();
await page.reload({ waitUntil: 'networkidle0' }); await settle(1500);
console.log('  reload dims', (await shape()).dims.length, 'vol', await vol());
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
