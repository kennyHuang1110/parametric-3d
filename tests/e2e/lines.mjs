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
const edgePx = async (l, i, n) => { const a = await ptPx(l, i), b = await ptPx(l, (i + 1) % n); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
const centrePx = (k) => page.evaluate((k) => { const c = document.querySelectorAll('.sk-centre')[k].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; }, k);
const tool = (label) => clickText('.sketch-tools button', label);
const click = async ([x, y]) => { await page.mouse.click(x, y); await sleep(250); };
const esc = async () => { await page.keyboard.press('Escape'); await sleep(200); };
const centre = (L) => { const xs = L.map((p) => p[0]), ys = L.map((p) => p[1]); return [+((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(2), +((Math.min(...ys) + Math.max(...ys)) / 2).toFixed(2)]; };
const width = (L) => +(Math.max(...L.map((p) => p[0])) - Math.min(...L.map((p) => p[0]))).toFixed(2);
const lineDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; return +((dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / Math.hypot(dx, dy)).toFixed(2); };
const items = () => page.evaluate(() => [...document.querySelectorAll('.sketch-dims li')].map((li) => li.querySelector('.sk-dim-name').innerText + (li.querySelector('input') ? ' =' + li.querySelector('input').value : '')));

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '草圖'); await settle();
for (const [txt, v] of [['30', 60], ['20', 40]]) {
  await page.evaluate((txt) => [...document.querySelectorAll('.sk-len')].find((t) => t.textContent === txt).dispatchEvent(new MouseEvent('click', { bubbles: true })), txt);
  await typeInline(v);
}
await clickText('.sketch-presets button', '圓'); await settle();
let L = await loops();
console.log('0 plate', JSON.stringify(L[0]), 'hole', centre(L[1]), 'vol', await vol());

// 1. hole tangent to the bottom edge, then to the left edge → sits in the corner
await tool('相切');
console.log('1 hint', await hint());
await click(await centrePx(1));
console.log('  hint', await hint());
await click(await edgePx(0, 0, 4)); await settle();
await click(await centrePx(1)); await click(await edgePx(0, 3, 4)); await settle();
await esc();
L = await loops();
console.log('1 hole centre', centre(L[1]), 'want', [L[0][0][0] + 10, L[0][0][1] + 10], 'still d20', width(L[1]), 'warn:', await warn());

// 2. a second hole tangent to the first (outside)
await clickText('.sketch-presets button', '圓'); await settle();
await tool('相切');
await click(await centrePx(2)); await click(await centrePx(1)); await settle();
await esc();
L = await loops();
let c1 = centre(L[1]), c2 = centre(L[2]);
console.log('2 centres', c1, c2, 'distance', +Math.hypot(c2[0] - c1[0], c2[1] - c1[1]).toFixed(2), 'want 20', 'warn:', await warn());

// 3. slant the plate's right side (corner 1 → 70°)
await clickText('.sketch-loops .tree-main', '輪廓 1（4 點）'); await sleep(200);
await click(await ptPx(0, 1));
await page.evaluate(() => [...document.querySelectorAll('.sk-len')].find((t) => t.textContent.startsWith('∠')).dispatchEvent(new MouseEvent('click', { bubbles: true })));
await typeInline(70);
await esc();
L = await loops();
console.log('3 plate', JSON.stringify(L[0]), 'warn:', await warn());

// 4. a third hole 8 mm from the slanted edge (point-to-edge distance)
await clickText('.sketch-presets button', '圓'); await settle();
await tool('點到邊');
await click(await centrePx(3)); await click(await edgePx(0, 1, 4));
await typeInline(8);
await esc();
L = await loops();
console.log('4 hole3 centre', centre(L[3]), 'to slanted edge', lineDist(centre(L[3]), L[0][1], L[0][2]), 'want ±8', 'warn:', await warn());

// 5. hole 2's centre onto the slanted edge's line (mirror with itself), still tangent to hole 1
await tool('對邊對稱');
console.log('5 hint', await hint());
await click(await edgePx(0, 0, 4)); await click(await centrePx(2)); await click(await centrePx(2)); await settle();
await esc();
L = await loops();
c1 = centre(L[1]); c2 = centre(L[2]);
console.log('5 hole2 on bottom line', lineDist(c2, L[0][0], L[0][1]), c2, 'tangent still', +Math.hypot(c2[0] - c1[0], c2[1] - c1[1]).toFixed(2), 'warn:', await warn());

// 6. mirror hole 3 across the plate's top edge into a hole 4
await clickText('.sketch-presets button', '圓'); await settle();
await tool('對邊對稱');
await click(await edgePx(0, 2, 4)); await click(await centrePx(3)); await click(await centrePx(4)); await settle();
await esc();
L = await loops();
console.log('6 hole3', centre(L[3]), 'hole4', centre(L[4]), 'top y', L[0][2][1], 'mirror ok', Math.abs(centre(L[3])[1] + centre(L[4])[1] - 2 * L[0][2][1]) < 0.05 && Math.abs(centre(L[3])[0] - centre(L[4])[0]) < 0.05, 'warn:', await warn());
await clickText('.sketch-loops .tree-main', '輪廓 1（4 點）'); await sleep(200);
console.log('  list', await items());
await (await page.$('.stage')).screenshot({ path: `${out}/lines-1.png` });

// 7. not a circle → refused with a hint
await tool('相切');
await click(await edgePx(0, 0, 4));
console.log('7 tangent on plate edge first:', await warn());
await esc();

// 8. drag the plate's top-left corner: tangents and distances hold
const [x, y] = await ptPx(0, 3);
await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 10, y - 15, { steps: 5 }); await page.mouse.up(); await settle();
L = await loops();
c1 = centre(L[1]); c2 = centre(L[2]);
console.log('8 after drag: hole1 to bottom', +(c1[1] - L[0][0][1]).toFixed(2), 'hole1–2', +Math.hypot(c2[0] - c1[0], c2[1] - c1[1]).toFixed(2), 'hole3 to slant', lineDist(centre(L[3]), L[0][1], L[0][2]), 'warn:', await warn());

// 9. undo, reload
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await settle();
const kinds = (await shape()).dims.map((d) => d.kind ?? 'len');
await page.keyboard.press('Enter'); await settle();
await page.reload({ waitUntil: 'networkidle0' }); await settle(1500);
console.log('9 kinds', JSON.stringify(kinds), 'after reload', (await shape()).dims.length, 'vol', await vol());
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
