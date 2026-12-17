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
/** Screen px of point i of loop l (loops in drawing order). */
const ptPx = (l, i) => page.evaluate((l, i) => { const c = document.querySelectorAll('.sk-loop')[l].querySelectorAll('.sk-pt')[i].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; }, l, i);
const edgePx = async (l, i, n) => { const a = await ptPx(l, i), b = await ptPx(l, (i + 1) % n); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
const tool = (label) => clickText('.sketch-tools button', label);
const click = async ([x, y]) => { await page.mouse.click(x, y); await sleep(250); };
const angleAt = (L, i) => { const n = L.length, C = L[i], A = L[(i + n - 1) % n], B = L[(i + 1) % n]; const a = Math.atan2(A[1] - C[1], A[0] - C[0]) - Math.atan2(B[1] - C[1], B[0] - C[0]); let d = (a * 180) / Math.PI; d = ((d % 360) + 360) % 360; return +d.toFixed(2); };
const len = (L, i) => +Math.hypot(L[(i + 1) % L.length][0] - L[i][0], L[(i + 1) % L.length][1] - L[i][1]).toFixed(2);
const items = () => page.evaluate(() => [...document.querySelectorAll('.sketch-dims li')].map((li) => li.querySelector('.sk-dim-name').innerText + (li.querySelector('input') ? ' =' + li.querySelector('input').value : '')));

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '草圖'); await settle();
let L = await loops();
console.log('0 start', JSON.stringify(L), 'vol', await vol());

// 1. equal: bottom edge = right edge → 30×30 square
await tool('等長');
console.log('1 hint', await hint());
await click(await edgePx(0, 0, 4));
console.log('  hint after first', await hint());
await click(await edgePx(0, 1, 4)); await settle();
L = await loops();
console.log('1 equal', JSON.stringify(L[0]), 'edges', [0, 1, 2, 3].map((i) => len(L[0], i)), 'vol', await vol(), 'want 9.0', 'marks', await page.evaluate(() => [...document.querySelectorAll('.sk-mark')].map((t) => t.textContent)));
await page.keyboard.press('Escape'); await sleep(200);
console.log('  tool off after Esc', await hint() === '', await page.evaluate(() => !document.querySelector('.sketch-tools button.on')));

// 2. a round hole, placed 5 mm right / 5 mm up from the outline's corner 0
await clickText('.sketch-presets button', '圓'); await settle();
L = await loops();
console.log('2 hole added at', JSON.stringify(L[1]));
await tool('水平距離');
await click(await ptPx(0, 0)); await click(await ptPx(1, 0));
await typeInline(5);
await tool('垂直距離');
await click(await ptPx(0, 0)); await click(await ptPx(1, 0));
await typeInline(5);
await page.keyboard.press('Escape'); await sleep(200);
L = await loops();
const hole = L[1];
console.log('2 hole', JSON.stringify(hole), 'corner rel', [hole[0][0] - L[0][0][0], hole[0][1] - L[0][0][1]], 'want [5,5]; still 20 square:', [0, 1, 2, 3].map((i) => len(hole, i)), 'vol', await vol(), 'want ~5.86');
console.log('  list', await items());

// 3. distance from the origin to the hole's corner 2 (straight)
await tool('距離');
const o = await page.evaluate(() => { const c = document.querySelector('.sk-origin').getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; });
await click(o); await click(await ptPx(1, 2));
await typeInline(12);
await page.keyboard.press('Escape'); await sleep(200);
L = await loops();
console.log('3 origin→hole pt3 dist', +Math.hypot(L[1][2][0], L[1][2][1]).toFixed(2), 'want 12 | outline moved with it?', JSON.stringify(L[0]), 'hole', JSON.stringify(L[1]));

