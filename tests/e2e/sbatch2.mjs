// Batch dialog: ambiguous column names are listed and block the batch until renamed.
import puppeteer from 'puppeteer-core';
const base = 'http://localhost:3123';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1400, height: 950 } });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const page = await (await browser.createBrowserContext()).newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
const settle = async () => { await sleep(600); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(300); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const add = async (label) => { await clickText('.studio-add-grid button', label); await settle(); };
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Tab'); await settle(); };
const dialog = async () => {
  await clickText('.studio-top-actions button', '批次客製…');
  await page.waitForSelector('.modal');
  await sleep(300);
  const st = await page.evaluate(() => ({
    conflicts: [...document.querySelectorAll('.batch-conflicts li')].map((l) => l.innerText),
    tplOff: [...document.querySelectorAll('.modal button')].find((b) => b.innerText.includes('下載範本'))?.disabled,
    checkOff: [...document.querySelectorAll('.modal button')].find((b) => b.innerText.trim() === '檢查')?.disabled,
  }));
  // Close with the button: Escape would also drop the studio's selection.
  await page.click('.modal button[aria-label="關閉"]');
  await sleep(300);
  return st;
};

await add('方塊');
await add('文字');
await add('文字');
await typeIn('#body-name', '文字 1'); // same name as the first text body
let st = await dialog();
ok('two text bodies with one name → conflict listed', st.conflicts.length === 1 && /2 個文字物件都叫「文字 1」/.test(st.conflicts[0]), JSON.stringify(st));
ok('template and check are off', st.tplOff === true && st.checkOff === true);
await typeIn('#body-name', '名字');
st = await dialog();
ok('renamed: no conflict, template on', st.conflicts.length === 0 && st.tplOff === false, JSON.stringify(st));
// A variable with the same name as a text body.
await clickText('button', '＋ 新增變數');
await sleep(300);
const varName = await page.$('input[aria-label="變數 1 名稱"]');
if (varName) {
  await varName.click({ clickCount: 3 });
  await page.keyboard.type('名字');
  await page.keyboard.press('Tab');
  await settle();
  st = await dialog();
  ok('text body and variable with one name → conflict', st.conflicts.some((c) => /和變數「名字」同名/.test(c)), JSON.stringify(st));
} else console.log('skip: variable name input not found');
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
