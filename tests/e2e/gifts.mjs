import puppeteer from 'puppeteer-core';
import path from 'node:path';

const out = path.resolve('shots');
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1100, height: 800 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () =>
  page.evaluate(() => {
    const t = (s) => document.querySelector(s)?.innerText.replace(/\n+/g, ' ') ?? '-';
    return `${t('.hud dl')} | ${t('.stage .banner')} | ${t('.checks')} | ${t('.estimate-total')}`;
  });
for (const id of ['figure-gift-box', 'maze-box']) {
  await page.goto(`http://localhost:3123/t/${id}`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.hud dd', { timeout: 60000 });
  await sleep(2500);
  await page.waitForFunction(() => !document.querySelector('.check.pending'), { timeout: 60000 }).catch(() => {});
  console.log(id, await state());
  await (await page.$('.stage')).screenshot({ path: `${out}/gift-${id}.png` });
}
console.log('--- errors ---\n' + (logs.join('\n') || '(none)'));
await browser.close();
