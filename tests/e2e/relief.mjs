// 藝術浮雕 (AI-IMAGE-TO-PRINT-SPEC phase 1): a local picture becomes a layered multi-colour relief;
// the change table, the 3MF (one part per colour), the joined STL and the picture file checks.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const dl = path.resolve('downloads-relief', Date.now().toString(36));
fs.mkdirSync(dl, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.setViewport({ width: 1366, height: 768 });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
const settle = async () => { await sleep(700); await page.waitForFunction(() => ['ok', 'warn', 'blocked'].includes(document.querySelector('.print-status')?.dataset.level), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const size = () => page.evaluate(() => document.querySelector('.hud-stats')?.innerText.match(/尺寸\s*([\d.]+) × ([\d.]+) × ([\d.]+)/)?.slice(1, 4).map(Number) ?? null);
const counts = () => page.$eval('.hud-stats', (e) => e.innerText.replace(/\s+/g, ' ').match(/(\d+) 件 · (\d+) 個部件/)?.slice(1, 3).map(Number));
const setNum = async (label, v) => { await page.click(`input[aria-label="${label}數值"]`, { clickCount: 3 }); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const openAdvanced = async () => { await page.evaluate(() => { const d = document.querySelector('details.advanced'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(300); };
const download = async (click, ext) => {
  const before = new Set(fs.readdirSync(dl));
  await click();
  let f = null;
  for (let i = 0; i < 160 && !f; i++) { f = fs.readdirSync(dl).find((x) => x.endsWith(ext) && !before.has(x)); if (!f) await sleep(250); }
  await sleep(400);
  return f ? path.join(dl, f) : null;
};
const table = () => page.$$eval('.change-table tbody tr', (rows) => rows.map((r) => ({ z: r.dataset.z, layer: Number(r.dataset.layer), text: r.innerText.replace(/\s+/g, ' ') })));
/** Z range of each <mesh> in a 3MF model. */
const meshRanges = (xml) => [...xml.matchAll(/<mesh>([\s\S]*?)<\/mesh>/g)].map((m) => { const zs = [...m[1].matchAll(/<vertex [^>]*z="([-\d.e]+)"/g)].map((v) => Number(v[1])); return [Math.min(...zs), Math.max(...zs)]; });

// Fixtures: a soft radial hill (white centre) 300 × 200, and a text file named .png.
const fixture = path.join(dl, 'hill.png');
{
  const w = 300, h = 200, png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const g = Math.max(0, Math.min(255, Math.round(255 * (1 - Math.hypot((x - 150) / 150, (y - 100) / 100)))));
    const i = (y * w + x) * 4;
    png.data[i] = png.data[i + 1] = png.data[i + 2] = g; png.data[i + 3] = 255;
  }
  fs.writeFileSync(fixture, PNG.sync.write(png));
}
const fake = path.join(dl, 'not-a-picture.png');
fs.writeFileSync(fake, '#!/bin/sh\necho this is not a picture\n');

await page.goto(`${base}/t/art-relief`, { waitUntil: 'networkidle0' });
await page.waitForSelector('.quick-group');
await settle();
ok('title', (await page.$eval('.topbar', (e) => e.innerText)).includes('藝術浮雕'));
const s0 = await size();
ok('the sample builds at 90 × 45 × 2.8 mm', s0 && Math.abs(s0[0] - 90) < 0.05 && Math.abs(s0[1] - 45) < 0.05 && Math.abs(s0[2] - 2.8) < 0.01, String(s0));
ok('one object, two colour parts; exportable', (await counts())?.join() === '1,2' && (await page.$eval('.print-status', (e) => e.dataset.level)) !== 'blocked');
const pv = await page.$eval('.relief-preview', (e) => ({ levels: e.dataset.levels, layers: e.dataset.layers, total: e.dataset.total, view: e.querySelector('.relief-canvas').dataset.view, w: e.querySelector('.relief-canvas').width, tabs: [...e.querySelectorAll('.relief-tabs button')].map((b) => b.innerText).join() }));
ok('picture preview: original, grey and height map; 8 levels over 14 layers, 2.80 mm', pv.tabs === '原圖,灰階,高度圖' && pv.levels === '8' && pv.layers === '14' && pv.total === '2.80' && pv.view === 'levels' && pv.w > 50, JSON.stringify(pv));
const pixel = () => page.$eval('.relief-canvas', (c) => [...c.getContext('2d').getImageData(Math.floor(c.width * 0.72), Math.floor(c.height * 0.3), 1, 1).data].join());
const lvPx = await pixel();
await page.evaluate(() => [...document.querySelectorAll('.relief-tabs button')].find((b) => b.innerText === '灰階').click());
await sleep(300);
const greyPx = await pixel();
ok('the height map is drawn in the filament colours, the grey view in grey', greyPx.split(',').slice(0, 3).every((v, _, a) => v === a[0]) && lvPx !== greyPx, `${lvPx} / ${greyPx}`);
await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((b) => b.innerText.includes('檢查')).click());
await sleep(300);
let rows = await table();
ok('change table: one change at Z 1.20, from layer 7', rows.length === 1 && rows[0].z === '1.20' && rows[0].layer === 7, JSON.stringify(rows));
ok('the change rows are not repeated in the banner', !(await page.$('.model-notes')) || !(await page.$eval('.model-notes', (e) => e.innerText)).includes('換色'));
const csvFile = await download(() => page.evaluate(() => [...document.querySelectorAll('.change-table button')].find((b) => b.innerText.includes('下載換色表')).click()), '.csv');
const csv = csvFile ? fs.readFileSync(csvFile, 'utf8') : '';
ok('the table downloads as CSV with the layer number', csv.includes('order,z_mm,from_layer,from_color,to_color') && csv.includes('1,1.20,7,#1f2d3d,#f4f1de'), csv.split('\n').slice(0, 2).join(' | '));

const f3 = await download(() => page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click()), '.3mf');
const model = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(f3)))['3D/3dmodel.model']);
const colours = [...new Set([...model.matchAll(/displaycolor="(#[0-9A-Fa-f]{6})/g)].map((m) => m[1].toLowerCase()))];
const zr = meshRanges(model).sort((a, b) => a[0] - b[0]);
ok('3MF: one object, two parts in two colours', (model.match(/<item /g) ?? []).length === 1 && zr.length === 2 && ['#1f2d3d', '#f4f1de'].every((c) => colours.includes(c)), colours.join());
ok('…and each part keeps to its own layers (0–1.2, 1.2–2.8)', Math.abs(zr[0][0]) < 1e-3 && Math.abs(zr[0][1] - 1.2) < 1e-3 && Math.abs(zr[1][0] - 1.2) < 1e-3 && Math.abs(zr[1][1] - 2.8) < 1e-3, JSON.stringify(zr));

// Single-colour STL: the bands joined into one solid (no faces left at the colour change inside the model).
const vol = await page.$eval('.hud-stats', (e) => Number(e.innerText.replace(/\s+/g, ' ').match(/體積\s*([\d.]+)/)?.[1] ?? NaN));
await page.evaluate(() => document.querySelector('.more-menu summary, .more-button, button[aria-label="更多"]')?.click());
await sleep(300);
const fs1 = await download(() => page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.innerText.includes('匯出 STL')).click()), '.stl');
{
  const buf = fs.readFileSync(fs1), n = buf.readUInt32LE(80);
  let v6 = 0, inner = 0;
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50, p = [];
    for (let k = 0; k < 3; k++) p.push([buf.readFloatLE(o + 12 + k * 12), buf.readFloatLE(o + 16 + k * 12), buf.readFloatLE(o + 20 + k * 12)]);
    v6 += p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) - p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) + p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0]);
    // A downward-facing triangle at the change height would be the bottom of the upper band: gone once joined.
    if (p.every((q) => Math.abs(q[2] - 1.2) < 1e-4) && buf.readFloatLE(o + 8) < -0.5) inner++;
  }
  ok('STL: one closed solid of the whole model, no inner faces at the colour change', buf.length === 84 + n * 50 && n > 1000 && inner === 0 && (Number.isNaN(vol) || Math.abs(v6 / 6 / 1000 - vol) < 0.05), `${n} triangles, ${(v6 / 6 / 1000).toFixed(2)} cm³ (shown ${vol}), ${inner} inner`);
}
await page.keyboard.press('Escape');

