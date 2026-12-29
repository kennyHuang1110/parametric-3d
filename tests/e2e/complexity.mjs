// 藝術浮雕 phase 3 (AI-06): complexity measures, thin-line warning, trying an optimising mode beside the
// current model, applying it and going back.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { PNG } from 'pngjs';
const base = 'http://localhost:3123';
const dir = path.resolve('downloads-complexity', Date.now().toString(36));
fs.mkdirSync(dir, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.setViewport({ width: 1366, height: 900 });
const settle = async () => { await sleep(700); await page.waitForFunction(() => ['ok', 'warn', 'blocked'].includes(document.querySelector('.print-status')?.dataset.level), { timeout: 90000 }).catch(() => {}); await sleep(500); };
const tab = async (name) => { await page.evaluate((n) => [...document.querySelectorAll('[role="tab"]')].find((b) => b.innerText.includes(n)).click(), name); await sleep(300); };
const panel = () => page.$eval('.complexity', (e) => ({ length: Number(e.dataset.length), islands: Number(e.dataset.islands), thin: Number(e.dataset.thin) }));
const value = (id) => page.$eval(`input[aria-label="${id}數值"]`, (e) => Number(e.value));
const mode = async (id) => { await page.click(`.complexity-modes button[data-mode="${id}"]`); };
const trial = () => page.$('.complexity-trial').then((e) => (e ? page.$eval('.complexity-trial', (t) => ({ mode: t.dataset.mode, changed: Number(t.dataset.changed), rows: Object.fromEntries([...t.querySelectorAll('tbody tr')].map((r) => [r.dataset.key, Number(r.dataset.change)])), patch: t.querySelector('.complexity-patch').innerText, canvases: [...t.querySelectorAll('canvas')].map((c) => c.width) })) : null));

// A noisy picture: soft waves plus fine speckle.
const fixture = path.join(dir, 'noisy.png');
{
  const w = 300, h = 150, png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const g = Math.max(0, Math.min(255, Math.round(255 * (0.5 + 0.3 * Math.sin(x / 17) * Math.cos(y / 13) + (((x * 7919 + y * 104729) % 97) / 97 - 0.5) * 0.5))));
    const i = (y * w + x) * 4;
    png.data[i] = png.data[i + 1] = png.data[i + 2] = g; png.data[i + 3] = 255;
  }
  fs.writeFileSync(fixture, PNG.sync.write(png));
}

await page.goto(`${base}/t/art-relief`, { waitUntil: 'networkidle0' });
await page.waitForSelector('.quick-group');
await settle();
await tab('檢查');
const s0 = await panel();
const shown = await page.$$eval('.complexity-now div', (ds) => ds.map((d) => d.dataset.key).join());
ok('the sample: measures listed, nothing too thin', s0.length > 1 && s0.islands >= 1 && s0.thin < 1 && shown === 'length,islandLayers,maxIslands,thin,gaps,points,levels,changes', `${JSON.stringify(s0)} ${shown}`);
ok('the measures are not repeated in the banner or the notes list', !(await page.$('.model-notes')) && !(await page.$$eval('.layout-notes li', (ls) => ls.some((l) => l.dataset.code === 'relief.complexity'))));
await mode('fine');
await sleep(400);
ok('精緻優先 changes nothing and says so', (await trial()) === null && (await page.$eval('.complexity', (e) => e.innerText)).includes('不做任何簡化'));

// The noisy picture, without smoothing: thin lines and specks are reported.
await tab('參數');
await (await page.$('#param-image')).uploadFile(fixture);
await settle();
await page.evaluate(() => { const d = document.querySelector('details.advanced'); if (d && !d.open) d.querySelector('summary').click(); });
await sleep(300);
await page.click('input[aria-label="平滑數值"]', { clickCount: 3 }); await page.keyboard.type('0'); await page.keyboard.press('Enter');
await settle();
await tab('檢查');
const n0 = await panel();
const warns = await page.$$eval('.layout-notes li', (ls) => ls.map((l) => l.dataset.code));
ok('noisy picture: long outlines, many islands, thin lines warned about', n0.length > s0.length * 3 && n0.islands > 20 && n0.thin > 1 && warns.includes('relief.thin-lines') && (await page.$eval('.print-status', (e) => e.dataset.level)) === 'warn', `${JSON.stringify(n0)} ${warns.join()}`);
const before = await page.$eval('.hud-stats', (e) => e.innerText.replace(/\s+/g, ' '));

