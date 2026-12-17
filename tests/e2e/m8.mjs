import puppeteer from 'puppeteer-core';
import path from 'node:path';

const base = 'http://localhost:3123';
const out = path.resolve('shots');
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
const state = () =>
  page.evaluate(() => {
    const t = (s) => document.querySelector(s)?.innerText.replace(/\n+/g, ' ') ?? '-';
    return `${t('.hud dl')} | ${t('.stage .banner')} | ${t('.checks')}`;
  });
const settle = async (ms = 1500) => {
  await sleep(ms);
  await page.waitForFunction(() => !document.querySelector('.check.pending'), { timeout: 30000 }).catch(() => {});
};
async function open(id) {
  await page.goto(`${base}/t/${id}`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.hud dd', { timeout: 60000 });
  await settle(2500);
}

await open('wall-hook');
console.log('hook default:', await state());
await page.screenshot({ path: `${out}/m8-hook.png` });
for (const h of ['1', '0']) {
  await page.select('#param-holes', h);
  await settle();
  console.log(`hook holes=${h}:`, await state());
}
await page.select('#param-holes', '2');
await setRange('#param-plateHeight', 30);
await settle();
console.log('hook too short:', await state());
await setRange('#param-plateHeight', 90);
await setRange('#param-gap', 50);
await setRange('#param-tipHeight', 30);
await settle();
console.log('hook big:', await state());
await page.screenshot({ path: `${out}/m8-hook-big.png` });

await open('cable-clip');
console.log('clip default:', await state());
await page.screenshot({ path: `${out}/m8-clip.png` });
await setRange('#param-opening', 60);
await settle();
console.log('clip opening 60%:', await state());
await setRange('#param-opening', 78);
await page.select('#param-mount', 'tape');
await setRange('#param-count', 10);
await setRange('#param-wall', 4);
await setRange('#param-base', 1.2);
await settle();
console.log('clip tape x10 thick walls:', await state());
await page.select('#param-mount', 'screw');
await settle();
console.log('clip screw base 1.2:', await state());
await setRange('#param-base', 3);
await setRange('#param-cable', 20);
await setRange('#param-count', 1);
await settle();
console.log('clip one 20 mm:', await state());
await page.screenshot({ path: `${out}/m8-clip-big.png` });

console.log('--- console ---\n' + logs.join('\n'));
await browser.close();
