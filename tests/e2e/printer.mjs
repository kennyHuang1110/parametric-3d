// The printer picked on the template page is the one the studio uses (bed,
// over-bed check), and the other way round; a saved id that no longer exists
// falls back to the default with a note.
import puppeteer from 'puppeteer-core';
const base = 'http://localhost:3123';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1400, height: 950 } });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const SEL = 'header.topbar label.printer select';
const settle = async () => { await sleep(600); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(300); };
const banner = () => page.evaluate(() => [...document.querySelectorAll('.banner-warn')].map((b) => b.innerText).join(' | '));

// Template page: pick the small printer.
await page.goto(base + '/t/storage-box', { waitUntil: 'networkidle0' });
await page.waitForSelector(SEL, { timeout: 60000 });
ok('template page defaults to the first printer', (await page.$eval(SEL, (s) => s.value)) === 'bambu-a2l');
await page.select(SEL, 'generic-180');
await sleep(300);
ok('template page saved the choice', (await page.evaluate(() => localStorage.getItem('p3d:printer'))) === '"generic-180"');

// Studio: same printer, and the bed check uses it.
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
ok('studio shows the printer picked on the template page', (await page.$eval(SEL, (s) => s.value)) === 'generic-180', await page.$eval(SEL, (s) => s.value));
await page.evaluate(() => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === '方塊').click());
await settle();
await page.click('input[aria-label="寬（X）數值"]', { clickCount: 3 });
await page.keyboard.type('200');
await page.keyboard.press('Enter');
await settle();
ok('200 mm box is over the 180 bed', (await banner()).includes('超出 通用 180'), await banner());
await page.select(SEL, 'bambu-a2l');
await settle();
ok('switching to the A2L clears the warning', !(await banner()).includes('超出'), await banner());
ok('studio saved the choice', (await page.evaluate(() => localStorage.getItem('p3d:printer'))) === '"bambu-a2l"');

// Back on the template page the studio's choice shows.
await page.goto(base + '/t/storage-box', { waitUntil: 'networkidle0' });
await page.waitForSelector(SEL, { timeout: 60000 });
await sleep(500);
ok('template page shows the printer picked in the studio', (await page.$eval(SEL, (s) => s.value)) === 'bambu-a2l', await page.$eval(SEL, (s) => s.value));

// A saved id that is gone from the config: default, with a note.
await page.evaluate(() => localStorage.setItem('p3d:printer', JSON.stringify('printer-that-was-removed')));
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await sleep(500);
const msg = await page.evaluate(() => document.querySelector('.file-msg')?.innerText ?? '');
ok('unknown saved printer falls back to the default', (await page.$eval(SEL, (s) => s.value)) === 'bambu-a2l');
ok('… and says so', msg.includes('找不到上次選的印表機'), msg);
await page.goto(base + '/t/storage-box', { waitUntil: 'networkidle0' });
await page.waitForSelector(SEL, { timeout: 60000 });
await sleep(500);
ok('template page also falls back', (await page.$eval(SEL, (s) => s.value)) === 'bambu-a2l');
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
