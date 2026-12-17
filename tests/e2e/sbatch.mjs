// Acceptance: one coaster project, 20 names; rows flagged for text off the edge or a bad formula; good rows packed.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const out = path.resolve('shots');
const dl = path.resolve('downloads-sbatch', Date.now().toString(36));
fs.mkdirSync(dl, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim().startsWith(text)); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => {
  const b = (id, name, op, shape, pos, color, exprs) => ({ id, name, op, color, hidden: false, shape, pos, rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none', exprs });
  localStorage.setItem('p3d:studio', JSON.stringify({ version: 1, bodies: [
    b('c', '杯墊', 'add', { kind: 'cylinder', d: 90, h: 4, sides: 96 }, [0, 0, 0], '#2f3b52', { 'shape:d': '直徑' }),
    b('n', '名字', 'add', { kind: 'text', text: 'Sherry', size: 10, depth: 1 }, [0, 0, 4], '#f2c14e', { 'shape:size': '字級' }),
  ], vars: [{ name: '直徑', expr: '90' }, { name: '字級', expr: '10' }] }));
});
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-tree li', { timeout: 60000 }); await sleep(2500);
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
await clickText('.studio-top-actions button', '批次客製'); await sleep(500);
const names = ['Amy', 'Ben', 'Cleo', 'Dora', 'Evan', 'Fay', 'Gus', 'Hana', 'Ivy', 'Jo', 'Kai', 'Liam', 'Mia', 'Noa', 'Oli', 'Pia', 'Quinn', 'Rex', 'Sue', 'Tom'];
const lines = ['檔名,名字,字級'];
names.forEach((n, i) => {
  if (i === 4) lines.push(`${n},Evangelina Montgomery,`); // runs off the 90 mm coaster
  else if (i === 9) lines.push(`${n},${n},abc*2`); // bad formula
  else if (i === 14) lines.push(`${n},${n},字級*1.2`); // formula referring to the variable itself: a loop
  else lines.push(`${n},${n},`);
});
await page.evaluate((t) => { const ta = document.querySelector('textarea[aria-label="CSV 內容"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(ta, t); ta.dispatchEvent(new Event('input', { bubbles: true })); }, lines.join('\n'));
await sleep(300);
const t0 = Date.now();
await clickText('.modal button', '檢查');
await page.waitForFunction(() => document.querySelectorAll('.batch-results li').length === 20 && !document.querySelector('.batch-progress'), { timeout: 240000 });
console.log(`checked 20 rows in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const rows = await page.$$eval('.batch-results li', (ls) => ls.map((l) => ({ cls: l.className, text: l.innerText.replace(/\s+/g, ' ') })));
rows.filter((r) => r.cls !== 'ok').forEach((r) => console.log(r.cls, r.text));
ok('long name flagged as off the edge', rows[4].cls === 'warn' && rows[4].text.includes('文字超出'), rows[4].text);
ok('bad formula row is an error', rows[9].cls === 'error' && rows[9].text.includes('abc'), rows[9].text);
ok('self-referring formula row is an error', rows[14].cls === 'error', rows[14].text);
ok('other 17 rows ok', rows.filter((r, i) => ![4, 9, 14].includes(i)).every((r) => r.cls === 'ok'));
const summary = await page.$eval('.modal .presets-msg.ok', (e) => e.innerText);
console.log(summary);
await page.screenshot({ path: path.join(out, 'sbatch.png') });
await clickText('.modal button', '打包');
for (let i = 0; i < 80 && !fs.readdirSync(dl).some((f) => f.endsWith('.zip')); i++) await sleep(250);
const zipName = fs.readdirSync(dl).find((f) => f.endsWith('.zip'));
const files = unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, zipName))));
const threemf = Object.keys(files).filter((f) => f.endsWith('.3mf'));
ok('zip has the 17 clean rows + report', threemf.length === 17 && files['batch-report.csv'], `${zipName}: ${threemf.length} 3mf`);
const amy = strFromU8(unzipSync(files['Amy.3mf'])['3D/3dmodel.model']);
ok('each file keeps the two colours', (amy.match(/<object id="\d+" type="model" name="[^"]+" pid/g) || []).length === 2 && amy.includes('#F2C14EFF'));
const report = strFromU8(files['batch-report.csv']);
ok('report lists errors too', report.split('\r\n').filter((l) => l.includes(',error,')).length === 2);
ok('preview project unchanged', (await page.evaluate(() => JSON.parse(localStorage.getItem('p3d:studio')).bodies[1].shape.text)) === 'Sherry');
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
