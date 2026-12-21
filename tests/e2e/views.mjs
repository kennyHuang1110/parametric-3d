// UI-04: standard views and view cube, double-click focus, selection outline with lengths.
// Acceptance: the plate coaster's top view shows both arcs of text; switching views never
// changes the model or the exported coordinates.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const dl = path.resolve('downloads-views', Date.now().toString(36));
fs.mkdirSync(dl, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
async function open(url, vp = [1366, 768]) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${url}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`${url} [pageerror] ${e.message}`));
  await page.setViewport({ width: vp[0], height: vp[1] });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
  await page.goto(base + url, { waitUntil: 'networkidle0' });
  return page;
}
const settle = async (page) => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中') && !document.querySelector('.print-status')?.innerText.includes('更新模型中'), { timeout: 60000 }).catch(() => {}); await sleep(500); };
const cam = (page) => page.$eval('canvas', (c) => ({ view: c.dataset.view ?? '', target: c.dataset.target ?? '' }));
const pick = async (page, v) => { await page.click(`.view-cube [data-view="${v}"]`); await sleep(500); };
const model3mf = async (page) => {
  const stamp = (x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`;
  const before = new Set(fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).map(stamp));
  await sleep(1100);
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF'); return b && !b.disabled; }, { timeout: 60000 });
  await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click());
  for (let i = 0; i < 120 && !fs.readdirSync(dl).some((f) => f.endsWith('.3mf') && !before.has(stamp(f))); i++) await sleep(250);
  const f = fs.readdirSync(dl).find((x) => x.endsWith('.3mf') && !before.has(stamp(x)));
  return strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']);
};
/** Bounding box of gold-ish text pixels in a canvas screenshot (the coaster's lettering). */
async function goldBox(page) {
  const png = await page.$eval('canvas', (c) => c.toDataURL('image/png'));
  return page.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const cv = new OffscreenCanvas(img.width, img.height); const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1, n = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4, r = d[i], gg = d[i + 1], b = d[i + 2];
      if (r > 150 && gg > 110 && b < 140 && r - b > 50) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (!n) return null;
    // Gold in the upper and in the lower third of that box: both arcs are visible.
    let top = 0, bottom = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = (y * img.width + x) * 4, r = d[i], gg = d[i + 1], b = d[i + 2];
      if (r > 150 && gg > 110 && b < 140 && r - b > 50) { if (y < y0 + (y1 - y0) / 3) top++; else if (y > y1 - (y1 - y0) / 3) bottom++; }
    }
    return { w: x1 - x0, h: y1 - y0, n, top, bottom };
  }, png);
}

// ---------- Plate coaster: top view shows both arcs; views never change the export ----------
{
  const page = await open('/t/plate-coaster');
  await page.waitForSelector('.hud dd', { timeout: 60000 });
  await settle(page);
  ok('view cube shows', !!(await page.$('.view-cube')));
  const before = await model3mf(page);
  const iso = await goldBox(page);
  await pick(page, 'top');
  ok('top face → top view', (await cam(page)).view === 'top', JSON.stringify(await cam(page)));
  ok('top face marked as the current view', await page.$eval('.view-cube [data-view="top"]', (e) => e.getAttribute('aria-pressed') === 'true'));
  const top = await goldBox(page);
  ok('top view: both arcs of text visible (lettering above and below)', top && top.top > 40 && top.bottom > 40, JSON.stringify(top));
  ok('top view: the lettering spans a round area (not squashed as in the default view)', top && iso && top.h / top.w > 0.75 && top.h / top.w > (iso.h / iso.w) + 0.2, `top ${JSON.stringify(top)} iso ${JSON.stringify(iso)}`);
  await pick(page, 'front'); ok('front face → front view', (await cam(page)).view === 'front');
  await pick(page, 'right'); ok('right face → right view', (await cam(page)).view === 'right');
  await pick(page, 'iso'); ok('等角 → iso view', (await cam(page)).view === 'iso');
  await page.evaluate(() => document.querySelector('.view-cube [data-view="top"]').focus()); await page.keyboard.press('Enter'); await sleep(500);
  ok('cube faces work from the keyboard', (await cam(page)).view === 'top');
  const after = await model3mf(page);
  ok('switching views leaves the 3MF unchanged (same coordinates)', before === after, `${before.length} vs ${after.length}`);
  await page.click('.view-cube-buttons button[aria-pressed]:not([data-view])');
  await sleep(400);
  const dims = await page.$$eval('.dim-label span', (es) => es.map((e) => e.innerText));
  ok('尺寸: whole-model lengths shown', dims.join() === 'X 100.0 mm,Y 100.0 mm,Z 5.0 mm', dims.join());
  await page.evaluate(() => [...document.querySelectorAll('.view-cube button')].find((b) => b.innerText.trim() === '重設視角').click());
  await sleep(500);
  ok('重設視角 leaves the standard views (back to the default angle)', (await cam(page)).view === '');
  await page.close();
}

// ---------- Studio: selection outline, number keys, double-click focus ----------
{
  const page = await open('/studio');
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  const add = async (l) => { await page.evaluate((l) => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === l).click(), l); await settle(page); };
  await add('方塊');
  await add('方塊');
  await page.click('input[aria-label="X數值"]', { clickCount: 3 }); await page.keyboard.type('80'); await page.keyboard.press('Enter'); await settle(page);
  const dims = await page.$$eval('.dim-label span', (es) => es.map((e) => e.innerText));
  ok('selected body outlined with its lengths', dims.join() === 'X 30.0 mm,Y 20.0 mm,Z 10.0 mm', dims.join());
  // Number keys (with focus on the page, not in a field).
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('7'); await sleep(500);
  ok('7 → top view', (await cam(page)).view === 'top');
  await page.keyboard.press('1'); await sleep(500);
  ok('1 → front view', (await cam(page)).view === 'front');
  await page.keyboard.press('7'); await sleep(500);
  const t0 = (await cam(page)).target;
  // Double-click the second box (at x = 80): find it on screen through its X label (near edge midpoint), then step into the box.
  const lab = await page.$eval('.dim-label [data-axis="x"]', (e) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse.click(lab[0], lab[1] - 18, { clickCount: 2 });
  await sleep(700);
  const c1 = await cam(page);
  ok('double-click focuses that body (orbit centre moves onto it)', c1.target.startsWith('80.0,') && c1.target !== t0, `${t0} → ${c1.target}`);
  ok('double-click keeps the viewing direction', c1.view === 'top', c1.view);
  ok('typing digits in a field does not move the camera', await (async () => { await page.click('input[aria-label="X數值"]', { clickCount: 3 }); await page.keyboard.type('0'); await sleep(300); const v = (await cam(page)).view; await page.keyboard.press('Escape'); return v === 'top'; })());
  await page.close();
}

// ---------- Phone: the cube stays inside the preview, clear of the action bar ----------
{
  const page = await open('/t/name-tag', [390, 844]);
  await page.waitForSelector('.hud dd', { timeout: 60000 });
  await settle(page);
  const r = await page.evaluate(() => { const a = document.querySelector('.view-cube').getBoundingClientRect(), s = document.querySelector('.stage').getBoundingClientRect(), b = document.querySelector('.actionbar').getBoundingClientRect(); return { inStage: a.top >= s.top && a.bottom <= s.bottom + 1 && a.right <= s.right + 1, clear: a.bottom <= b.top }; });
  ok('phone: cube inside the preview and clear of the action bar', r.inStage && r.clear, JSON.stringify(r));
  await page.close();
}
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