// Three colours.
await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((b) => b.innerText.includes('參數')).click());
await sleep(200);
await setNum('顏色數', 3);
ok('three colours: three parts, two changes (Z 1.20 and 2.00)', (await counts())?.join() === '1,3' && (rows = await table()).length === 2 && rows[0].z === '1.20' && rows[1].z === '2.00' && rows[1].layer === 11, JSON.stringify(rows));

// A change typed off a layer top is kept and warned about.
await openAdvanced();
await page.select('#param-split', 'manual');
await settle();
await setNum('第 1 次換色', 1.26);
rows = await table();
const warn = await page.$$eval('.layout-notes li', (ls) => ls.map((l) => ({ code: l.dataset.code, level: l.dataset.level, text: l.innerText })));
ok('typed 1.26 mm: kept in the table, marked as not on a layer top, warned with the nearest layer', rows[0].z === '1.26' && rows[0].layer === 0 && rows[0].text.includes('不在層的交界') && warn.some((w) => w.code === 'relief.change-off-layer' && w.level === 'warn' && w.text.includes('1.2') ), JSON.stringify(rows[0]));
ok('…and the status line counts it as something to look at', (await page.$eval('.print-status', (e) => e.dataset.level)) === 'warn');
await page.select('#param-split', 'auto');
await settle();

