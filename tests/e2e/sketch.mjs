import puppeteer from 'puppeteer-core';
import path from 'node:path';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 900 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hud = () => page.evaluate(() => { const t = (s) => document.querySelector(s)?.innerText.replace(/\n+/g, ' ') ?? '-'; return `${t('.hud dl')} | ${t('.stage .banner')} | tree: ${[...document.querySelectorAll('.studio-tree > ol > li')].map((l) => l.querySelector('.tree-main').innerText.replace(/\n/g, ' ')).join(' / ')}`; });
const settle = async (ms = 1200) => { await sleep(ms); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const setNum = (labelText, value) => page.evaluate((labelText, value) => {
  const f = [...document.querySelectorAll('.studio-inspector .field')].find((x) => x.querySelector('label')?.innerText.trim() === labelText);
  if (!f) throw new Error('no field ' + labelText);
  const i = f.querySelector('.num input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(i, String(value)); i.dispatchEvent(new Event('input', { bubbles: true }));
  i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}, labelText, value);
const setSelect = (value) => page.evaluate((value) => { const sel = [...document.querySelectorAll('.studio-inspector select')].find((s) => [...s.options].some((o) => o.value === value)); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(sel, value); sel.dispatchEvent(new Event('change', { bubbles: true })); }, value);
const sk = () => page.evaluate(() => ({ loops: [...document.querySelectorAll('.sketch-loops li')].map((l) => l.innerText.replace(/\n/g, ' ')), refs: document.querySelectorAll('.sk-ref').length, pts: document.querySelectorAll('.sk-pt').length, open: !!document.querySelector('.sketch-editor') }));

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });

// 1. box 60x40x10
await clickText('.studio-add-grid button', '方塊'); await settle();
await setNum('寬（X）', 60); await setNum('深（Y）', 40); await setNum('高（Z）', 10); await settle();
await clickText('.gizmo-bar button', '看全部'); await settle(800);
console.log('1 box:', await hud());

// 2. sketch on the top face
await clickText('.gizmo-bar button', '在面上畫草圖'); await sleep(300);
console.log('2 picking hint:', await page.evaluate(() => document.querySelector('.pick-hint')?.innerText));
const v = await (await page.$('.studio-view')).boundingBox();
await page.mouse.click(v.x + v.width / 2, v.y + v.height / 2); await settle();
console.log('2 after pick:', await hud(), JSON.stringify(await sk()));
console.log('   place:', await page.evaluate(() => ['X', 'Y', 'Z', '繞 X 轉', '繞 Y 轉', '繞 Z 轉'].map((l) => [...document.querySelectorAll('.studio-inspector .field')].find((x) => x.querySelector('label')?.innerText.trim() === l)?.querySelector('input').value).join(',')));
await (await page.$('.stage')).screenshot({ path: `${out}/sketch-1-open.png` });

// 3. swap the square for a circle, cut 4 mm down
await clickText('.sketch-presets button', '圓'); await sleep(300);
await page.evaluate(() => [...document.querySelectorAll('.sketch-loops li')][0].querySelector('.danger').click()); await sleep(300);
await clickText('.studio-inspector .segmented button', '挖掉');
await setSelect('down'); await setNum('高度', 4); await settle();
console.log('3 pocket:', await hud(), JSON.stringify(await sk()), 'want vol', ((24000 - Math.PI * 100 * 4) / 1000).toFixed(1));

// 4. click on paper adds a point, drag a point, delete it
const paper = await (await page.$('.sketch-paper svg')).boundingBox();
const before = (await sk()).pts;
await page.mouse.click(paper.x + 40, paper.y + 40); await sleep(500);
const afterAdd = (await sk()).pts;
// drag the selected (just added) point 60px right
await page.mouse.move(paper.x + 40, paper.y + 40); await page.mouse.down(); await page.mouse.move(paper.x + 70, paper.y + 40, { steps: 5 }); await page.mouse.move(paper.x + 100, paper.y + 40, { steps: 5 }); await page.mouse.up(); await sleep(500);
const sel = await page.evaluate(() => [...document.querySelectorAll('.sketch-xyr input')].map((i) => i.value).join(','));
await page.keyboard.press('Delete'); await sleep(500);
console.log('4 pts', before, '-> add', afterAdd, '-> after delete', (await sk()).pts, 'dragged point x,y,r', sel);
// set the corner radius via the field on a point of the circle → still fine
await settle();
console.log('4 after edits:', await hud());

// 5. close with 完成, check undo keeps editor consistent
await clickText('.sketch-side button', '完成'); await settle();
console.log('5 closed:', JSON.stringify(await sk()), await hud());
await (await page.$('.stage')).screenshot({ path: `${out}/sketch-2-pocket.png` });

// 6. new sketch from the add menu: hexagon, revolve vs extrude with twist
await clickText('.studio-add-grid button', '草圖'); await settle();
console.log('6 new sketch open:', JSON.stringify(await sk()));
await page.evaluate(() => [...document.querySelectorAll('.sketch-loops li')][0].querySelector('.danger').click()); await sleep(200);
await clickText('.sketch-presets button', '六角形'); await sleep(200);
await setNum('X', 60); await setNum('高度', 30); await setNum('扭轉', 90); await setNum('頂端大小', 60); await settle();
console.log('6 twisted hex:', await hud());
await (await page.$('.stage')).screenshot({ path: `${out}/sketch-3-twist.png` });
await clickText('.sketch-side button', '完成'); await settle();

// 7. revolve: a vase profile drawn by numbers
await clickText('.studio-add-grid button', '草圖'); await settle();
await setSelect('revolve'); await settle();
console.log('7 revolve default:', await hud(), 'axis drawn:', await page.evaluate(() => !!document.querySelector('.sk-axis-rev')));
await (await page.$('.stage')).screenshot({ path: `${out}/sketch-4-revolve.png` });
await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(400);
console.log('7 esc closed:', JSON.stringify(await sk()));
// Delete key with editor closed removes the selected body (normal studio behaviour)
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await settle();
console.log('8 undo (revolve mode off):', await hud());
// 9. reload: sketch persists
await page.reload({ waitUntil: 'networkidle0' }); await settle(2500);
console.log('9 reload:', await hud());
console.log('errors:', logs.length ? logs : 'none');
await browser.close();