// 4. angle via the selected corner's ∠ label: outline corner 1 → 75°
await click(await ptPx(0, 1));
const angLabel = await page.$$eval('.sk-len', (ts) => ts.map((t) => t.textContent).filter((s) => s.startsWith('∠')));
console.log('4 angle label shown', angLabel);
await page.evaluate(() => [...document.querySelectorAll('.sk-len')].find((t) => t.textContent.startsWith('∠')).dispatchEvent(new MouseEvent('click', { bubbles: true })));
await typeInline(75);
L = await loops();
console.log('4 angle', angleAt(L[0], 1), 'want 75; edges', [0, 1, 2, 3].map((i) => len(L[0], i)), 'warn:', await warn(), 'vol', await vol());
console.log('  hole still', [0, 1, 2, 3].map((i) => len(L[1], i)), 'rel', [L[1][0][0] - L[0][0][0], L[1][0][1] - L[0][0][1]]);
await page.keyboard.press('Escape'); await sleep(200);
await (await page.$('.stage')).screenshot({ path: `${out}/cons-1.png` });

// 5. conflict: perpendicular bottom & right (now at 75°) with equal + angle → angle lock fights
await tool('互相垂直');
await click(await edgePx(0, 0, 4)); await click(await edgePx(0, 1, 4)); await settle();
console.log('5 perp vs angle 75 warn:', await warn());
await page.keyboard.press('Escape'); await sleep(200);

// 6. edit the angle from the side list (75 → 90), then unlock equal
await clickText('.sketch-loops .tree-main', '輪廓 1（4 點）'); await sleep(200);
console.log('6 list', await items());
const angIdx = (await items()).findIndex((s) => s.includes('的角'));
const inputs = await page.$$('.sketch-dims li');
const inp = await inputs[angIdx].$('input');
await inp.click({ clickCount: 3 }); await page.keyboard.type('90'); await page.keyboard.press('Enter'); await settle();
L = await loops();
console.log('6 angle now', angleAt(L[0], 1), 'square again?', [0, 1, 2, 3].map((i) => len(L[0], i)), [0, 1, 2, 3].map((i) => angleAt(L[0], i)));

// 7. parallel + horizontal on a free quad drawn as a new loop
await clickText('.sketch-presets button', '空白'); await settle(300);
const pr = await page.evaluate(() => { const r = document.querySelector('.sketch-paper svg').getBoundingClientRect(); return [r.x, r.y + r.height - 60]; });
for (const [dx, dy] of [[40, 0], [140, -10], [160, -110], [50, -90]]) await click([pr[0] + dx, pr[1] + dy]);
await settle();
L = await loops();
console.log('7 quad', JSON.stringify(L[2]));
await tool('水平');
await click(await edgePx(2, 0, 4)); await settle();
await page.keyboard.press('Escape');
await tool('平行');
await click(await edgePx(2, 0, 4)); await click(await edgePx(2, 2, 4)); await settle();
await page.keyboard.press('Escape'); await sleep(200);
L = await loops();
const q = L[2];
console.log('7 bottom horizontal', q[0][1] === q[1][1], 'top parallel', Math.abs(q[2][1] - q[3][1]) < 0.02, JSON.stringify(q), 'warn:', await warn());
console.log('  marks', await page.evaluate(() => [...document.querySelectorAll('.sk-mark')].map((t) => t.textContent)));

// 8. drag a quad point: H and ∥ hold
let [x, y] = await ptPx(2, 3);
await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 20, y - 15, { steps: 5 }); await page.mouse.up(); await settle();
L = await loops();
console.log('8 drag keeps', L[2][0][1] === L[2][1][1], Math.abs(L[2][2][1] - L[2][3][1]) < 0.02, JSON.stringify(L[2]));

// 9. unlock from the list, undo, reload persists
const before = (await shape()).dims.length;
await clickText('.sketch-dims li button', '解除'); await settle(300);
const afterUnlock = (await shape()).dims.length;
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await settle();
console.log('9 dims', before, '→ unlock', afterUnlock, '→ undo', (await shape()).dims.length);
await (await page.$('.stage')).screenshot({ path: `${out}/cons-2.png` });
await page.keyboard.press('Enter'); await settle();
await page.reload({ waitUntil: 'networkidle0' }); await settle(1500);
console.log('  after reload kinds', JSON.stringify((await shape()).dims.map((d) => d.kind ?? 'len')), 'vol', await vol());
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
