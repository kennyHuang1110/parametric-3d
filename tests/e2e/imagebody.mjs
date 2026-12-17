import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (ms = 900) => { await sleep(ms); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(300); };
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(1200); };
const proj = () => page.evaluate(() => JSON.parse(localStorage.getItem('p3d:studio')));
const roles = () => page.$$eval('.region-svg path', (ps) => ps.map((p) => `${p.dataset.kind}:${p.dataset.role}`));
const clickPic = async (u, v) => {
  const pt = await page.evaluate((u, v) => {
    const svg = document.querySelector('.region-svg'); svg.scrollIntoView({ block: 'center' });
    const [x0, y0, w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
    const p = new DOMPoint(x0 + u * w, y0 + v * h).matrixTransform(svg.getScreenCTM());
    return [p.x, p.y];
  }, u, v);
  await page.mouse.click(pt[0], pt[1]); await settle(1200);
};
const parts = () => page.$$eval('.estimate-parts li', (ls) => ls.map((l) => l.innerText.replace(/\s+/g, ' ')));
const hud = () => page.$eval('.hud dl', (e) => e.innerText.replace(/\s+/g, ' '));

await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await clickText('.studio-add-grid button', '圖片'); await settle(2000);
await page.waitForSelector('.region-svg path', { timeout: 30000 }); await sleep(500);
ok('leaf regions', JSON.stringify(await roles()) === JSON.stringify(['ink:part', 'hole:flat']), JSON.stringify(await roles()));
ok('two parts (plate + second colour)', (await parts()).length === 2, JSON.stringify(await parts()));
// Veins raised in the second colour, leaf flat.
await page.select('#region-role', 'part');
await clickPic(0.5, 0.47);
await page.select('#region-role', 'flat');
await clickPic(0.65, 0.6);
ok('picked', JSON.stringify(await roles()) === JSON.stringify(['ink:flat', 'hole:part']), JSON.stringify(await roles()));
ok('stored picks', (await proj()).bodies[0].shape.regions.length === 2);
const before = await hud();
// Name text on top.
await clickText('.studio-add-grid button', '文字'); await settle(1500);
await typeIn('#param-shape-text', 'Sherry');
await typeIn('input[aria-label="字級數值"]', 6);
await typeIn('input[aria-label="厚度數值"]', 1);
await typeIn('input[aria-label="Y數值"]', -14);
await typeIn('input[aria-label="Z數值"]', 2.4);
console.log('parts now', JSON.stringify(await parts()));
// Width of the picture doubles: the relief follows.
await page.evaluate(() => [...document.querySelectorAll('.studio-tree .tree-main')][0].click()); await settle(500);
await typeIn('input[aria-label="寬度數值"]', 80);
const after = await hud();
console.log('hud', before, '→', after);
ok('picks kept after resize', JSON.stringify(await roles()) === JSON.stringify(['ink:flat', 'hole:part']));
await page.screenshot({ path: path.join(out, 'imagebody.png') });
// 3MF: one object, three parts, colours.
const dir = path.resolve('downloads-image'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
await clickText('.hud-actions button', '匯出 3MF'); await sleep(2500);
const f = fs.readdirSync(dir).find((x) => x.endsWith('.3mf'));
const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dir, f))))['3D/3dmodel.model']);
const names = [...xml.matchAll(/<object id="\d+" type="model" name="([^"]+)" pid/g)].map((m) => m[1]);
const colors = [...xml.matchAll(/displaycolor="([^"]+)"/g)].map((m) => m[1]);
ok('3mf parts', names.length === 3 && names.some((n) => n.endsWith('另一色')) && names.includes('文字 1'), JSON.stringify(names));
ok('3mf one object of components', (xml.match(/<component /g) || []).length === 3 && (xml.match(/<item /g) || []).length === 1);
console.log('colors', colors.join(' '));
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
