// Art relief phase 5: one press makes it a key ring, coaster, nameplate or box lid; the storage box's flat lid; the relief inside a free design.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const dl = path.resolve('downloads-relief5', Date.now().toString(36));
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
const values = (id = 'art-relief') => page.evaluate((k) => JSON.parse(localStorage.getItem(`p3d:values:${k}`) ?? '{}'), id);
const use = async (id) => { await page.click(`.relief-uses [data-use="${id}"]`); await settle(); };
const near = (a, b, e = 0.06) => Math.abs(a - b) <= e;

await page.goto(base + '/t/art-relief', { waitUntil: 'networkidle0' });
await settle();
const flat = await size();
ok('藝術浮雕 opens as the plain panel with the five uses offered', near(flat[0], 90) && (await page.$$eval('.relief-uses [data-use]', (b) => b.map((x) => x.innerText).join())) === '平板,鑰匙圈,杯墊,名牌,盒蓋');
// Something of the user's own that a use must not touch.
await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('p3d:values:art-relief')); localStorage.setItem('p3d:values:art-relief', JSON.stringify({ ...v, contrast: 20, color2: '#ff8800', colors: 3 })); });
await page.reload({ waitUntil: 'networkidle0' });
await settle();

await use('keyring');
const k = await size(), kv = await values();
ok('鑰匙圈: 45 mm wide, taller by the tab, 1.6 + 1.2 thick', near(k[0], 45) && k[1] > 25 && near(k[2], 2.8), k.join(' × '));
ok('…the picture adjustments and colours are as they were', kv.contrast === 20 && kv.color2 === '#ff8800' && kv.colors === 3 && kv.ring === 'tab');
ok('…and it says what it did, with a way back', (await page.$eval('.relief-uses .help', (e) => e.innerText)).includes('已套用「鑰匙圈」'));
await page.screenshot({ path: 'shots/relief5-keyring.png' });
await use('coaster');
const c = await size();
ok('杯墊: a 95 mm disc', near(c[0], 95) && near(c[1], 95) && (await values()).shape === 'circle', c.join(' × '));
await page.screenshot({ path: 'shots/relief5-coaster.png' });
await use('nameplate');
const n = await size(), nv = await values();
ok('名牌: 80 mm wide with a name under the picture', near(n[0], 80) && nv.caption === 'NAME' && n[1] > 50, n.join(' × '));
ok('…the banner gives the outline size', (await page.$eval('.model-notes', (e) => e.innerText)).includes(`外形 80 × ${String(Math.round(n[1] * 100) / 100)}`), await page.$eval('.model-notes', (e) => e.innerText.slice(0, 60)));
await page.screenshot({ path: 'shots/relief5-nameplate.png' });
// The 3MF keeps one part per colour, as one object.
const before = new Set(fs.readdirSync(dl));
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === '匯出 3MF').click());
let f = null;
for (let i = 0; i < 120 && !f; i++) { f = fs.readdirSync(dl).find((x) => x.endsWith('.3mf') && !before.has(x)); if (!f) await sleep(250); }
const xml = f ? strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']) : '';
ok('3MF: three colour parts in one object', (xml.match(/<mesh>/g) ?? []).length === 3 && (xml.match(/<item /g) ?? []).length === 1, `${(xml.match(/<mesh>/g) ?? []).length} meshes`);
await page.evaluate(() => [...document.querySelectorAll('.relief-uses .help button')].find((b) => b.innerText.trim() === '還原').click());
await settle();
ok('還原 goes back one step (to the coaster)', near((await size())[0], 95) && (await values()).caption === '');
await use('lid');
const l = await size();
ok('盒蓋: 78 × 58, plate 1.6 thick', near(l[0], 78) && near(l[1], 58) && (await values()).base === 1.6, l.join(' × '));
await use('panel');
ok('平板: no frame, hole or text; the size stays where the last use left it', (await values()).frame === 0 && (await values()).ring === 'none' && near((await size())[0], 78));

/* ---------- the box it sits on ---------- */
await page.goto(base + '/t/storage-box', { waitUntil: 'networkidle0' });
await settle();
await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('p3d:values:storage-box')); localStorage.setItem('p3d:values:storage-box', JSON.stringify({ ...v, lid: true, lidStyle: 'flat' })); });
await page.reload({ waitUntil: 'networkidle0' });
await settle();
const note = await page.$eval('.model-notes', (e) => e.innerText);
ok('收納盒 平蓋: the note gives the lid size to use for the relief', note.includes('78 × 58') && note.includes('圓角 3') && note.includes('藝術浮雕'), note.slice(0, 80));
await page.screenshot({ path: 'shots/relief5-box.png' });

/* ---------- inside a free design ---------- */
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('select[aria-label="加入模板"]');
await page.select('select[aria-label="加入模板"]', 'art-relief');
await page.waitForFunction(() => [...document.querySelectorAll('.studio-tree .tree-name')].some((e) => e.innerText.trim() === '藝術浮雕'), { timeout: 20000 });
await sleep(3500);
const tree = await page.$$eval('.studio-tree .tree-name', (es) => es.map((e) => e.innerText.trim()));
const hud = await page.evaluate(() => document.querySelector('.hud-stats')?.innerText.replace(/\s+/g, ' ') ?? '');
ok('自由設計: 藝術浮雕 can be added as a body and builds', tree.includes('藝術浮雕') && /90(\.0)? × /.test(hud) && !(await page.$('.banner-error')), hud.slice(0, 80));
await page.screenshot({ path: 'shots/relief5-studio.png' });
ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
