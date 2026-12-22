// Acceptance: two-colour forest key ring, saved and reopened in a clean browser profile.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const out = path.resolve('shots');
const run = Date.now().toString(36);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
async function open(ctx, name) {
  const dl = path.resolve('downloads-ring', `${run}-${name}`);
  fs.mkdirSync(dl, { recursive: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`${name} [pageerror] ${e.message}`));
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
  await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
  const h = {
    page, dl,
    settle: async (ms = 900) => { await sleep(ms); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 90000 }).catch(() => {}); await sleep(400); },
    clickText: (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text),
    typeIn: async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await h.settle(1200); },
    pick: async (role, u, v) => {
      await page.select('#region-role', role);
      const pt = await page.evaluate((u, v) => { const svg = document.querySelector('.region-svg'); svg.scrollIntoView({ block: 'center' }); const [x0, y0, w, hh] = svg.getAttribute('viewBox').split(' ').map(Number); const p = new DOMPoint(x0 + u * w, y0 + v * hh).matrixTransform(svg.getScreenCTM()); return [p.x, p.y]; }, u, v);
      await page.mouse.click(pt[0], pt[1]); await h.settle(1200);
    },
    roles: () => page.$$eval('.region-svg path', (ps) => ps.map((p) => `${p.dataset.kind}:${p.dataset.role}`).join(' ')),
    selectRow: async (name) => { await page.evaluate((n) => [...document.querySelectorAll('.studio-tree .tree-main')].find((b) => b.innerText.includes(n)).click(), name); await h.settle(500); },
    read3mf: async () => {
      const stamp = (x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`;
      const before = new Set(fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).map(stamp));
      await sleep(1100); // a new file in the same minute overwrites the last one: tell them apart by time
      await page.waitForFunction(() => { const b = [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF'); return b && !b.disabled; }, { timeout: 60000 }); // not while a build is still running
      await h.clickText('.hud-actions button', '匯出 3MF');
      for (let i = 0; i < 120 && !fs.readdirSync(dl).some((f) => f.endsWith('.3mf') && !before.has(stamp(f))); i++) await sleep(250);
      const f = fs.readdirSync(dl).find((x) => x.endsWith('.3mf') && !before.has(stamp(x)));
      if (!f) throw new Error('no 3mf: ' + fs.readdirSync(dl).join(',') + ' | disabled=' + (await page.$$eval('.hud-actions button', (bs) => bs.map((b) => b.disabled).join())) + ' | ' + (await h.notes()));
      const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']);
      const objs = [...xml.matchAll(/<object id="\d+" type="model" name="([^"]+)" pid="1" pindex="\d+"><mesh><vertices>([\s\S]*?)<\/vertices>/g)].map((m) => ({ name: m[1], verts: (m[2].match(/<vertex/g) || []).length }));
      return { objs, colors: [...xml.matchAll(/displaycolor="([^"]+)"/g)].map((m) => m[1]), items: (xml.match(/<item /g) || []).length };
    },
    notes: () => page.evaluate(() => document.querySelector('.banner-warn, .banner-error')?.innerText ?? ''),
  };
  return h;
}

// ---------- Browser A: build it ----------
const ctxA = await browser.createBrowserContext();
const A = await open(ctxA, 'A');
await A.page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await A.clickText('.studio-add-grid button', '圖片'); await A.settle(1500);
await (await A.page.$('#param-shape-src')).uploadFile(path.resolve('files/leaf.png')); await A.settle(2500);
await A.page.waitForSelector('.region-svg path');
console.log('A regions', await A.roles());
await A.pick('part', 0.5, 0.47);
await A.pick('flat', 0.65, 0.6);
ok('A: veins raised in second colour, leaf flat', (await A.roles()) === 'ink:flat hole:part', await A.roles());
await A.clickText('.studio-add-grid button', '文字'); await A.settle(1200);
await A.typeIn('#param-shape-text', 'Sunday');
await A.typeIn('input[aria-label="字級數值"]', 5);
await A.typeIn('input[aria-label="厚度數值"]', 0.8);
await A.typeIn('input[aria-label="Y數值"]', -9);
await A.typeIn('input[aria-label="Z數值"]', 2.4);
await A.clickText('.studio-add-grid button', '匯入模型'); await A.settle(800);
await (await A.page.$('input[type=file][accept*=".stl"]')).uploadFile(path.resolve('cat.obj')); await A.settle(4000);
await A.typeIn('input[aria-label="X數值"]', 45);
await A.typeIn('input[aria-label="X 縮放數值"]', 30);
await A.typeIn('input[aria-label="Y 縮放數值"]', 30);
await A.typeIn('input[aria-label="Z 縮放數值"]', 30);
await A.settle(1500);
ok('A: builds without notes', (await A.notes()) === '', await A.notes());
const issues = await A.page.$$eval('.issue-list button', (bs) => bs.map((b) => `${b.dataset.kind}|${b.innerText.replace(/\s+/g, ' ')}`));
console.log('A issues:', issues.slice(0, 8).join(' / '));
if (issues.length) { await A.page.click('[data-pane-tab="check"]'); await sleep(300); await A.page.click('.issue-list button'); await sleep(800); console.log('A focus selects:', await A.page.$eval('.studio-tree li.active .tree-name', (e) => e.innerText)); }
await A.page.screenshot({ path: path.join(out, 'keyring-A.png') });
const a3 = await A.read3mf();
console.log('A 3mf', JSON.stringify(a3));
ok('A: 3MF has plate, veins, text, model as parts of one object', a3.objs.length === 4 && a3.items === 1 && a3.objs.some((o) => o.name.endsWith('另一色')));
await A.clickText('.studio-top-actions button', '下載專案檔（.p3d.json）');
// The bundle carries the imported model: wait for the file instead of a fixed pause.
for (let i = 0; i < 120 && !fs.readdirSync(A.dl).some((f) => f.endsWith('.p3d.json')); i++) await sleep(250);
await sleep(800);
const projFile = path.join(A.dl, fs.readdirSync(A.dl).find((f) => f.endsWith('.p3d.json')));
const saved = JSON.parse(fs.readFileSync(projFile, 'utf8'));
ok('saved file carries the model file and the picture', Object.keys(saved.assets?.meshes ?? {}).length === 1 && saved.bodies[0].shape.src.startsWith('data:image/png'), `${(fs.statSync(projFile).size / 1024).toFixed(0)} KB`);
console.log('A msg:', await A.page.$eval('.file-msg', (e) => e.innerText).catch(() => ''));

// ---------- Browser B: clean profile ----------
const ctxB = await browser.createBrowserContext();
const B = await open(ctxB, 'B');
await B.page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
ok('B starts empty', (await B.page.$$('.studio-tree li')).length === 0);
await (await B.page.$('input[type=file][accept=".json,application/json"]')).uploadFile(projFile);
// The message clears itself after 6 s: read it as soon as it shows, before the (slow) first build settles.
await B.page.waitForFunction(() => (document.querySelector('.file-msg')?.innerText ?? '').includes('已開啟'), { timeout: 60000 }).catch(() => {});
const bMsg = await B.page.$eval('.file-msg', (e) => e.innerText).catch(() => '');
await B.settle(5000);
console.log('B msg:', bMsg);
ok('B: model restored, no missing-file note', (await B.notes()) === '' && bMsg.includes('還原 1 個模型檔'), await B.notes());
const b3 = await B.read3mf();
ok('B: same parts as A', JSON.stringify(b3.objs) === JSON.stringify(a3.objs), JSON.stringify(b3.objs));
// Change the name and the relief picture.
await B.selectRow('文字');
await B.typeIn('#param-shape-text', 'Amy');
await B.selectRow('圖片');
await (await B.page.$('#param-shape-src')).uploadFile(path.resolve('files/leaf2.png')); await B.settle(2500);
await B.page.waitForSelector('.region-svg path');
ok('B: new picture starts with default roles', (await B.roles()) === 'ink:part hole:flat', await B.roles());
await B.pick('part', 0.5, 0.47);
await B.pick('flat', 0.65, 0.6);
const b4 = await B.read3mf();
console.log('B 3mf after edit', JSON.stringify(b4));
ok('B: edited export keeps the same split', b4.objs.map((o) => o.name).join() === a3.objs.map((o) => o.name).join() && b4.items === 1 && JSON.stringify(b4.colors) === JSON.stringify(a3.colors));
ok('B: text changed', b4.objs.find((o) => o.name.startsWith('文字')).verts !== a3.objs.find((o) => o.name.startsWith('文字')).verts);
await B.page.screenshot({ path: path.join(out, 'keyring-B.png') });
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
