// Phase 6 in the browser: a plate with corner countersunk holes placed by formulas (grid pattern),
// the near-edge warning, a plane split with pins → two print objects; widening the plate keeps everything aligned.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const run = Date.now().toString(36);
const dl = path.resolve('downloads-hardware', run);
fs.mkdirSync(dl, { recursive: true });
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
const settle = async () => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const add = async (label) => { await clickText('.studio-add-grid button', label); await settle(); };
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const selectRow = async (name) => { await page.evaluate((n) => [...document.querySelectorAll('.studio-tree .tree-name')].find((e) => e.innerText.trim() === n).closest('button').click(), name); await sleep(300); };
const flags = () => page.$$eval('.step-flag', (es) => es.map((e) => e.title).join(' | '));
const volume = () => page.evaluate(() => Number(document.querySelector('.hud-stats, .studio-hud, .hud')?.innerText.match(/體積\s*([\d.]+)/)?.[1]));
const read3mf = async () => {
  const stamp = (x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`;
  const before = new Set(fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).map(stamp));
  await sleep(1100);
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF'); return b && !b.disabled; }, { timeout: 60000 });
  await clickText('.hud-actions button', '匯出 3MF');
  for (let i = 0; i < 120 && !fs.readdirSync(dl).some((f) => f.endsWith('.3mf') && !before.has(stamp(f))); i++) await sleep(250);
  const f = fs.readdirSync(dl).find((x) => x.endsWith('.3mf') && !before.has(stamp(x)));
  if (!f) throw new Error('no new 3mf');
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']);
  return { meshes: [...xml.matchAll(/<object id="\d+" type="model" name="([^"]+)" pid="1"/g)].map((m) => m[1]), items: (xml.match(/<item /g) || []).length, comps: [...xml.matchAll(/<object id="\d+" type="model" name="([^"]+)"><components>/g)].map((m) => m[1]) };
};

// Plate 寬 × 40 × 6 driven by a variable.
await add('方塊');
await clickText('button', '＋ 新增變數');
await typeIn('input[aria-label="變數 1 名稱"]', '寬');
await typeIn('input[aria-label="寬 的值或公式"]', 60);
await selectRow('方塊 1');
await typeIn('input[aria-label="寬（X）數值"]', '寬');
await typeIn('input[aria-label="深（Y）數值"]', 40); // the default depth is 20
await typeIn('input[aria-label="高（Z）數值"]', 6);
const v0 = await volume();
// Countersunk M3 holes at the corners: a 2×2 grid starting at (−寬/2+6, −14) on the top surface (z = 6), pitch 寬−12 × 28.
await add('螺絲孔／磁鐵');
ok('pocket defaults to a cut', (await page.$eval('.studio-tree li.active .op', (e) => e.innerText)) === '挖');
await page.select('#param-shape-type', 'countersink'); await settle();
ok('summary line names the pocket', (await page.$$eval('.studio-inspector .help', (es) => es.map((e) => e.innerText).join(' '))).includes('M3 錐形沉頭'));
await typeIn('input[aria-label="X數值"]', '-寬/2+6');
await typeIn('input[aria-label="Y數值"]', -14);
await typeIn('input[aria-label="Z數值"]', 6);
await page.select('#param-copy-pattern, select[id$="copy-pattern"]', 'grid').catch(async () => { await page.evaluate(() => { const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'grid')); s.value = 'grid'; s.dispatchEvent(new Event('change', { bubbles: true })); }); });
await settle();
await typeIn('input[aria-label="數量數值"], input[aria-label="數量"]', 2).catch(() => {});
await typeIn('input[aria-label="每份間隔 X數值"]', '寬-12');
await typeIn('input[aria-label="每份間隔 Y數值"]', 28);
const v1 = await volume();
ok('four holes removed material', v1 < v0 - 0.05, `${v0} → ${v1}`);
ok('no warnings with 6 mm from the edge', !(await flags()).includes('孔邊'), await flags());
// Move the grid 4 mm closer to the edge: the wall check speaks up.
await typeIn('input[aria-label="X數值"]', '-寬/2+2.5');
ok('hole 2.5 mm from the edge → wall warning (< 1.5 mm left beside the Ø6 head)', (await flags()).includes('孔邊離零件外緣不到 1.5'), await flags());
await typeIn('input[aria-label="X數值"]', '-寬/2+6');
// Widen the plate: the holes follow through the formulas (still 4 holes, no warning).
await typeIn('input[aria-label="寬 的值或公式"]', 100);
const v2 = await volume();
ok('wider plate: holes still at the corners (volume grows by the slab, holes unchanged)', Math.abs((v2 - v1) - (40 * 40 * 6) / 1000) < 0.2 && !(await flags()).includes('孔邊'), `${v1} → ${v2} ${await flags()}`);

// Split the plate horizontally at z = 3 with 2 pins: two print objects in the 3MF.
await add('分割');
await typeIn('input[aria-label="Z數值"]', 3);
const m1 = await read3mf();
ok('split: two build items (plate lower + upper as its own object)', m1.items === 2 && m1.meshes.some((n) => n === '方塊 1') && m1.meshes.some((n) => n === '方塊 1・分割 1'), JSON.stringify(m1));
ok('no step complaints', !(await flags()).includes('✕') && !(await flags()).includes('切面'), await flags());
// Magnets instead of pins still gives two objects.
await page.select('#param-shape-join', 'magnets'); await settle();
const m2 = await read3mf();
ok('magnet join: still two objects', m2.items === 2);
// Plane above the part: warning, one object again.
await typeIn('input[aria-label="Z數值"]', 30);
ok('plane misses → warning', (await flags()).includes('沒有穿過'), await flags());
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
