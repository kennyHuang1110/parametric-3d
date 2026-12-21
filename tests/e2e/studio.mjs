import puppeteer from 'puppeteer-core';
import path from 'node:path';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1280, height: 860 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hud = () => page.evaluate(() => { const t = (s) => document.querySelector(s)?.innerText.replace(/\n+/g, ' ') ?? '-'; return `${t('.hud dl')} | ${t('.stage .banner')} | tree: ${[...document.querySelectorAll('.studio-tree li')].map((l) => l.innerText.replace(/\n/g, ' ')).join(' / ')}`; });
const settle = async (ms = 1500) => { await sleep(ms); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(300); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const setNum = (labelText, value) => page.evaluate((labelText, value) => {
  const f = [...document.querySelectorAll('.studio-inspector .field')].find((x) => x.querySelector('label')?.innerText.trim() === labelText);
  if (!f) throw new Error('no field ' + labelText);
  const i = f.querySelector('.num input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(i, String(value)); i.dispatchEvent(new Event('input', { bubbles: true }));
  i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}, labelText, value);
await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
// 1. plate 60x40x6 with rounded corners
await clickText('.studio-add-grid button', '方塊'); await settle();
await setNum('寬（X）', 60); await setNum('深（Y）', 40); await setNum('高（Z）', 6); await setNum('直角圓角', 5); await settle();
console.log('1 plate:', await hud());
// 2. cylinder cut, 4 holes via linear pattern
await clickText('.studio-add-grid button', '圓柱'); await settle();
await clickText('.segmented button', '挖掉');
await setNum('直徑', 5); await setNum('高', 10); await setNum('X', -22); await setNum('Y', -12); await setNum('Z', -2);
await page.evaluate(() => { const sel = [...document.querySelectorAll('.studio-inspector select')].find((s) => [...s.options].some((o) => o.value === 'linear')); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(sel, 'linear'); sel.dispatchEvent(new Event('change', { bubbles: true })); });
await settle(500);
await setNum('數量', 2); await setNum('每份間隔 X', 44); await page.evaluate(() => {}); await settle();
await page.evaluate(() => { const sel = [...document.querySelectorAll('.studio-inspector select')].find((s) => [...s.options].some((o) => o.value === 'y')); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(sel, 'y'); sel.dispatchEvent(new Event('change', { bubbles: true })); });
await settle();
console.log('2 holes:', await hud());
// 3. text on top
await clickText('.studio-add-grid button', '文字'); await settle();
await setNum('Z', 6); await settle();
console.log('3 text:', await hud());
// 4. template body
await page.select('.studio-add select', 'name-tag'); await settle(2500);
await setNum('X', 80); await settle();
console.log('4 template:', await hud());
// 5. undo twice, redo once (keyboard)
await page.click('.stage canvas', { offset: { x: 5, y: 5 } }).catch(() => {});
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await settle();
console.log('5 after 2x undo:', await hud());
await page.keyboard.down('Control'); await page.keyboard.press('y'); await page.keyboard.up('Control'); await settle();
console.log('5 after redo:', await hud());
await clickText('.gizmo-bar button', '看全部'); await settle(800);
await (await page.$('.stage')).screenshot({ path: `${out}/studio-1.png` });
// 6. select the plate by clicking the tree, check gizmo, then try a drag on the gizmo centre
await clickText('.studio-tree .tree-main', '加 方塊 1').catch(async () => { await page.evaluate(() => [...document.querySelectorAll('.studio-tree .tree-main')][0].click()); });
await settle(800);
await (await page.$('.stage')).screenshot({ path: `${out}/studio-2-selected.png` });
// 7. persistence: reload keeps the project
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-tree li', { timeout: 60000 }); await settle(2500);
console.log('7 after reload:', await hud());
// 8. export buttons produce downloads
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: path.resolve('downloads-studio') });
await clickText('.hud-actions button', '匯出 3MF'); await clickText('.hud-actions button', '匯出 STL'); await clickText('.studio-top-actions button', '下載專案檔（.p3d.json）'); await sleep(2000);
const fs = await import('node:fs');
console.log('8 downloads:', fs.readdirSync('downloads-studio').map((f) => f + ':' + fs.statSync(path.join('downloads-studio', f)).size).join(', '));
console.log('--- errors ---\n' + (logs.join('\n') || '(none)'));
await browser.close();
