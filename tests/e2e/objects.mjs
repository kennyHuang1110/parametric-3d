// Print objects: two tagged key-ring-like items in one project come out of the
// 3MF as two build items with their own parts; colour-by-height splits each on
// its own; the project file keeps the objects; the bed check names the object.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const run = Date.now().toString(36);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
async function open(name) {
  const ctx = await browser.createBrowserContext();
  const dl = path.resolve('downloads-objects', `${run}-${name}`);
  fs.mkdirSync(dl, { recursive: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${name}: ${m.text()}`); });
  page.on("pageerror", (e) => logs.push(`${name} [pageerror] ${e.message} @@ ${(e.stack ?? "").split("\n").slice(0, 12).join(" | ")}`));
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
  await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  const h = {
    page, dl,
    settle: async () => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(400); },
    clickText: (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text),
    add: async (label) => { await h.clickText('.studio-add-grid button', label); await h.settle(); },
    typeIn: async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await h.settle(); },
    selectRow: async (name) => { await page.evaluate((n) => [...document.querySelectorAll('.studio-tree .tree-name')].find((e) => e.innerText.trim() === n).closest('button').click(), name); await sleep(300); },
    tags: () => page.$$eval('.studio-tree .obj-tag', (es) => es.map((e) => e.innerText)),
    read3mf: async () => {
      const stamp = (x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`;
      const before = new Set(fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).map(stamp));
      await sleep(1100);
      await page.waitForFunction(() => { const b = [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF'); return b && !b.disabled; }, { timeout: 60000 }); // not while a build is still running
      await h.clickText('.hud-actions button', '匯出 3MF');
      for (let i = 0; i < 120 && !fs.readdirSync(dl).some((f) => f.endsWith('.3mf') && !before.has(stamp(f))); i++) await sleep(250);
      const f = fs.readdirSync(dl).find((x) => x.endsWith('.3mf') && !before.has(stamp(x)));
      if (!f) throw new Error('no 3mf; buttons: ' + (await page.$$eval('.hud-actions button', (bs) => bs.map((b) => b.disabled).join())) + ' why=' + (await page.evaluate(() => document.querySelector('.export-why')?.innerText ?? '')));
      const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']);
      const meshes = [...xml.matchAll(/<object id="(\d+)" type="model" name="([^"]+)" pid="1"/g)].map((m) => m[2]);
      const comps = [...xml.matchAll(/<object id="\d+" type="model" name="([^"]+)"><components>([\s\S]*?)<\/components>/g)].map((m) => ({ name: m[1], n: (m[2].match(/<component /g) || []).length }));
      return { items: (xml.match(/<item /g) || []).length, meshes, comps };
    },
  };
  return h;
}

const A = await open('A');
// Item 1 (default object): a plate with a name on it.
await A.add('方塊');
await A.add('文字');
await A.typeIn('input[aria-label="Z數值"]', 10);
// Item 2: another plate and name, 80 mm to the right, in their own print object.
await A.add('方塊');
await A.typeIn('input[aria-label="X數值"]', 80);
await A.page.select('select[aria-label="列印物件"]', '__new');
await A.settle();
ok('new object gets a name and the row a tag', (await A.tags()).join() === '物件 1', (await A.tags()).join());
await A.typeIn('input[aria-label="列印物件名稱"]', '第二件');
ok('renamed', (await A.tags()).join() === '第二件', (await A.tags()).join());
await A.add('文字');
await A.typeIn('input[aria-label="X數值"]', 80);
await A.typeIn('input[aria-label="Z數值"]', 10);
const objId = await A.page.$eval('select[aria-label="列印物件"]', (s) => [...s.options].find((o) => o.innerText === '第二件')?.value);
ok('existing object offered in the select', !!objId);
await A.page.select('select[aria-label="列印物件"]', objId);
await A.settle();
ok('both rows of item 2 tagged', (await A.tags()).join() === '第二件,第二件', (await A.tags()).join());

const m1 = await A.read3mf();
ok('3MF: two build items', m1.items === 2, JSON.stringify(m1));
ok('3MF: four meshes, two components objects (模型 and 第二件) with two parts each', m1.meshes.length === 4 && m1.comps.length === 2 && m1.comps.every((c) => c.n === 2) && m1.comps.map((c) => c.name).sort().join() === '模型,第二件', JSON.stringify(m1));

// Colour by height: each object is split on its own.
await A.clickText('.color-plan button', '依高度換色');
await A.settle();
await A.clickText('.color-add .chip', '10 mm').catch(async () => { const chips = await A.page.$$eval('.color-add .chip', (bs) => bs.map((b) => b.innerText)); throw new Error('chips: ' + chips.join()); });
await A.settle();
const m2 = await A.read3mf();
ok('height mode: still two build items', m2.items === 2, JSON.stringify(m2));
ok('height mode: bands named per object', m2.meshes.length === 4 && m2.meshes.filter((n) => n.startsWith('第二件・')).length === 2 && m2.meshes.filter((n) => n.startsWith('模型・')).length === 2, JSON.stringify(m2.meshes));
await A.clickText('.color-plan button', '依部件分色');
await A.settle();

// The bed check is per object and names the one that is too big.
await A.page.select('header.topbar label.printer select', 'generic-180');
await A.settle();
await A.selectRow('方塊 2');
await A.typeIn('input[aria-label="寬（X）數值"]', 200);
const banner = await A.page.evaluate(() => [...document.querySelectorAll('.banner-warn')].map((b) => b.innerText).join(' | '));
ok('over-bed banner names the object', banner.includes('第二件') && banner.includes('超出') && !banner.includes('模型 '), banner);
await A.typeIn('input[aria-label="寬（X）數值"]', 30);
await A.page.select('header.topbar label.printer select', 'bambu-a2l');
await A.settle();

// Moving a body back to the default object drops the object once nobody uses it.
await A.selectRow('文字 2');
await A.page.select('select[aria-label="列印物件"]', '');
await A.settle();
ok('one row left in the object', (await A.tags()).join() === '第二件');
await A.selectRow('方塊 2');
await A.page.select('select[aria-label="列印物件"]', '');
await A.settle();
ok('unused object disappears from the select', (await A.page.$$eval('select[aria-label="列印物件"] option', (os) => os.map((o) => o.innerText))).length === 2, await A.page.$$eval('select[aria-label="列印物件"] option', (os) => os.map((o) => o.innerText).join()));
await A.page.select('select[aria-label="列印物件"]', '__new');
await A.settle();
await A.typeIn('input[aria-label="列印物件名稱"]', '岩點');
await A.selectRow('文字 2');
const id2 = await A.page.$eval('select[aria-label="列印物件"]', (s) => [...s.options].find((o) => o.innerText === '岩點')?.value);
await A.page.select('select[aria-label="列印物件"]', id2);
await A.settle();

// Saved and reopened in a clean browser: objects survive.
await A.clickText('.studio-top-actions button', '下載專案檔（.p3d.json）');
await sleep(2000);
const projFile = path.join(A.dl, fs.readdirSync(A.dl).find((f) => f.endsWith('.p3d.json')));
const saved = JSON.parse(fs.readFileSync(projFile, 'utf8'));
ok('project file carries the objects', saved.objects?.length === 1 && saved.objects[0].name === '岩點' && saved.bodies.filter((b) => b.object === saved.objects[0].id).length === 2, JSON.stringify(saved.objects));
const B = await open('B');
await (await B.page.$('input[type=file][accept=".json,application/json"]')).uploadFile(projFile);
await B.settle();
ok('reopened: tags back', (await B.tags()).join() === '岩點,岩點', (await B.tags()).join());
const m3 = await B.read3mf();
ok('reopened: two build items again', m3.items === 2 && m3.comps.map((c) => c.name).sort().join() === '岩點,模型', JSON.stringify(m3));
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