// Layer height that the nozzle cannot print is refused with the reason.
await page.select('#param-nozzle', '0.6');
await page.select('#param-layer', '0.08');
await settle();
const err = await page.$eval('.banner-error', (e) => e.innerText).catch(() => '');
ok('0.6 mm nozzle with 0.08 mm layers: refused, saying what range fits', err.includes('0.6 mm 噴嘴') && err.includes('0.18'), err);
await page.select('#param-nozzle', '0.4');
await page.select('#param-layer', '0.2');
await settle();

// A local picture.
await (await page.$('#param-image')).uploadFile(fixture);
await settle();
const s1 = await size();
ok('uploaded 300 × 200 picture: the model follows its proportions (90 × 60)', s1 && Math.abs(s1[0] - 90) < 0.05 && Math.abs(s1[1] - 60) < 0.05 && Math.abs(s1[2] - 2.8) < 0.01, String(s1));
ok('still three colour parts, exportable', (await counts())?.join() === '1,3' && (await page.$eval('.print-status', (e) => e.dataset.level)) !== 'blocked');
const stored = await page.evaluate(() => Object.keys(localStorage).some((k) => (localStorage.getItem(k) ?? '').includes('data:image/png;base64,')));
ok('the picture is kept with the values (reload shows it again)', stored);
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.quick-group');
await settle();
const s2 = await size();
ok('after a reload the same model comes back', s2 && Math.abs(s2[1] - 60) < 0.05, String(s2));

// A file that only pretends to be a picture.
await (await page.$('#param-image')).uploadFile(fake);
await sleep(900);
const fileErr = await page.$eval('.error-text', (e) => e.innerText).catch(() => '');
ok('a text file named .png is refused by its content, and the model is left alone', fileErr.includes('不是可讀的圖片格式') && Math.abs((await size())[1] - 60) < 0.05, fileErr);

await page.goto(base + '/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.cards .card');
const card = await page.$eval('.card[data-template="art-relief"]', (e) => ({ cat: e.querySelector('.card-cat').innerText, img: !!e.querySelector('.thumb img'), name: e.querySelector('h2').innerText }));
ok('listed in the library under 圖片模型 with a thumbnail', card.cat === '圖片模型' && card.img && card.name === '藝術浮雕', JSON.stringify(card));
ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
