import puppeteer from 'puppeteer-core';
import path from 'node:path';

const out = path.resolve('shots');
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 900, height: 800 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => m.type() !== 'warn' && logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () =>
  page.evaluate(() => {
    const t = (s) => document.querySelector(s)?.innerText.replace(/\n+/g, ' ') ?? '-';
    return `${t('.hud dl')} | ${t('.stage .banner')} | ${t('.checks')}`;
  });

await page.goto('http://localhost:3123/t/hide-figure', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.hud dd', { timeout: 60000 });
await sleep(2500);
for (const pose of ['rope', 'magnifier', 'wallsit', 'supine']) {
  await page.select('#param-pose', pose);
  await sleep(1200);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '重設視角').click());
  await sleep(1500);
  await page.waitForFunction(() => !document.querySelector('.check.pending'), { timeout: 30000 }).catch(() => {});
  console.log(pose, await state());
  const stage = await page.$('.stage');
  await stage.screenshot({ path: `${out}/m10-${pose}.png` });
}
console.log('--- console ---\n' + logs.join('\n'));
await browser.close();
