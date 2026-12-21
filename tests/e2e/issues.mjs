import puppeteer from 'puppeteer-core';
import path from 'node:path';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (ms = 900) => { await sleep(ms); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(300); };
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => {
  const b = (id, name, op, shape, pos, color = '#4f8fd8') => ({ id, name, op, color, hidden: false, shape, pos, rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none' });
  localStorage.setItem('p3d:studio', JSON.stringify({ version: 1, bodies: [
    b('p', '底板', 'add', { kind: 'box', w: 40, d: 20, h: 2.4, r: 0 }, [0, 0, 0], '#2f3b52'),
    b('h', '吊孔', 'cut', { kind: 'cylinder', d: 4, h: 10, sides: 48 }, [17.2, 0, -1]),
    b('t', 'Sunday', 'add', { kind: 'text', text: 'Sunday', size: 4, depth: 0.8 }, [-3, 0, 2.4], '#f2c14e'),
  ], vars: [] }));
});
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-tree li', { timeout: 60000 }); await settle(1500);
await page.waitForSelector('.issue-list button', { timeout: 30000 }).catch(() => {});
const items = await page.$$eval('.issue-list button', (bs) => bs.map((b) => `${b.dataset.kind}|${b.innerText.replace(/\s+/g, ' ')}`));
console.log(items.join('\n'));
const checks = await page.$$eval('.print .check', (ls) => ls.map((l) => l.innerText.replace(/\s+/g, ' ')));
console.log(checks.join('\n'));
ok('ring issue on the plate', items.some((t) => t.startsWith('ring|底板') && /孔邊只剩 0\.[78]/.test(t)));
ok('narrow strokes on the text', items.some((t) => t.startsWith('narrow|Sunday')));
ok('ring check line', checks.some((c) => /個孔離邊緣不到 1.5 mm/.test(c)));
const cam = () => page.evaluate(() => document.querySelector('canvas').toDataURL().length);
const before = await cam();
await page.evaluate(() => [...document.querySelectorAll('.issue-list button')].find((b) => b.dataset.kind === 'ring').click()); await sleep(800);
ok('ring click selects the plate', (await page.$eval('.studio-tree li.active .tree-name', (e) => e.innerText)) === '底板');
await page.screenshot({ path: path.join(out, 'issue-ring.png') });
await page.evaluate(() => [...document.querySelectorAll('.issue-list button')].find((b) => b.dataset.kind === 'narrow').click()); await sleep(800);
ok('narrow click selects the text', (await page.$eval('.studio-tree li.active .tree-name', (e) => e.innerText)) === 'Sunday');
await page.screenshot({ path: path.join(out, 'issue-narrow.png') });
ok('view changed', (await cam()) !== before);
// Raise the limit: ring gone.
await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('p3d:print') || '{}'); localStorage.setItem('p3d:print', JSON.stringify({ ...p, minRing: 0.5 })); });
await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('.studio-tree li'); await settle(2500);
ok('no ring with 0.5 mm limit', !(await page.$$eval('.issue-list button', (bs) => bs.some((b) => b.dataset.kind === 'ring'))));
await page.evaluate(() => localStorage.removeItem('p3d:print'));
// Template editor: list shows, click works.
await page.goto('http://localhost:3123/t/name-tag', { waitUntil: 'networkidle0' }); await sleep(4000);
const tItems = await page.$$eval('.issue-list button', (bs) => bs.map((b) => b.innerText.replace(/\s+/g, ' ')));
console.log('name-tag items:', tItems.slice(0, 5).join(' / '), `(${tItems.length})`);
if (tItems.length) { await page.click('[data-pane-tab="check"]'); await sleep(300); await page.click('.issue-list button'); await sleep(800); }
await page.screenshot({ path: path.join(out, 'issue-template.png') });
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
