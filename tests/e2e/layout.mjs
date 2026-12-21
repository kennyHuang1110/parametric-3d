// UI layout acceptance (docs/UIUX.md T01, T04, T05 and the measurements in §5):
// no horizontal scrolling, a short single-line top bar, the selected text field
// visible without scrolling, the check status and the 3MF button on screen.
// SHOTS=dir also saves a screenshot of every case (for before/after comparisons).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const base = 'http://localhost:3123';
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const metrics = [];

async function open(url, [w, h], mobile = false) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${url}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`${url} [pageerror] ${e.message}`));
  await page.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
  await page.goto(base + url, { waitUntil: 'networkidle0' });
  return page;
}
const settle = async (page) => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(400); };
/** Page-level measurements: overflow, top bar, title lines, export button and status visibility. */
const measure = (page) =>
  page.evaluate(() => {
    const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), h: Math.round(b.height), w: Math.round(b.width) }; };
    const vis = (b) => !!b && b.h > 0 && b.top >= 0 && b.bottom <= innerHeight + 1 && b.left >= 0 && b.right <= innerWidth + 1;
    const title = document.querySelector('.topbar h1');
    const lh = title ? parseFloat(getComputedStyle(title).lineHeight) || 20 : 20;
    const exp = [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === '匯出 3MF' && b.offsetParent);
    const eb = exp ? exp.getBoundingClientRect() : null;
    const status = r('.print-status');
    return {
      vw: innerWidth, vh: innerHeight,
      scrollW: document.documentElement.scrollWidth,
      topbar: r('.topbar'),
      titleLines: title ? Math.round(title.getBoundingClientRect().height / lh) : 0,
      exportVisible: !!eb && eb.height > 0 && eb.top >= 0 && eb.bottom <= innerHeight + 1 && eb.right <= innerWidth + 1,
      exportBox: eb ? { top: Math.round(eb.top), bottom: Math.round(eb.bottom) } : null,
      statusVisible: vis(status),
      canvas: r('canvas'),
    };
  });
// On mobile emulation innerWidth grows with any overflow, so compare with the requested width.
const check = (name, m, width, { topMax = 64 } = {}) => {
  metrics.push({ name, width, ...m });
  ok(`${name}: no horizontal scroll`, m.scrollW <= width + 1 && m.vw <= width + 1, `scrollWidth ${m.scrollW}, innerWidth ${m.vw} / ${width}`);
  ok(`${name}: top bar ≤ ${topMax} px, title on one line`, m.topbar && m.topbar.h <= topMax && m.titleLines <= 1, `bar ${m.topbar?.h}px, title lines ${m.titleLines}`);
  ok(`${name}: 匯出 3MF on screen`, m.exportVisible, JSON.stringify(m.exportBox));
  ok(`${name}: print status on screen`, m.statusVisible);
  ok(`${name}: canvas has room`, m.canvas && m.canvas.w >= 200 && m.canvas.h >= 180, JSON.stringify(m.canvas));
};
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });

const VIEWPORTS = [
  ['desk-1366', [1366, 768], false],
  ['tablet-1024', [1024, 768], false],
  ['phone-390', [390, 844], true],
  ['phone-360', [360, 800], true],
];

// T02/T03-style: template pages, quick fields and export on the first screen.
for (const [tpl, field] of [['name-tag', 'text'], ['plate-coaster', 'topText']]) {
  for (const [vname, vp, mobile] of VIEWPORTS) {
    const page = await open(`/t/${tpl}`, vp, mobile);
    await page.waitForSelector('.hud dd', { timeout: 60000 }).catch(() => {});
    await sleep(800);
    const m = await measure(page);
    check(`${tpl} ${vname}`, m, vp[0]);
    // The main text field is reachable on the first screen of its panel (no page scroll needed on desktop).
    const f = await page.evaluate((id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), shown: !!e.offsetParent }; }, `param-${field}`);
    if (!mobile) ok(`${tpl} ${vname}: main text field visible without scrolling`, f && f.shown && f.top >= 0 && f.bottom <= vp[1], JSON.stringify(f));
    await shot(page, `${tpl}-${vname}`);
    await page.close();
  }
}

// T01: studio with a box, a cylinder and a text; the text field shows at once and typing does not trigger shortcuts.
for (const [vname, vp, mobile] of VIEWPORTS) {
  const page = await open('/studio', vp, mobile);
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  const add = async (label) => { await page.evaluate((l) => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === l).click(), label); await settle(page); };
  // On narrow layouts the add buttons live in the 物件 tab.
  await page.evaluate(() => document.querySelector('[data-pane-tab="objects"]')?.click());
  await add('方塊');
  await page.evaluate(() => document.querySelector('[data-pane-tab="objects"]')?.click());
  await add('圓柱');
  await page.evaluate(() => document.querySelector('[data-pane-tab="objects"]')?.click());
  await add('文字');
  const m = await measure(page);
  check(`studio ${vname}`, m, vp[0]);
  const f = await page.evaluate(() => { const e = document.getElementById('param-shape-text'); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), shown: !!e.offsetParent }; });
  ok(`studio ${vname}: selected text's input fully visible`, f && f.shown && f.top >= 0 && f.bottom <= vp[1], JSON.stringify(f));
  if (f?.shown) {
    const mode0 = await page.evaluate(() => document.querySelector('.gizmo-bar button.on, .gizmo-bar [aria-pressed="true"]')?.innerText ?? '');
    await page.click('#param-shape-text', { clickCount: 3 });
    await page.keyboard.type('Sherwood Rex');
    await page.keyboard.press('Enter');
    await settle(page);
    const mode1 = await page.evaluate(() => document.querySelector('.gizmo-bar button.on, .gizmo-bar [aria-pressed="true"]')?.innerText ?? '');
    const rows = await page.$$eval('.studio-tree > ol > li', (ls) => ls.length);
    ok(`studio ${vname}: typing W/E/R/D in the text field triggers no shortcut`, mode0 === mode1 && rows === 3, `${mode0}→${mode1}, rows ${rows}`);
  }
  await shot(page, `studio-${vname}`);
  await page.close();
}

// T04: resize desktop → phone → landscape without reloading.
{
  const page = await open('/t/name-tag', [1366, 768]);
  await page.waitForSelector('.hud dd', { timeout: 60000 }).catch(() => {});
  for (const [vname, vp, mobile] of [['resize-390', [390, 844], true], ['resize-landscape', [844, 390], true], ['resize-back', [1366, 768], false]]) {
    await page.setViewport({ width: vp[0], height: vp[1], isMobile: mobile, hasTouch: mobile });
    await sleep(700);
    const m = await measure(page);
    metrics.push({ name: `name-tag ${vname}`, ...m });
    ok(`name-tag ${vname}: no horizontal scroll`, m.scrollW <= vp[0] + 1 && m.vw <= vp[0] + 1, `${m.scrollW}/${m.vw} vs ${vp[0]}`);
    ok(`name-tag ${vname}: canvas follows the window`, m.canvas && m.canvas.w <= vp[0] && m.canvas.w >= Math.min(200, vp[0] - 40), JSON.stringify(m.canvas));
    if (vname !== 'resize-landscape') ok(`name-tag ${vname}: 匯出 3MF on screen`, m.exportVisible, JSON.stringify(m.exportBox));
    await shot(page, `name-tag-${vname}`);
  }
  await page.close();
}

if (shots) fs.writeFileSync(path.join(shots, 'metrics.json'), JSON.stringify(metrics, null, 1));
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
