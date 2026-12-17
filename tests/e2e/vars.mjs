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
const vol = () => page.evaluate(() => document.querySelector('.hud dl')?.innerText.match(/體積\s*([\d.]+)/)?.[1]);
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(1200); };
const proj = () => page.evaluate(() => JSON.parse(localStorage.getItem('p3d:studio')));
await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
// two variables
await clickText('.studio-vars button', '＋ 新增變數'); await settle(300);
await clickText('.studio-vars button', '＋ 新增變數'); await settle(300);
await typeIn('input[aria-label="變數 1 名稱"]', '寬');
await typeIn('input[aria-label="寬 的值或公式"]', '60');
await typeIn('input[aria-label="變數 2 名稱"]', '壁厚');
await typeIn('input[aria-label="壁厚 的值或公式"]', '2');
console.log('vars', await page.$$eval('.var-val', (e) => e.map((x) => x.textContent)));
await clickText('.studio-add-grid button', '方塊'); await settle();
await typeIn('input[aria-label="寬（X）數值"]', '寬');
await typeIn('input[aria-label="深（Y）數值"]', '寬/2');
await typeIn('input[aria-label="抽殼壁厚數值"]', '壁厚');
let p = await proj();
console.log('box', JSON.stringify(p.bodies[0].shape), 'exprs', JSON.stringify(p.bodies[0].exprs), 'shell', p.bodies[0].finish.shell, 'vol', await vol());
console.log('note:', await page.$$eval('.formula-note', (e) => e.map((x) => x.textContent)));
// change the variable → box follows
await typeIn('input[aria-label="寬 的值或公式"]', '80');
p = await proj();
console.log('after 寬=80', p.bodies[0].shape.w, p.bodies[0].shape.d, 'vol', await vol());
// bad formula in field
await typeIn('input[aria-label="高（Z）數值"]', '高度+1');
console.log('bad field err:', await page.$$eval('.error-text', (e) => e.map((x) => x.textContent)));
// variable referencing variable, rename
await clickText('.studio-vars button', '＋ 新增變數'); await settle(300);
await typeIn('input[aria-label="變數 3 名稱"]', '內寬');
await typeIn('input[aria-label="內寬 的值或公式"]', '寬-2*壁厚');
console.log('vars2', await page.$$eval('.var-val', (e) => e.map((x) => x.textContent)));
await typeIn('input[aria-label="變數 1 名稱"]', 'W');
p = await proj();
console.log('renamed', JSON.stringify(p.vars), JSON.stringify(p.bodies[0].exprs));
// manual number unbinds
await typeIn('input[aria-label="深（Y）數值"]', '25');
p = await proj();
console.log('unbound d', p.bodies[0].shape.d, JSON.stringify(p.bodies[0].exprs));
// sketch with formula dimension
await clickText('.studio-add-grid button', '草圖'); await settle();
const lab = await page.evaluate(() => { const t = [...document.querySelectorAll('.sk-len, .sk-dim, text')].find((x) => /^30(\.0+)?$/.test(x.textContent.trim())); if (!t) return null; t.dispatchEvent(new MouseEvent('click', { bubbles: true })); return t.textContent; });
console.log('clicked len label', lab);
await page.waitForSelector('.sk-inline', { timeout: 3000 });
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
await page.keyboard.type('內寬'); await page.keyboard.press('Enter'); await settle();
p = await proj();
let sk = p.bodies.at(-1).shape;
console.log('sketch dim', JSON.stringify(sk.dims), 'width', Math.abs(sk.loops[0][1][0] - sk.loops[0][0][0]));
await page.keyboard.press('Escape'); await settle();
await typeIn('input[aria-label="壁厚 的值或公式"]', '5');
p = await proj();
sk = p.bodies.at(-1).shape;
console.log('after 壁厚=5 sketch width', Math.abs(sk.loops[0][1][0] - sk.loops[0][0][0]), 'dims', JSON.stringify(sk.dims), 'box shell', p.bodies[0].finish.shell);
// delete used var asks first
await page.evaluate(() => [...document.querySelectorAll('.var-list li')][1].querySelector('button').click()); await settle(300);
console.log('confirm text', await page.evaluate(() => [...document.querySelectorAll('.var-list li')][1]?.querySelector('button')?.textContent));
await page.screenshot({ path: path.join(out, 'vars.png') });
// undo restores
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await settle();
p = await proj();
console.log('undo → 壁厚', JSON.stringify(p.vars));
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
