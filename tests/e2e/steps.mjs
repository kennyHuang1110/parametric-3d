import puppeteer from 'puppeteer-core';
import path from 'node:path';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 900 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (ms = 900) => { await sleep(ms); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(300); };
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
// Plate, a hole that misses, a box that fills nothing; via a project file.
await page.evaluate(() => {
  const b = (id, name, op, shape, pos) => ({ id, name, op, color: '#4f8fd8', hidden: false, shape, pos, rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none' });
  localStorage.setItem('p3d:studio', JSON.stringify({ version: 1, bodies: [
    b('a', '板', 'add', { kind: 'box', w: 40, d: 20, h: 3, r: 0 }, [0, 0, 0]),
    b('h', '吊孔', 'cut', { kind: 'cylinder', d: 4, h: 10, sides: 32 }, [60, 0, -1]),
    b('c', '蓋', 'add', { kind: 'box', w: 6, d: 6, h: 6, r: 0 }, [0, 0, 0]),
  ], vars: [] }));
});
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-tree li', { timeout: 60000 }); await settle(1500);
const rows = () => page.$$eval('.studio-tree > ol > li', (ls) => ls.map((l) => ({ status: l.dataset.status, notes: l.querySelector('.step-notes')?.innerText ?? '', cls: l.className })));
let r = await rows();
ok('miss flagged on hole row', r[1].status === 'warn' && /沒有碰到/.test(r[1].notes), JSON.stringify(r));
ok('plate ok', r[0].status === 'ok');
// Preview up to the plate.
await page.click('button[aria-label="預覽到「板」"]'); await settle();
ok('banner shows partial', (await page.$eval('.banner-step', (e) => e.innerText)).includes('第 1 步'));
r = await rows();
ok('later rows dimmed', r[1].cls.includes('after-step') && r[2].cls.includes('after-step'));
ok('export disabled', await page.$$eval('.hud-actions button', (bs) => bs.every((b) => b.disabled)));
await page.screenshot({ path: path.join(out, 'steps.png') });
await page.evaluate(() => [...document.querySelectorAll('.banner-step button')][0].click()); await settle();
ok('back to all', !(await page.$('.banner-step')));
// Formula error shows on its row.
await page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem('p3d:studio')); p.bodies[2].exprs = { 'shape:w': '不存在 * 2' };
  localStorage.setItem('p3d:studio', JSON.stringify(p));
});
await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('.studio-tree li'); await settle(1500);
r = await rows();
ok('formula error on row', r[2].status === 'error' && /公式/.test(r[2].notes), JSON.stringify(r[2]));
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
