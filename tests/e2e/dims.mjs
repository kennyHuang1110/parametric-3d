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
const pts = async () => { await sleep(600); const s = await shape(); return { p: JSON.stringify(s.loops[0].map((p) => p.slice(0, 2))), r: s.loops[0].map((p) => p[2]).join(','), dims: JSON.stringify(s.dims.map((d) => [d.edge, d.len])) }; };
const vol = () => page.evaluate(() => document.querySelector('.hud dl')?.innerText.match(/體積\s*([\d.]+)/)?.[1]);
const warn = () => page.evaluate(() => document.querySelector('.sketch-warn')?.innerText ?? '');
const labels = () => page.evaluate(() => [...document.querySelectorAll('.sk-len')].map((t) => t.textContent));
const selectAll = async () => { await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); };
/** Click the length label whose text is `txt`, type `v`, press Enter. */
const typeLen = async (txt, v) => {
  const handles = await page.$$('.sk-len');
  for (const h of handles) if ((await h.evaluate((t) => t.textContent)) === txt) { await h.click(); break; }
  await page.waitForSelector('.sk-inline', { timeout: 3000 });
  await selectAll();
  await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle();
};
const ptPx = (i) => page.evaluate((i) => { const c = document.querySelectorAll('.sk-loop.active .sk-pt')[i].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; }, i);

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '草圖'); await settle();
console.log('0 labels', await labels(), await pts(), 'vol', await vol());

await typeLen('30', 40);
console.log('1 width→40', await labels(), await pts(), 'vol', await vol());
await typeLen('20', 35);
console.log('2 height→35', await labels(), await pts(), 'vol', await vol(), 'want 14.0');
await (await page.$('.stage')).screenshot({ path: `${out}/dims-1.png` });

// 3. drag corner 2: lengths should hold
let [x, y] = await ptPx(2);
await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y - 10, { steps: 4 }); await page.mouse.move(x + 40, y - 20, { steps: 4 }); await page.mouse.up(); await settle();
console.log('3 drag corner', await pts(), 'warn:', await warn(), 'vol', await vol());

// 4. conflicting: top edge (unlocked 40) → 50
await typeLen('40', 50);
console.log('4 conflict warn:', await warn(), await pts());

// 5. edit a locked dim from the side list
await page.click('.sketch-dims input', { clickCount: 3 }); await page.keyboard.type('25'); await page.keyboard.press('Enter'); await settle();
console.log('5 side list width→25', await pts(), 'vol', await vol());

// 6. radius via label: select point 0 then click R…
[x, y] = await ptPx(0);
await page.mouse.click(x, y); await sleep(300);
await (await page.$('.sk-r')).click(); await page.waitForSelector('.sk-inline');
await selectAll(); await page.keyboard.type('5'); await page.keyboard.press('Enter'); await settle();
console.log('6 radius', await pts());

// 7. Alt-drag breaks dims → released with a warning
[x, y] = await ptPx(1);
await page.keyboard.down('Alt'); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 30, y + 15, { steps: 5 }); await page.mouse.up(); await page.keyboard.up('Alt'); await settle();
console.log('7 alt drag', await pts(), 'warn:', await warn());

// 8. undo brings the dims back
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await settle();
console.log('8 undo', await pts());

// 9. insert a point on the closing edge (3→0): its dim goes, others stay
const before = (await shape()).dims;
const mid = await page.evaluate(() => { const a = document.querySelectorAll('.sk-loop.active .sk-pt'); const p = a[3].getBoundingClientRect(), q = a[0].getBoundingClientRect(); return [(p.x + q.x) / 2 + 6, (p.y + q.y) / 2 + 6]; });
await page.mouse.click(mid[0], mid[1]); await settle();
console.log('9 insert on edge 4: dims', JSON.stringify(before.map((d) => [d.edge, d.len])), '→', (await pts()).dims, 'points', (await shape()).loops[0].length);
await (await page.$('.stage')).screenshot({ path: `${out}/dims-2.png` });
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
