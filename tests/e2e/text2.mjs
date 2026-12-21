// Text bodies: arc layout, bold with its warnings, shrink-to-fit notes, and an
// imported font that survives save → open in a clean browser.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
const base = 'http://localhost:3123';
const run = Date.now().toString(36);
const SYSTEM_FONT = 'C:/Windows/Fonts/arial.ttf';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
async function open(name) {
  const ctx = await browser.createBrowserContext();
  const dl = path.resolve('downloads-text2', `${run}-${name}`);
  fs.mkdirSync(dl, { recursive: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`${name} [pageerror] ${e.message}`));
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
    notes: () => page.$$eval('.step-flag', (es) => es.map((e) => e.title).join(' | ')),
    size: () => page.evaluate(() => document.querySelector('.hud-stats, .studio-hud, .hud')?.innerText.match(/尺寸\s*([\d.]+) × ([\d.]+) × ([\d.]+)/)?.slice(1, 4).map(Number) ?? null),
    exportOn: () => page.$$eval('.hud-actions button', (bs) => bs.every((b) => !b.disabled)),
  };
  return h;
}

const A = await open('A');
await A.add('文字');
await A.typeIn('#param-shape-text', 'Hello');
const straight = await A.size();
ok('straight text builds', straight && straight[0] > 20 && straight[2] === 2, JSON.stringify(straight));

// Arc: the footprint becomes about 2R wide and the text sits above the origin.
await A.typeIn('input[aria-label="弧形半徑數值"]', 30);
const arc = await A.size();
ok('arc text: footprint spans the arc', arc && arc[0] > straight[0] - 2 && arc[1] > 8 && arc[1] < 30, JSON.stringify(arc));
ok('arc text: no notes', (await A.notes()) === '', await A.notes());
await A.page.select('select[id$="shape-arcSide"], #param-shape-arcSide', 'bottom').catch(() => {});
await A.settle();
await A.typeIn('input[aria-label="弧形半徑數值"]', 0);

// Bold: counters filled is flagged; mild bold is not.
await A.typeIn('#param-shape-text', '口O8');
await A.typeIn('input[aria-label="加粗數值"]', 2);
ok('heavy bold: counters filled → step warning', (await A.notes()).includes('內孔被填掉'), await A.notes());
ok('… warnings do not block export', await A.exportOn());
await A.typeIn('input[aria-label="加粗數值"]', 0.2);
ok('mild bold: no warning', (await A.notes()) === '', await A.notes());
await A.typeIn('input[aria-label="加粗數值"]', 0);

// Shrink to fit.
await A.typeIn('#param-shape-text', 'Evangelina Montgomery');
const wide = await A.size();
await A.typeIn('input[aria-label="限寬（自動縮小）數值"]', 60);
const fitted = await A.size();
ok('fit 60 mm: narrower than 60 and a note about the new size', fitted[0] <= 60.1 && fitted[0] < wide[0] && (await A.notes()).includes('字級 10 →'), `${JSON.stringify(wide)} → ${JSON.stringify(fitted)} ${await A.notes()}`);
await A.typeIn('input[aria-label="限寬（自動縮小）數值"]', 20);
ok('fit 20 mm at min size 4: says it does not fit', (await A.notes()).includes('文字放不下'), await A.notes());
ok('… still exportable (a warning)', await A.exportOn());
await A.typeIn('input[aria-label="限寬（自動縮小）數值"]', 0);

// Imported font.
if (fs.existsSync(SYSTEM_FONT)) {
  await A.typeIn('#param-shape-text', 'Amy');
  const before = await A.size();
  await (await A.page.$('input[aria-label="字型檔"]')).uploadFile(SYSTEM_FONT);
  await A.settle();
  const sel = await A.page.$eval('#text-font', (s) => s.options[s.selectedIndex].innerText);
  ok('imported font selected', sel === 'arial.ttf', sel);
  const after = await A.size();
  ok('text re-laid out with the new font', after && Math.abs(after[0] - before[0]) > 0.3, `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  ok('no notes with the imported font', (await A.notes()) === '', await A.notes());
  await A.clickText('.studio-top-actions button', '下載專案檔（.p3d.json）');
  await sleep(2000);
  const projFile = path.join(A.dl, fs.readdirSync(A.dl).find((f) => f.endsWith('.p3d.json')));
  const saved = JSON.parse(fs.readFileSync(projFile, 'utf8'));
  ok('project file packs the font', Object.values(saved.assets?.meshes ?? {}).some((m) => m.name === 'arial.ttf'), Object.keys(saved.assets?.meshes ?? {}).length);
  const B = await open('B');
  await (await B.page.$('input[type=file][accept=".json,application/json"]')).uploadFile(projFile);
  await B.settle();
  await B.page.evaluate(() => document.querySelector('.studio-tree .tree-main').click());
  await sleep(300);
  ok('clean browser: font restored, same footprint, no notes', (await B.page.$eval('#text-font', (s) => s.options[s.selectedIndex].innerText)) === 'arial.ttf' && JSON.stringify(await B.size()) === JSON.stringify(after) && (await B.notes()) === '', `${await B.size()} ${await B.notes()}`);
  // Switching back to the built-in font works too.
  await B.page.select('#text-font', 'noto-sans-tc-bold');
  await B.settle();
  ok('back to the built-in font', JSON.stringify(await B.size()) === JSON.stringify(before), JSON.stringify(await B.size()));
} else console.log('skip: no system font at ' + SYSTEM_FONT);
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
