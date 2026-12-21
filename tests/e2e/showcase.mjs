// UI-08: showcase mode. Background, lighting and finish change the picture only; grid and
// editing controls are hidden; leaving puts everything back; the exported model never changes.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const dl = path.resolve('downloads-showcase', Date.now().toString(36));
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
  page.on('dialog', (d) => d.accept());
  await page.setViewport({ width: vp[0], height: vp[1], ...(vp[0] < 768 ? { isMobile: true, hasTouch: true } : {}) });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
  await page.goto(base + url, { waitUntil: 'networkidle0' });
  return page;
}
const settle = async (page) => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中') && !document.querySelector('.print-status')?.innerText.includes('更新模型中'), { timeout: 60000 }).catch(() => {}); await sleep(500); };
const clickText = (page, sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const lookTag = (page) => page.$eval('.stage canvas', (c) => c.dataset.look ?? '');
/** Pixels of the WebGL canvas: a corner and the centre, as [r, g, b, a]. */
const px = (page) => page.$eval('.stage canvas', (c) => {
  const k = document.createElement('canvas'); k.width = c.width; k.height = c.height;
  const g = k.getContext('2d'); g.drawImage(c, 0, 0);
  const at = (x, y) => [...g.getImageData(x, y, 1, 1).data];
  return { corner: at(6, 6), centre: at(c.width >> 1, c.height >> 1), w: c.width, h: c.height };
});
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const close = (p, h, t = 6) => hex(h).every((v, i) => Math.abs(p[i] - v) <= t);
const newFile = async (ext, before) => { for (let i = 0; i < 120; i++) { const f = fs.readdirSync(dl).find((x) => x.endsWith(ext) && !before.has(`${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`)); if (f) { await sleep(300); return f; } await sleep(250); } return null; };
const stamps = () => new Set(fs.readdirSync(dl).map((x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`));
const model3mf = async (page) => {
  const before = stamps();
  await sleep(1100);
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF'); return b && !b.disabled; }, { timeout: 60000 });
  await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click());
  const f = await newFile('.3mf', before);
  return strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, f))))['3D/3dmodel.model']);
};
const choose = async (page, key, value) => { await page.select(`.showcase-bar select[data-show="${key}"]`, value); await sleep(500); };

// ---------- template page ----------
{
  const page = await open('/t/name-tag');
  await page.waitForSelector('#param-text');
  await settle(page);
  const model0 = await model3mf(page);
  const p0 = await px(page);
  ok('editing: dark backdrop, no look tag', close(p0.corner, '#1b1d22', 14) && (await lookTag(page)) === '', JSON.stringify(p0.corner));

  await page.click('.view-cube .view-show');
  await sleep(600);
  ok('展示 opens the bar', !!(await page.$('.showcase-bar')) && (await page.$eval('.ws', (e) => e.dataset.show)) === 'true');
  ok('default look: light backdrop, soft light, plain finish, no grid', (await lookTag(page)) === 'light|soft|plain|nogrid', await lookTag(page));
  const p1 = await px(page);
  ok('the backdrop is the light grey, edge to edge (no grid lines at the corner)', close(p1.corner, '#e6e8ec'), JSON.stringify(p1.corner));
  ok('the model keeps its print colour under the same light and finish', p0.centre.every((v, i) => Math.abs(v - p1.centre[i]) <= 3), `${p0.centre} vs ${p1.centre}`);
  ok('the view cube stays, without 展示 and 尺寸', !!(await page.$('.view-cube [data-view="top"]')) && !(await page.$('.view-cube .view-show')) && !(await page.$$eval('.view-cube-buttons button', (bs) => bs.some((b) => b.innerText.trim() === '尺寸'))));

  await choose(page, 'background', 'warm');
  ok('背景 暖白', close((await px(page)).corner, '#f3ede2'), JSON.stringify((await px(page)).corner));
  await choose(page, 'finish', 'silk');
  const pSilk = await px(page);
  await choose(page, 'light', 'side');
  const pSide = await px(page);
  ok('材質 and 燈光 change how the model is lit', (await lookTag(page)) === 'warm|side|silk|nogrid' && pSide.centre.some((v, i) => Math.abs(v - pSilk.centre[i]) > 3), `${p1.centre} → ${pSilk.centre} → ${pSide.centre}`);
  ok('…but not the backdrop', close(pSide.corner, '#f3ede2'));
  await page.click('.showcase-grid input');
  await sleep(400);
  ok('格線 can be turned on', (await lookTag(page)).endsWith('|grid'));
  await page.click('.showcase-grid input');
  await sleep(300);

  // The exported model is the same file content while dressed up.
  const model1 = await model3mf(page);
  ok('3MF in showcase is identical to before', model1 === model0, `${model0.length} vs ${model1.length}`);

  // Picture: transparent PNG at the canvas size, named after the design.
  await choose(page, 'background', 'none');
  const before = stamps();
  await clickText(page, '.showcase-actions button', '下載成品圖');
  const png = await newFile('.png', before);
  ok('picture downloaded, named after the template', png === '名牌 鑰匙圈-成品圖.png', String(png));
  const info = png && await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const k = document.createElement('canvas'); k.width = img.naturalWidth; k.height = img.naturalHeight;
    const g = k.getContext('2d'); g.drawImage(img, 0, 0);
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data];
    return { w: img.naturalWidth, h: img.naturalHeight, corner: at(6, 6), centre: at(img.naturalWidth >> 1, img.naturalHeight >> 1) };
  }, fs.readFileSync(path.join(dl, png)).toString('base64'));
  const size = await px(page);
  ok('picture is the canvas size', info && info.w === size.w && info.h === size.h, JSON.stringify(info));
  ok('transparent backdrop: corner alpha 0, the model opaque', info && info.corner[3] === 0 && info.centre[3] === 255, JSON.stringify(info));

  // Settings are remembered; the mode itself is not.
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#param-text');
  await settle(page);
  ok('after a reload the page is back in editing', !(await page.$('.showcase-bar')) && (await lookTag(page)) === '');
  await page.click('.view-cube .view-show');
  await sleep(600);
  ok('…and showcase remembers the last look', (await lookTag(page)) === 'none|side|silk|nogrid', await lookTag(page));
  await choose(page, 'background', 'light'); await choose(page, 'light', 'soft'); await choose(page, 'finish', 'plain');

  // Leaving: everything as it was.
  await page.evaluate(() => document.body.focus());
  await page.keyboard.press('Escape');
  await sleep(600);
  const p2 = await px(page);
  ok('Esc leaves showcase', !(await page.$('.showcase-bar')) && (await lookTag(page)) === '' && !(await page.$eval('.ws', (e) => e.dataset.show)));
  ok('editing look is back: same backdrop and model pixels as before', p2.corner.join() === p0.corner.join() && p2.centre.every((v, i) => Math.abs(v - p0.centre[i]) <= 2), `${p0.corner}/${p0.centre} vs ${p2.corner}/${p2.centre}`);
  ok('展示 and 尺寸 buttons are back', !!(await page.$('.view-cube .view-show')) && (await page.$$eval('.view-cube-buttons button', (bs) => bs.some((b) => b.innerText.trim() === '尺寸'))));
  ok('3MF after leaving is identical', (await model3mf(page)) === model0);
  ok('the colour params were never touched', (await page.$eval('#param-plateColor', (e) => e.value)) === '#2f3b52');
  await page.close();
}

// ---------- studio: controls hidden, keys inert, selection and project untouched ----------
{
  const page = await open('/studio');
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  for (const k of ['方塊', '圓柱']) { await clickText(page, '.studio-add-grid button', k); await settle(page); }
  const active = () => page.$eval('.studio-tree li.active .tree-name', (e) => e.innerText).catch(() => null);
  const project = () => page.evaluate(() => localStorage.getItem('p3d:studio'));
  const sel0 = await active();
  await sleep(1200);
  const proj0 = await project();
  const pEdit = await px(page);
  ok('editing: a body is selected, toolbar visible', sel0 === '圓柱 1' && (await page.$eval('.gizmo-bar', (e) => getComputedStyle(e).display)) !== 'none');
  await page.click('.view-cube .view-show');
  await sleep(700);
  ok('showcase: toolbar hidden, light backdrop', (await page.$eval('.gizmo-bar', (e) => getComputedStyle(e).display)) === 'none' && close((await px(page)).corner, '#e6e8ec'), JSON.stringify((await px(page)).corner));
  // Keys that edit must do nothing while nothing is shown as selected.
  await page.evaluate(() => document.body.focus());
  await page.keyboard.press('Delete');
  await page.keyboard.down('Control'); await page.keyboard.press('d'); await page.keyboard.up('Control');
  await page.keyboard.press('r');
  await sleep(500);
  ok('Delete / Ctrl+D / R do nothing in showcase', (await page.$$('.studio-tree > ol > li')).length === 2);
  // Clicking the model or empty space does not change the selection.
  const box = await (await page.$('.stage canvas')).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + 40, box.y + box.height - 40);
  await sleep(400);
  ok('clicks in the preview leave the selection alone', (await active()) === sel0, await active());
  // Orbiting still works.
  const cam0 = await page.$eval('.stage canvas', (c) => c.dataset.cam);
  await page.mouse.move(box.x + 300, box.y + 400); await page.mouse.down(); await page.mouse.move(box.x + 380, box.y + 430, { steps: 5 }); await page.mouse.up();
  await sleep(500);
  ok('the camera can still be turned', (await page.$eval('.stage canvas', (c) => c.dataset.cam)) !== cam0);
  await clickText(page, '.showcase-actions button', '離開展示');
  await sleep(700);
  await sleep(1200);
  ok('離開展示: toolbar back, same selection, same project', (await page.$eval('.gizmo-bar', (e) => getComputedStyle(e).display)) !== 'none' && (await active()) === sel0 && (await project()) === proj0);
  ok('editing backdrop is back', close((await px(page)).corner, '#1b1d22', 14) && pEdit.corner.join() === (await px(page)).corner.join());
  await page.keyboard.press('Escape');
  await sleep(300);
  ok('Esc after leaving works as before (deselects)', (await active()) === null);
  await page.close();
}

// ---------- phone ----------
{
  const page = await open('/t/plate-coaster', [390, 844]);
  await page.waitForSelector('.stage canvas');
  await settle(page);
  await page.evaluate(() => document.querySelector('.view-cube .view-show').click());
  await sleep(600);
  const m = await page.evaluate(() => {
    const r = document.querySelector('.showcase-bar').getBoundingClientRect();
    const bs = [...document.querySelectorAll('.showcase-actions button')].map((b) => b.getBoundingClientRect());
    return { sw: document.documentElement.scrollWidth, left: r.left, right: r.right, minH: Math.min(...bs.map((b) => b.height)), inside: bs.every((b) => b.left >= 0 && b.right <= 390) };
  });
  ok('phone: the bar fits, no page scroll', m.sw <= 390 && m.left >= 0 && m.right <= 390, JSON.stringify(m));
  ok('phone: buttons at least 44 px tall and on screen', m.minH >= 44 && m.inside, JSON.stringify(m));
  await page.close();
}

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
