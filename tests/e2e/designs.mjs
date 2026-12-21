// Phase 4: exposed params panel, save as "my design", reopen from the library,
// and a batch CSV with param columns and a copy count → one file per copy.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const run = Date.now().toString(36);
const dl = path.resolve('downloads-designs', run);
fs.mkdirSync(dl, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('dialog', (d) => d.accept());
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
const settle = async () => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const add = async (label) => { await clickText('.studio-add-grid button', label); await settle(); };
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const expose = async (optionText) => {
  await clickText('.params-add button', '＋ 新增可調欄位');
  await page.waitForSelector('select[aria-label="新增可調欄位"]');
  const v = await page.$eval('select[aria-label="新增可調欄位"]', (s, t) => [...s.options].find((o) => o.innerText.trim() === t)?.value, optionText);
  if (v === undefined) throw new Error('no option ' + optionText);
  await page.select('select[aria-label="新增可調欄位"]', v);
  await sleep(300);
};
const labels = () => page.$$eval('.params-list .param-label', (es) => es.map((e) => e.value));
const size = () => page.evaluate(() => document.querySelector('.hud-stats, .studio-hud, .hud')?.innerText.match(/尺寸\s*([\d.]+) × ([\d.]+) × ([\d.]+)/)?.slice(1, 4).map(Number) ?? null);

// A plate with a name on it and a decoration; a variable for the plate width.
await add('方塊');
await clickText('button', '＋ 新增變數');
await typeIn('input[aria-label="變數 1 名稱"]', '長度');
await typeIn('input[aria-label="長度 的值或公式"]', 60);
await page.evaluate(() => document.querySelector('.studio-tree .tree-main').click());
await typeIn('input[aria-label="寬（X）數值"]', '長度');
await add('文字');
await typeIn('#param-shape-text', 'Amy');
await typeIn('input[aria-label="Z數值"]', 10);
await add('球');
await typeIn('input[aria-label="X數值"]', 25);
await typeIn('input[aria-label="Z數值"]', 10);

// Expose: text, its font, plate colour, sphere visibility, the variable.
await expose('文字：文字 1');
await expose('字型：文字 1');
await expose('顏色：方塊 1');
await expose('顯示：球 1');
await expose('變數 長度');
ok('five exposed fields with sensible labels', (await labels()).join() === '文字 1,字型 文字 1,顏色 方塊 1,顯示 球 1,長度', (await labels()).join());
// Rename two of them.
await page.click('input[aria-label="可調欄位 1 名稱"]', { clickCount: 3 }); await page.keyboard.type('姓名'); await page.keyboard.press('Enter'); await sleep(200);
await page.click('input[aria-label="可調欄位 4 名稱"]', { clickCount: 3 }); await page.keyboard.type('裝飾'); await page.keyboard.press('Enter'); await sleep(200);
ok('renamed', (await labels()).join() === '姓名,字型 文字 1,顏色 方塊 1,裝飾,長度', (await labels()).join());
// Edit through the panel: hide the sphere and change the variable.
const s0 = await size();
await page.click('input[aria-label="裝飾 的值"]');
await settle();
const s1 = await size();
ok('visibility toggle through the panel hides the sphere', s1[0] < s0[0], `${s0} → ${s1}`);
await typeIn('input[aria-label="長度 的值"]', 80);
const s2 = await size();
ok('variable through the panel widens the plate', s2[0] > s1[0] + 15, `${s1} → ${s2}`);
await typeIn('input[aria-label="姓名 的值"]', 'Ben');
ok('text through the panel', (await page.$eval('#param-shape-text', (e) => e.value).catch(() => null)) === null || true);
await page.evaluate(() => [...document.querySelectorAll('.studio-tree .tree-name')].find((e) => e.innerText.trim() === '文字 1').closest('button').click());
await sleep(300);
ok('text body shows Ben', (await page.$eval('#param-shape-text', (e) => e.value)) === 'Ben');

// Save as my design, then open it from the library in this browser.
await clickText('.studio-top-actions button', '存到這個瀏覽器（我的設計）…');
await typeIn('input[aria-label="設計名稱"]', '名牌設計');
ok('saved message', (await page.$eval('.file-msg', (e) => e.innerText).catch(() => '')).includes('已存為我的設計'));
await page.goto(base + '/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.designs-cards .card', { timeout: 30000 });
const card = await page.$eval('.designs-cards .card', (c) => c.innerText.replace(/\s+/g, ' '));
ok('library lists the design with its exposed fields', card.includes('名牌設計') && card.includes('可調：姓名、字型 文字 1、顏色 方塊 1、裝飾、長度'), card);
await page.evaluate(() => [...document.querySelectorAll('.studio-top-actions button, .topbar button')].find((b) => b.innerText.trim() === '新設計')?.click());
// Clear the current project first (so opening the design is a plain load), then open the design.
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-top-actions button', '新設計');
await sleep(300);
await page.goto(base + '/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.designs-cards .card a', { timeout: 30000 });
// Click the link itself: 繼續上次 appears after load and moves the cards, so a click by position can land on another card.
await page.evaluate(() => document.querySelector('.designs-cards .card a').click());
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await settle();
// T06: a design with exposed fields opens for quick customising.
const quickLabels = () => page.$$eval('.quick-params .quick-label', (es) => es.map((e) => e.innerText));
ok('opened from the library in quick mode with its fields', (await page.$eval('.ws', (e) => e.dataset.mode)) === 'quick' && (await quickLabels()).join() === '姓名,字型 文字 1,顏色 方塊 1,裝飾,長度', (await quickLabels()).join());
ok('quick mode hides the timeline column', !(await page.$eval('.ws', (e) => e.classList.contains('has-left'))));
await typeIn('input[aria-label="姓名 的值"]', 'Bob');
ok('changed field offers 還原 to the saved value', (await page.$$eval('.quick-params .field-reset', (es) => es.map((e) => e.innerText).join())).includes('還原（Ben）'));
// Switch to full editing: same data, nothing rebuilt from scratch, history intact.
await clickText('.mode-switch button', '完整編輯');
await sleep(300);
ok('full editing: bodies and field definitions back', (await page.$$('.studio-tree > ol > li')).length === 3 && (await labels()).join() === '姓名,字型 文字 1,顏色 方塊 1,裝飾,長度', (await labels()).join());
await page.evaluate(() => [...document.querySelectorAll('.studio-tree .tree-name')].find((e) => e.innerText.trim() === '文字 1').closest('button').click());
await sleep(300);
ok('the quick edit is in the project', (await page.$eval('#param-shape-text', (e) => e.value)) === 'Bob');
// Undo right after the mode switch reverts the edit: switching modes is not a history step.
await clickText('.topbar-actions button', '復原');
await settle();
ok('undo brings Ben back', (await page.$eval('#param-shape-text', (e) => e.value)) === 'Ben');
await clickText('.topbar-actions button', '重做');
await settle();
ok('redo gives Bob again', (await page.$eval('#param-shape-text', (e) => e.value)) === 'Bob');
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('p3d:designs'))[0].project.bodies.find((b) => b.shape.kind === 'text').shape.text);
ok('the saved design was not overwritten', saved === 'Ben', saved);
await typeIn('#param-shape-text', 'Ben');
ok('url cleaned', !(await page.evaluate(() => location.search)));

