import puppeteer from 'puppeteer-core';
import path from 'node:path';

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
    return `${t('.hud dl')} | ${t('.stage .banner')} | ${t('.checks')} | ${t('.estimate-total')}`;
  });
const settle = async (ms = 2000) => {
  await sleep(ms);
  await page.waitForFunction(() => !document.querySelector('.check.pending'), { timeout: 30000 }).catch(() => {});
};

await page.goto('http://localhost:3123/t/gridfinity-bin', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.hud dd', { timeout: 60000 });
await settle(3000);
console.log('default:', await state());
await page.screenshot({ path: `${out}/m9-gf.png` });

await setRange('#param-dividersX', 2);
await setRange('#param-dividersY', 1);
await page.click('#param-magnets');
await settle();
console.log('dividers+magnets:', await state());
await page.screenshot({ path: `${out}/m9-gf-div.png` });

await setRange('#param-gridX', 6);
await setRange('#param-gridY', 6);
await setRange('#param-units', 6);
await settle(4000);
console.log('6x6x6:', await state());

console.log('--- console ---\n' + logs.join('\n'));
await browser.close();
