import puppeteer from 'puppeteer-core';
import path from 'node:path';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1280, height: 860 } });
const page = await browser.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:3123/studio', { waitUntil: 'networkidle0' });
await page.evaluate(() => { localStorage.setItem('p3d:studio', JSON.stringify({ version: 1, bodies: [{ id: 'a', name: '方塊 1', op: 'add', color: '#e8e2d6', hidden: false, shape: { kind: 'box', w: 60, d: 40, h: 6, r: 5 }, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none' }] })); });
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-tree li'); await sleep(2500);
await page.evaluate(() => document.querySelector('.studio-tree .tree-main').click()); await sleep(1000);
await page.evaluate(() => [...document.querySelectorAll('.gizmo-bar button')].find((b) => b.innerText === '看全部').click()); await sleep(1500);
const stage = await (await page.$('.stage')).boundingBox();
await (await page.$('.stage')).screenshot({ path: `${out}/studio-drag-0.png` });
const px = () => page.evaluate(() => { const f = (l) => [...document.querySelectorAll('.studio-inspector .field')].find((x) => x.querySelector('label')?.innerText.trim() === l)?.querySelector('.num input')?.value; return `X=${f('X')} Y=${f('Y')} Z=${f('Z')} rz=${f('繞 Z 轉')}`; });
console.log('before', await px());
// Find the red arrow: scan the screenshot for red pixels to the right of centre.
const shot = await page.screenshot({ clip: stage, encoding: 'binary' });
const { PNG } = await import('pngjs').catch(() => ({ PNG: null }));
let target = null;
if (PNG) {
  const img = PNG.sync.read(shot);
  let best = null;
  for (let y = 0; y < img.height; y++) for (let x = Math.floor(img.width / 2); x < img.width; x++) {
    const i = (y * img.width + x) * 4, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    if (r > 220 && g < 40 && b < 40) { const d = Math.hypot(x - img.width / 2, y - img.height / 2); if (!best || d < best.d) best = { x, y, d }; }
  }
  target = best;
}
console.log('red pixel', target);
if (target) {
  const sx = stage.x + target.x + 6, sy = stage.y + target.y + 3;
  await page.mouse.move(sx, sy); await sleep(200);
  await page.mouse.down(); await sleep(100);
  for (let k = 1; k <= 10; k++) { await page.mouse.move(sx + k * 12, sy + k * 3); await sleep(30); }
  await page.mouse.up(); await sleep(2000);
  console.log('after drag', await px(), '| still selected:', await page.evaluate(() => !!document.querySelector('.studio-inspector')));
  await (await page.$('.stage')).screenshot({ path: `${out}/studio-drag-1.png` });
  // rotate mode via key E, then undo with ctrl+z restores X
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await sleep(1500);
  console.log('after undo', await px());
}
console.log('--- errors ---\n' + (logs.join('\n') || '(none)'));
await browser.close();