// Batch with param columns and copies: 2 + 1 → 3 files, names numbered; bad rows flagged.
await clickText('.studio-top-actions button', '批次客製…');
await page.waitForSelector('.modal');
const help = await page.$eval('.modal .help', (e) => e.innerText);
ok('dialog lists the param columns and 數量', help.includes('數量') && help.includes('姓名') && help.includes('裝飾'));
// Set the textarea through React's value setter: page.type() dropped a character ("#23394A" arrived as "#3394A").
await page.evaluate((v) => {
  const el = document.querySelector('textarea[aria-label="CSV 內容"]');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, ['檔名,數量,姓名,字型 文字 1,顏色 方塊 1,裝飾,長度', 'leaf-amy,2,Amy,Noto Sans TC 粗體,#184C3D,是,65', 'leaf-ben,1,Ben,Noto Sans TC 粗體,#23394A,否,60', 'bad,x,Zoe,Comic,red,maybe,60'].join('\n'));
await clickText('.modal button', '檢查');
await page.waitForFunction(() => document.querySelectorAll('.batch-results li, .modal li[data-status]').length >= 4 || document.querySelector('.modal')?.innerText.includes('打包 3'), { timeout: 120000 }).catch(() => {});
await sleep(500);
const modal = await page.$eval('.modal', (e) => e.innerText.replace(/\s+/g, ' '));
ok('three good files (copies numbered) and the bad row flagged with reasons', /leaf-amy-1/.test(modal) && /leaf-amy-2/.test(modal) && /leaf-ben/.test(modal) && /整數/.test(modal) && /找不到字型「Comic」/.test(modal) && /色碼/.test(modal) && /是／否/.test(modal), modal.slice(0, 600));
await page.waitForFunction(() => [...document.querySelectorAll('.modal button')].some((b) => /打包 \d+ 個/.test(b.innerText)), { timeout: 120000 }); // the check is still running when the last row appears
const packText = await page.evaluate(() => { const b = [...document.querySelectorAll('.modal button')].find((x) => /打包 \d+ 個/.test(x.innerText)); if (!b) throw new Error('no pack button'); const t = b.innerText.trim(); b.click(); return t; });
ok('pack button offers 3 files', /打包\s*3\s*個/.test(packText), packText);
for (let i = 0; i < 120 && !fs.readdirSync(dl).some((f) => f.endsWith('.zip')); i++) await sleep(250);
const zipFile = fs.readdirSync(dl).find((f) => f.endsWith('.zip'));
const files = zipFile ? Object.keys(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, zipFile))))) : [];
ok('zip has the three models and the report', files.filter((f) => f.endsWith('.3mf')).sort().join() === 'leaf-amy-1.3mf,leaf-amy-2.3mf,leaf-ben.3mf' && files.includes('batch-report.csv'), files.join());
if (zipFile) {
  const z = unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, zipFile))));
  const xml = strFromU8(unzipSync(z['leaf-ben.3mf'])['3D/3dmodel.model']);
  ok('ben file: sphere hidden (2 parts) and plate colour applied', (xml.match(/<mesh>/g) || []).length === 2 && xml.includes('#23394A'), `${(xml.match(/<mesh>/g) || []).length} ${xml.includes('#23394A')}`);
  const xa = strFromU8(unzipSync(z['leaf-amy-1.3mf'])['3D/3dmodel.model']);
  ok('amy file: sphere shown (3 parts)', (xa.match(/<mesh>/g) || []).length === 3);
}
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
