import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const base = 'http://localhost:3123';
const out = path.resolve('shots');
const svgPath = path.resolve('logo-test.svg');
fs.writeFileSync(
  svgPath,
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
  <rect width="400" height="300" fill="white"/>
  <polygon points="200,20 235,120 340,120 255,180 285,280 200,220 115,280 145,180 60,120 165,120" fill="black"/>
  <circle cx="200" cy="160" r="30" fill="white"/>
</svg>`,
);
const photo = '../../templates/pen-holder/thumbnail.png';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1400, height: 1000 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => m.type() !== 'warn' && logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const setRange = (sel, v) =>
  page.$eval(sel, (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, String(v));
const select = (sel, v) => page.select(sel, v);
const hud = () => page.$eval('.hud dl', (el) => el.innerText.replace(/\n+/g, ' '));
const banner = () => page.$eval('.stage', (el) => el.querySelector('.banner')?.innerText ?? '-');
const checks = () => page.$eval('.checks', (el) => el.innerText.replace(/\n+/g, ' '));
const parts = () => page.$$eval('.parts li .part-name', (l) => l.map((x) => x.textContent).join(', '));
const settle = async (ms = 2500) => {
  await sleep(ms);
  await page.waitForFunction(() => !document.querySelector('.check.pending'), { timeout: 30000 }).catch(() => {});
};

async function open(id) {
  await page.goto(`${base}/t/${id}`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.hud dd', { timeout: 60000 });
  await settle();
}

// Lithophane: sample image, flat.
await open('lithophane');
console.log('litho sample:', await hud(), '|', await banner(), '|', await checks());
await page.screenshot({ path: `${out}/m7-litho-flat.png` });

// Upload a photo.
await (await page.$('#param-image')).uploadFile(photo);
await page.waitForFunction(() => document.querySelector('.image-drop img'), { timeout: 10000 });
await settle(3000);
const len = await page.evaluate(() => localStorage.getItem('p3d:values:lithophane')?.length);
console.log('litho photo:', await hud(), '|', await banner(), '| stored values length', len);

// Curved.
await setRange('#param-curve', 120);
await settle(3500);
console.log('litho curved 120°:', await hud(), '|', await banner(), '|', await checks());
await page.screenshot({ path: `${out}/m7-litho-curved.png` });

// Fine resolution timing.
await setRange('#param-curve', 0);
await setRange('#param-resolution', 0.2);
await settle(6000);
console.log('litho 0.2 mm:', await hud());

// Outline: sample heart keychain.
await open('image-outline');
console.log('outline sample:', await hud(), '| parts', await parts(), '|', await checks());
await page.screenshot({ path: `${out}/m7-outline-heart.png` });

// Upload SVG logo (star with a hole).
await (await page.$('#param-image')).uploadFile(svgPath);
await page.waitForFunction(() => document.querySelector('.image-drop img'), { timeout: 10000 });
await settle(3000);
console.log('outline star keychain:', await hud(), '|', await banner(), '|', await checks());
await page.screenshot({ path: `${out}/m7-outline-star.png` });

await select('#param-mode', 'solid');
await settle();
console.log('outline solid:', await hud(), '| parts', await parts());
await select('#param-mode', 'cutter');
await setRange('#param-height', 15);
await settle();
console.log('outline cutter:', await hud(), '|', await banner(), '|', await checks());
await page.screenshot({ path: `${out}/m7-outline-cutter.png` });

// Invert → background becomes the shape (big rectangle with star hole).
await page.click('#param-invert');
await settle();
console.log('outline inverted:', await hud(), '|', await banner());
await page.click('#param-invert');

// Batch rejects image column, template CSV omits it.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '批次匯出…').click());
await page.waitForSelector('.modal');
await page.$eval('.csv-input', (el) => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'name,image,size\na,x,40\n');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '產生並下載 ZIP').click());
await sleep(300);
console.log('batch image col:', await page.$eval('.modal [role=alert]', (e) => e.innerText));

// Remove image → back to sample.
await page.keyboard.press('Escape');
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '移除').click());
await settle();
console.log('after remove:', await page.$eval('.image-drop', (e) => e.innerText), '|', await hud());

console.log('--- console ---\n' + logs.join('\n'));
await browser.close();
