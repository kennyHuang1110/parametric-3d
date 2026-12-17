// Phase 5: a three-colour logo uploaded to an image body in colour mode → three
// layers with their own jobs and filament colours; the 3MF has one object with
// plate + two coloured parts; a layer can be engraved instead.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const run = Date.now().toString(36);
const dl = path.resolve('downloads-colorlogo', run);
fs.mkdirSync(dl, { recursive: true });
// Fixture: transparent background, dark-green leaf-ish plate, warm-gold ridge, cream text block, a few cream specks.
const fixture = path.join(dl, 'logo.png');
{
  const w = 240, h = 160, png = new PNG({ width: w, height: h });
  const put = (x, y, r, g, b, a = 255) => { const i = (y * w + x) * 4; png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = a; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    put(x, y, 0, 0, 0, 0);
    const dx = (x - 120) / 110, dy = (y - 80) / 70;
    if (dx * dx + dy * dy <= 1) put(x, y, 24, 58, 42); // green ellipse plate
    if (x >= 50 && x < 190 && y >= 50 && y < 62) put(x, y, 232, 194, 124); // gold ridge
    if (x >= 70 && x < 170 && y >= 85 && y < 115) put(x, y, 240, 236, 220); // cream block
    if ((x >= 40 && x < 43 && y >= 100 && y < 103) || (x >= 200 && x < 203 && y >= 100 && y < 103)) put(x, y, 240, 236, 220); // 3×3 specks (below 1 mm²)
  }
  fs.writeFileSync(fixture, PNG.sync.write(png));
}
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
const settle = async () => { await sleep(800); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(500); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const layers = () => page.$$eval('.color-layers tbody tr', (rs) => rs.map((r) => ({ key: r.dataset.layer, role: r.querySelector('select').value, text: r.innerText.replace(/\s+/g, ' ') })));
const read3mf = async () => {
  const stamp = (x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`; // same-minute exports reuse the file name
  const before = new Set(fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).map(stamp));
  await sleep(1100);
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF'); return b && !b.disabled; }, { timeout: 60000 });
  await clickText('.hud-actions button', '匯出 3MF');
  for (let i = 0; i < 120 && !fs.readdirSync(dl).some((f) => f.endsWith('.3mf') && !before.has(stamp(f))); i++) await sleep(250);
  const f = fs.readdirSync(dl).find((x) => x.endsWith('.3mf') && !before.has(stamp(x)));
  if (!f) throw new Error('no new 3mf');
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']);
  return { parts: [...xml.matchAll(/<base name="([^"]+)" displaycolor="([^"]+)"/g)].map((m) => [m[1], m[2]]), items: (xml.match(/<item /g) || []).length };
};

await clickText('.studio-add-grid button', '圖片'); await settle();
await (await page.$('#param-shape-src')).uploadFile(fixture); await settle();
await page.select('#param-shape-colors', '4'); await settle();
await page.waitForSelector('.color-layers tbody tr', { timeout: 60000 });
let L = await layers();
ok('three colour layers, biggest first, all "part" by default (transparent background)', L.length === 3 && L.every((l) => l.role === 'part') && L[0].key === '#183a2a', JSON.stringify(L.map((l) => [l.key, l.role])));
ok('palette matches the picture (biggest first: plate, text block, ridge)', L.map((l) => l.key).join() === '#183a2a,#f0ecdc,#e8c27c', L.map((l) => l.key).join());
ok('specks were dropped (noted on the cream row)', /略 2/.test(L[1].text), L[1].text);
ok('no step notes', (await page.$$('.step-flag')).length === 0);
// The plate colour layer should just be the plate: flat.
await page.select('select[aria-label="#183a2a 做法"]', 'flat'); await settle();
// Give the gold ridge a different filament colour and height.
await page.$eval('input[aria-label="#e8c27c 線材色"]', (el) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '#ffaa00'); el.dispatchEvent(new Event('input', { bubbles: true })); });
await settle();
await typeIn('input[aria-label="#e8c27c 高度"]', 2);
const m1 = await read3mf();
ok('3MF: one object, plate + two coloured parts', m1.items === 1 && m1.parts.length === 3, JSON.stringify(m1));
ok('part colours: ridge recoloured, text keeps its picture colour', m1.parts.some(([n, c]) => n.endsWith('#e8c27c') && c === '#FFAA00FF') && m1.parts.some(([n, c]) => n.endsWith('#f0ecdc') && c === '#F0ECDCFF'), JSON.stringify(m1.parts));
const size1 = await page.evaluate(() => document.querySelector('.hud-stats, .studio-hud, .hud')?.innerText.match(/尺寸\s*([\d.]+) × ([\d.]+) × ([\d.]+)/)?.slice(1, 4).map(Number));
ok('height: plate 2.4 + ridge 2 = 4.4', size1 && Math.abs(size1[2] - 4.4) < 0.05, JSON.stringify(size1));
// Engrave the text layer instead.
await page.select('select[aria-label="#f0ecdc 做法"]', 'engrave'); await settle();
const m2 = await read3mf();
ok('engraved layer: plate + one part', m2.items === 1 && m2.parts.length === 2, JSON.stringify(m2));
// Skip everything but the plate layer → it is flat, so nothing is raised; still exports a plate.
await page.select('select[aria-label="#e8c27c 做法"]', 'skip'); await settle();
await page.select('select[aria-label="#f0ecdc 做法"]', 'skip'); await settle();
const m3 = await read3mf();
ok('only the plate left', m3.parts.length === 1, JSON.stringify(m3));
// Back to mono mode: regions again.
await page.select('#param-shape-colors', '0'); await settle();
ok('mono mode shows regions', (await page.$$('.region-svg path[data-region]')).length > 0 && (await page.$$('.color-layers')).length === 0);
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
