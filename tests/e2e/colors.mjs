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
const dir = path.resolve('downloads-colors');
const export3mf = async () => {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  await clickText('.hud-actions button', '匯出 3MF'); await sleep(2500);
  const f = fs.readdirSync(dir).find((x) => x.endsWith('.3mf'));
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(path.join(dir, f))))['3D/3dmodel.model']);
  return { names: [...xml.matchAll(/<object id="\d+" type="model" name="([^"]+)" pid/g)].map((m) => m[1]), colors: [...xml.matchAll(/displaycolor="([^"]+)"/g)].map((m) => m[1]) };
};
await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => {
  const b = (id, name, shape, pos, color) => ({ id, name, op: 'add', color, hidden: false, shape, pos, rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none' });
  localStorage.setItem('p3d:studio', JSON.stringify({ version: 1, bodies: [
    b('p', '底板', { kind: 'box', w: 40, d: 20, h: 2.4, r: 0 }, [0, 0, 0], '#2f3b52'),
    b('t', '圖案', { kind: 'box', w: 10, d: 10, h: 1.2, r: 0 }, [0, 0, 2.4], '#f2c14e'),
  ], vars: [] }));
});
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.color-plan', { timeout: 60000 }); await settle(1500);
// The colour plan and the checks live in the 檢查 tab.
await page.click('[data-pane-tab="check"]'); await sleep(300);
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
let x = await export3mf();
ok('by part: 2 parts with body colours', JSON.stringify(x.names) === '["底板","圖案"]' && x.colors.join() === '#2F3B52FF,#F2C14EFF', JSON.stringify(x));
ok('no overlap warning in studio', await page.$$eval('.print .check', (ls) => ls.some((l) => l.innerText.includes('部件互不重疊'))));
await clickText('.color-plan button', '依高度換色'); await settle(600);
const chips = await page.$$eval('.color-add .chip', (bs) => bs.map((b) => b.innerText));
ok('suggests the plate top', chips.includes('2.4 mm'), JSON.stringify(chips));
await clickText('.color-add .chip', '2.4 mm'); await settle(800);
const table = await page.$eval('.layer-table', (t) => t.innerText.replace(/\s+/g, ' '));
ok('layer table', /第 1 層起 Z 0–2.40/.test(table) && /第 13 層起 Z 2.40–頂/.test(table), table);
ok('change label in preview', (await page.$$eval('.change-label', (ls) => ls.map((l) => l.innerText))).some((t) => t.includes('第 13 層換色')));
await page.screenshot({ path: path.join(out, 'colors-height.png') });
x = await export3mf();
ok('by height: 2 bands', x.names.length === 2 && x.names[0].startsWith('第 1 段（Z 0–2.40') && x.names[1].startsWith('第 2 段（Z 2.40') && x.colors.join() === '#2F3B52FF,#F2C14EFF', JSON.stringify(x));
ok('saved in project', (await page.evaluate(() => JSON.parse(localStorage.getItem('p3d:studio')).colors)).changes[0].z === 2.4);
// Undo goes back to no change.
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await settle(600);
ok('undo', !(await page.$('.layer-table')));
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