// Try 平衡: shown beside the current model, nothing applied yet.
await mode('balanced');
await page.waitForSelector('.complexity-trial', { timeout: 90000 });
await sleep(900);
const t1 = await trial();
ok('平衡 tried: two top views and a difference map; shorter outlines, fewer islands, thin lines gone', t1.mode === 'balanced' && t1.canvases.length === 3 && t1.canvases.every((w) => w === 280) && t1.rows.length < -30 && t1.rows.islandLayers < -50 && t1.rows.thin < -70 && t1.rows.levels === 0 && t1.changed > 0.5, JSON.stringify(t1));
ok('…it lists the settings it would change', /平滑 0 → 0\.30/.test(t1.patch) && t1.patch.includes('去除細線') && t1.patch.includes('小區域過濾'), t1.patch);
ok('…and the model itself is untouched until applied', (await page.$eval('.hud-stats', (e) => e.innerText.replace(/\s+/g, ' '))) === before && Math.abs((await panel()).length - n0.length) < 0.01);
// Colours differ between the two views where the picture changed.
const diffPx = await page.$eval('.complexity-views figure:last-child canvas', (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - d[i + 2]) > 40) n++; return n; });
ok('the difference map marks the changed places', diffPx > 100, String(diffPx));
await page.evaluate(() => [...document.querySelectorAll('.complexity-actions button')].find((b) => b.innerText.includes('不套用')).click());
await sleep(300);
ok('不套用: back to the plain measures, model as before', (await trial()) === null && Math.abs((await panel()).length - n0.length) < 0.01);

// Try 快速列印 and apply it.
await mode('fast');
await page.waitForSelector('.complexity-trial', { timeout: 90000 });
await sleep(900);
const t2 = await trial();
ok('快速列印 goes further: fewer levels and shorter outlines than 平衡', t2.mode === 'fast' && t2.rows.length < t1.rows.length && t2.rows.levels < 0 && /色階 8 → 5/.test(t2.patch), JSON.stringify(t2.rows));
await page.evaluate(() => [...document.querySelectorAll('.complexity-actions button')].find((b) => b.innerText.trim() === '套用').click());
await settle();
const n2 = await panel();
ok('套用: the model is rebuilt with the new settings, the warning is gone', n2.length < n0.length * 0.5 && n2.thin < 1 && !(await page.$$eval('.layout-notes li', (ls) => ls.some((l) => l.dataset.code === 'relief.thin-lines'))), JSON.stringify(n2));
await tab('參數');
ok('…the settings show the applied values', (await value('色階')) === 5 && Math.abs((await value('平滑')) - 0.6) < 1e-6 && Math.abs((await value('去除細線')) - 0.8) < 1e-6);
ok('…and the uploaded picture is still the original', (await page.evaluate(() => Object.keys(localStorage).filter((k) => (localStorage.getItem(k) ?? '').includes('data:image/png;base64,')).length)) >= 1);
await tab('檢查');
await page.evaluate(() => document.querySelector('.complexity-undo').click());
await settle();
const n3 = await panel();
await tab('參數');
ok('還原到最佳化前: the settings and the model come back', Math.abs(n3.length - n0.length) < 0.01 && (await value('色階')) === 8 && (await value('平滑')) === 0 && (await value('去除細線')) === 0, JSON.stringify(n3));

// 去除細線 by hand does the same job as the warning suggests.
await page.click('input[aria-label="去除細線數值"]', { clickCount: 3 }); await page.keyboard.type('0.6'); await page.keyboard.press('Enter');
await settle();
await tab('檢查');
ok('去除細線 0.6 by hand: thin lines gone', (await panel()).thin < 1);
ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
