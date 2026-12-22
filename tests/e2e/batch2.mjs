// Roadmap section 5, second batch: QR plate, NFC tag, electronics enclosure, desiccant box, spool canister.
// Each opens clean at its defaults and exports a 3MF with the expected objects and parts; the QR code on
// screen is read back with a decoder; a few parameters are exercised through the page.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { unzipSync, strFromU8 } from 'fflate';
const require = createRequire(import.meta.url);
const jsQR = require('jsqr');
const { PNG } = require('pngjs');
const base = 'http://localhost:3123';
const dl = path.resolve('downloads-batch2', Date.now().toString(36));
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
page.on('dialog', (d) => d.accept());
await page.setViewport({ width: 1366, height: 768 });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
const settle = async () => { await sleep(700); await page.waitForFunction(() => ['ok', 'warn', 'blocked'].includes(document.querySelector('.print-status')?.dataset.level), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const size = () => page.evaluate(() => document.querySelector('.hud-stats')?.innerText.match(/尺寸\s*([\d.]+) × ([\d.]+) × ([\d.]+)/)?.slice(1, 4).map(Number) ?? null);
const status = () => page.$eval('.print-status', (e) => ({ level: e.dataset.level, items: e.title, text: e.innerText.trim() }));
const counts = () => page.$eval('.hud-stats', (e) => e.innerText.replace(/\s+/g, ' ').match(/(\d+) 件 · (\d+) 個部件/)?.slice(1, 3).map(Number));
const notes = () => page.$eval('.model-notes', (e) => ({ level: e.dataset.level, text: e.innerText.trim() })).catch(() => null);
const openAdvanced = async () => { await page.evaluate(() => { const d = document.querySelector('details.advanced'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(300); };
const setNum = async (label, v) => { await page.click(`input[aria-label="${label}數值"]`, { clickCount: 3 }); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const setText = async (id, v) => { await page.click(`#param-${id}`, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(v); await page.keyboard.press('Enter'); await settle(); };
const stamps = () => new Set(fs.readdirSync(dl).map((x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`));
const export3mf = async () => {
  const before = stamps();
  await sleep(1100);
  await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click());
  let f = null;
  for (let i = 0; i < 160 && !f; i++) { f = fs.readdirSync(dl).find((x) => x.endsWith('.3mf') && !before.has(`${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`)); if (!f) await sleep(250); }
  await sleep(400);
  const model = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']);
  return { objects: (model.match(/<item /g) ?? []).length, meshes: (model.match(/<mesh>/g) ?? []).length };
};
const open = async (id) => { await page.goto(`${base}/t/${id}`, { waitUntil: 'networkidle0' }); await page.waitForSelector('.stage canvas'); await settle(); };
/** Read the QR code off the preview, looking straight down. */
const scan = async () => {
  await page.click('.view-cube [data-view="top"]');
  await sleep(900);
  const png = PNG.sync.read(Buffer.from(await (await page.$('.stage canvas')).screenshot()));
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data ?? null;
};

const CASES = [
  { id: 'qr-plate', name: 'QR Code 立體牌', objects: 1, parts: 3, check: (s) => Math.abs(s[0] - 52.8) < 0.05 && Math.abs(s[2] - 2.8) < 0.05 },
  { id: 'nfc-tag', name: 'NFC 吊牌', objects: 2, parts: 3, check: (s) => Math.abs(s[2] - 2.8) < 0.05 && s[0] > 70 },
  { id: 'electronics-enclosure', name: '電子設備外殼', objects: 2, parts: 2, check: (s) => Math.abs(s[0] - 91) < 0.05 && Math.abs(s[2] - 26) < 0.05 },
  { id: 'desiccant-box', name: '乾燥劑收納盒', objects: 2, parts: 2, check: (s) => Math.abs(s[0] - 60) < 0.05 && Math.abs(s[2] - 25) < 0.05 },
  { id: 'spool-desiccant', name: '線材盤乾燥劑盒', objects: 2, parts: 2, check: (s) => Math.abs(s[1] - 58) < 0.1 && Math.abs(s[2] - 60) < 0.05 },
];
for (const c of CASES) {
  await open(c.id);
  ok(`${c.id}: title`, (await page.$eval('.topbar', (e) => e.innerText)).includes(c.name));
  const s = await size();
  ok(`${c.id}: default size`, s && c.check(s), String(s));
  const st = await status(), n = await notes();
  ok(`${c.id}: no print warnings at the defaults; its note is information`, st.level === 'ok' && n?.level === 'info', `${st.text} | ${JSON.stringify(n)}`);
  ok(`${c.id}: ${c.objects} object(s), ${c.parts} parts`, (await counts())?.join() === `${c.objects},${c.parts}`, String(await counts()));
  ok(`${c.id}: quick fields with the rest under 進階設定`, !!(await page.$('.quick-group')) && !!(await page.$('details.advanced')));
  const m = await export3mf();
  ok(`${c.id}: 3MF has ${c.objects} object(s) and ${c.parts} parts`, m.objects === c.objects && m.meshes === c.parts, JSON.stringify(m));
}

// ----- QR: what is on screen scans -----
await open('qr-plate');
ok('qr: the preview scans to the default content', (await scan()) === 'https://example.com', String(await scan()));
await setText('content', '歡迎光臨 https://example.org/menu?id=42');
const s2 = await size();
ok('qr: more content makes more modules and a bigger plate', s2[0] > 52.8 + 3, String(s2));
ok('qr: the new content scans (Chinese included)', (await scan()) === '歡迎光臨 https://example.org/menu?id=42', String(await scan()));
ok('qr: the note says how many modules', (await notes())?.text.includes('格（版本'));
await setNum('每格大小', 1);
let st = await status();
ok('qr: 1 mm modules are warned about in the status line', st.level === 'warn' && st.items.includes('小於 1.2 mm'), JSON.stringify(st));
await page.click('[data-pane-tab="check"]'); await sleep(300);
ok('qr: …and listed on that field in the check list', (await page.$$eval('.layout-notes li', (ls) => ls.map((l) => `${l.dataset.code}:${l.dataset.level}:${l.dataset.field}`))).includes('qr.small-modules:warn:moduleSize'));
await page.click('[data-pane-tab="props"]'); await sleep(300);
await setText('content', '   ');
st = await status();
ok('qr: empty content blocks export with the reason', st.level === 'blocked' && st.text.includes('請輸入'), JSON.stringify(st));

// ----- enclosure: change the board, the box follows; bad input is refused -----
await open('electronics-enclosure');
await setNum('電路板長（X）', 100);
ok('case: a longer board makes a longer box (100 + 2 + 4)', Math.abs((await size())[0] - 106) < 0.05, String(await size()));
await setNum('孔距（X）', 120);
st = await status();
ok('case: a hole pattern wider than the board blocks export with the reason', st.level === 'blocked' && st.text.includes('孔距'), JSON.stringify(st));
await setNum('孔距（X）', 58);
ok('case: fixed again', (await status()).level === 'ok');
await openAdvanced();
await page.click('#param-lid'); await settle();
ok('case: without the lid it is one object', (await counts())?.join() === '1,1');

// ----- spool canister: gauge hole -----
await open('spool-desiccant');
await setNum('濕度計孔徑', 40.5);
ok('spool: a gauge hole adds a note about it and stays clean', (await notes())?.text.includes('Ø40.5') && (await status()).level === 'ok');
await setNum('線盤中心孔徑', 40);
st = await status();
ok('spool: a gauge bigger than the bore blocks export', st.level === 'blocked' && st.text.includes('濕度計'), JSON.stringify(st));

// ----- library -----
await page.goto(base + '/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.cards .card');
const lib = await page.$$eval('.cards:not(.designs-cards) > .card', (es) => es.map((e) => ({ id: e.dataset.template, cat: e.querySelector('.card-cat').innerText, img: !!e.querySelector('.thumb img') })));
ok('library has 27 templates; the five are listed with thumbnails in their categories', lib.length === 27 && ['qr-plate', 'nfc-tag'].every((id) => lib.some((l) => l.id === id && l.cat === '名牌文字' && l.img)) && ['electronics-enclosure', 'desiccant-box', 'spool-desiccant'].every((id) => lib.some((l) => l.id === id && l.cat === '收納居家' && l.img)), String(lib.length));
await page.type('.lib-search', '乾燥劑'); await sleep(300);
ok('search 「乾燥劑」 finds both desiccant templates', (await page.$$eval('.cards:not(.designs-cards) > .card', (es) => es.map((e) => e.dataset.template))).sort().join() === 'desiccant-box,spool-desiccant');

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
