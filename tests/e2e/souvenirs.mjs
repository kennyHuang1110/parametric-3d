// Roadmap section 5, first batch of templates: leaf key ring, climbing-hold key ring, team jersey tag, medal.
// Each opens clean at its defaults (no print warnings), has quick fields and colour pairs, exports a 3MF with
// one object and its coloured parts; the jersey makes a whole team from a CSV.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const dl = path.resolve('downloads-souvenirs', Date.now().toString(36));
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
const status = () => page.$eval('.print-status', (e) => `${e.dataset.level}:${e.innerText.trim().replace(/\s+/g, ' ')}`);
const counts = () => page.$eval('.hud-stats', (e) => e.innerText.replace(/\s+/g, ' ').match(/(\d+) 件 · (\d+) 個部件/)?.slice(1, 3).map(Number));
// Notes over the preview, without the one-off "thumbnail saved" message.
const banner = () => page.$eval('.stage-top', (e) => e.innerText.replace(/已(自動建立|更新)模板縮圖/g, '').trim());
const openAdvanced = async () => { await page.evaluate(() => { const d = document.querySelector('details.advanced'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(300); };
const setText = async (id, v) => { await page.click(`#param-${id}`, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); if (v) await page.keyboard.type(v); else await page.keyboard.press('Backspace'); await page.keyboard.press('Enter'); await settle(); };
const stamps = () => new Set(fs.readdirSync(dl).map((x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`));
const newFile = async (ext, before) => { for (let i = 0; i < 160; i++) { const f = fs.readdirSync(dl).find((x) => x.endsWith(ext) && !before.has(`${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`)); if (f) { await sleep(400); return f; } await sleep(250); } return null; };
const export3mf = async () => {
  const before = stamps();
  await sleep(1100);
  await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click());
  const f = await newFile('.3mf', before);
  const model = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']);
  return { objects: (model.match(/<item /g) ?? []).length, meshes: (model.match(/<mesh>/g) ?? []).length, colours: [...new Set([...model.matchAll(/displaycolor="(#[0-9A-Fa-f]{6})/g)].map((m) => m[1].toLowerCase()))] };
};

const CASES = [
  { id: 'leaf-keyring', name: '森林葉子鑰匙圈', parts: 3, colours: ['#1f3a2a', '#e6cba0'], quick: ['名字', '字級', '葉子長度', '葉脈'], check: (s) => Math.abs(s[0] - 76.3) < 0.3 && Math.abs(s[2] - 3.4) < 0.05 },
  { id: 'climbing-hold', name: '攀岩岩點鑰匙圈', parts: 2, colours: ['#e67e22', '#1a1a1a'], quick: ['文字', '字級', '形狀編號', '大小'], check: (s) => Math.abs(Math.max(s[0], s[1]) - 50) < 0.6 && Math.abs(s[2] - 5.8) < 0.05 },
  { id: 'team-jersey', name: '球隊紀念品（球衣吊牌）', parts: 3, colours: ['#1f2f4a', '#f2efe6'], quick: ['名字', '背號', '衣身寬', '領口與袖口滾邊'], check: (s) => s[0] > 63 && s[0] < 69 && Math.abs(s[2] - 3.4) < 0.05 },
  { id: 'sports-medal', name: '運動獎牌', parts: 2, colours: ['#d4a93a', '#3b4048'], quick: ['上方文字（比賽）', '中間文字（名次）', '下方文字（日期）', '直徑'], check: (s) => Math.abs(s[0] - 60) < 0.1 && s[1] > 64 && Math.abs(s[2] - 4) < 0.05 },
];

for (const c of CASES) {
  await page.goto(`${base}/t/${c.id}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.quick-group');
  await settle();
  ok(`${c.id}: title`, (await page.$eval('.topbar', (e) => e.innerText)).includes(c.name));
  const s = await size();
  ok(`${c.id}: default size`, s && c.check(s), String(s));
  ok(`${c.id}: no print warnings and no notes at the defaults`, (await status()).startsWith('ok:') && (await banner()) === '', `${await status()} | ${await banner()}`);
  ok(`${c.id}: one object, ${c.parts} parts`, (await counts())?.join() === `1,${c.parts}`, String(await counts()));
  const quick = await page.$$eval('.quick-group .field label, .quick-group .field-check', (es) => es.map((e) => e.innerText.trim().split('\n')[0]));
  ok(`${c.id}: quick fields first, the rest under 進階設定`, c.quick.every((q) => quick.includes(q)) && !!(await page.$('details.advanced')), quick.join());
  ok(`${c.id}: two-colour swatches`, (await page.$$('.pair-row button')).length === 7);
  const m = await export3mf();
  ok(`${c.id}: 3MF has one object with ${c.parts} parts in the two colours`, m.objects === 1 && m.meshes === c.parts && c.colours.every((x) => m.colours.includes(x)) && m.colours.length === 2, JSON.stringify(m));
}

// ----- behaviours worth a click each -----
await page.goto(`${base}/t/leaf-keyring`, { waitUntil: 'networkidle0' });
await page.waitForSelector('#param-text'); await settle();
await setText('text', '');
ok('leaf: no name → leaf and veins only', (await counts())?.join() === '1,2');
await setText('text', '王小明');
ok('leaf: a Chinese name builds', (await counts())?.join() === '1,3' && !(await status()).startsWith('blocked'));
await page.click('#param-veins'); await settle();
ok('leaf: veins off', (await counts())?.join() === '1,2');

await page.goto(`${base}/t/climbing-hold`, { waitUntil: 'networkidle0' });
await page.waitForSelector('#param-text'); await settle();
const h0 = await size();
await page.click('input[aria-label="形狀編號數值"]', { clickCount: 3 }); await page.keyboard.type('21'); await page.keyboard.press('Enter'); await settle();
const h1 = await size();
ok('hold: another shape number is another shape, same longest side', Math.abs(Math.max(...h1.slice(0, 2)) - 50) < 0.6 && Math.abs(Math.min(...h1.slice(0, 2)) - Math.min(...h0.slice(0, 2))) > 0.3, `${h0} → ${h1}`);
await openAdvanced();
await page.click('input[aria-label="立體層數數值"]', { clickCount: 3 }); await page.keyboard.type('1'); await page.keyboard.press('Enter'); await settle();
ok('hold: one layer is flat (2.4 + 1 mm of text)', Math.abs((await size())[2] - 3.4) < 0.05, String(await size()));

await page.goto(`${base}/t/sports-medal`, { waitUntil: 'networkidle0' });
await page.waitForSelector('#param-centerText'); await settle();
await setText('centerText', '第一名');
ok('medal: a three-character rank fits without a "does not fit" note', !(await banner()).includes('放不下') && !(await status()).startsWith('blocked'), await banner());
await openAdvanced();
await page.click('#param-slot'); await settle();
ok('medal: without the ribbon slot it is a 60 mm disc', Math.abs((await size())[1] - 60) < 0.1, String(await size()));

// ----- a whole team from a CSV -----
await page.goto(`${base}/t/team-jersey`, { waitUntil: 'networkidle0' });
await page.waitForSelector('#param-player'); await settle();
await page.evaluate(() => [...document.querySelectorAll('.topbar .more-items button')].find((b) => b.innerText.trim() === '批次匯出…').click());
await page.waitForSelector('.modal textarea');
await page.$eval('.modal textarea', (e, v) => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, ['name,player,number', 'amy-7,AMY,7', 'ben-23,BEN,23', 'chen-100,陳小明,100'].join('\n'));
await sleep(400);
const before = stamps();
await page.select('.modal select', '3mf');
await page.evaluate(() => { const bs = [...document.querySelectorAll('.modal button:not(.secondary):not(.link)')].filter((x) => !x.disabled); bs[bs.length - 1].click(); });
const zip = await newFile('.zip', before);
const unz = zip ? unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, zip)))) : {};
const files = Object.keys(unz);
const report = unz['batch-report.csv'] ? strFromU8(unz['batch-report.csv']) : '';
// Since the 2026-12-22 review a row with a warning is packed only when asked for. At the default bold a
// Chinese name's strokes touch (text.merged), so that row is reported as a warning and left out.
ok('jersey: a team from a CSV: clean rows are packed under their file names', ['amy-7.3mf', 'ben-23.3mf'].every((n) => files.includes(n)), files.join());
ok('jersey: the Chinese name is reported as a warning with its reason, and not packed by default', !files.includes('chen-100.3mf') && /4,chen-100,warn,no,/.test(report) && report.includes('黏在一起'), report.split('\n').slice(1).join(' | ').slice(0, 300));

// ----- library -----
await page.goto(base + '/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.cards .card');
const lib = await page.$$eval('.cards:not(.designs-cards) > .card', (es) => es.map((e) => ({ id: e.dataset.template, cat: e.querySelector('.card-cat').innerText, img: !!e.querySelector('.thumb img') })));
ok('library lists the four under 名牌文字, with thumbnails made on first open', CASES.every((c) => lib.some((l) => l.id === c.id && l.cat === '名牌文字' && l.img)), JSON.stringify(lib.filter((l) => CASES.some((c) => c.id === l.id))));
await page.type('.lib-search', '獎牌'); await sleep(300);
ok('search 「獎牌」 finds the medal first', (await page.$$eval('.cards:not(.designs-cards) > .card', (es) => es.map((e) => e.dataset.template)))[0] === 'sports-medal');

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
