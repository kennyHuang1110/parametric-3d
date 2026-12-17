import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';

const dl = path.resolve('downloads-smoke');
fs.mkdirSync(dl, { recursive: true });
for (const f of fs.readdirSync(dl)) fs.unlinkSync(path.join(dl, f));

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1400, height: 1000 },
});
const page = await browser.newPage();
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
const logs = [];
page.on('console', (m) => ['error'].includes(m.type()) && logs.push(`[${page.url()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror ${page.url()}] ${e.message}`));
page.on('response', (r) => r.status() >= 400 && logs.push(`[http ${r.status()}] ${r.url()}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (label) =>
  page.evaluate((label) => {
    const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
    if (!b) return false;
    b.click();
    return true;
  }, label);

// Library page.
await page.goto('http://localhost:3123/', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
const links = await page.$$eval('a[href^="/t/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href').split('?')[0]))]);
console.log('library templates:', links.length, links.join(' '));

for (const href of process.env.ONLY_BATCH ? [] : links) {
  await page.goto('http://localhost:3123' + href, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.hud dd', { timeout: 60000 }).catch(() => logs.push(`[timeout] ${href} no HUD`));
  await sleep(1500);
  await page.waitForFunction(() => !document.querySelector('.check.pending'), { timeout: 30000 }).catch(() => logs.push(`[timeout] ${href} analysis`));
  const state = await page.evaluate(() => {
    const t = (s) => document.querySelector(s)?.innerText.replace(/\n+/g, ' ') ?? '';
    return { banner: t('.stage .banner'), hud: t('.hud dl'), checks: t('.checks') };
  });
  const before = fs.readdirSync(dl).length;
  await click('匯出 STL');
  await click('匯出 3MF');
  await sleep(1500);
  const files = fs.readdirSync(dl).length - before;
  console.log(href.padEnd(26), files === 2 ? 'exports ok' : `exports ${files}/2`, '|', state.hud, '|', state.banner || 'no banner');
}

// Batch export on the name tag.
await page.goto('http://localhost:3123/t/name-tag', { waitUntil: 'networkidle0' });
await page.waitForSelector('.hud dd', { timeout: 60000 });
await click('批次匯出…');
await sleep(500);
const ta = await page.$('.modal textarea');
if (ta) {
  await ta.type('name,文字\n甲,"Hello, 世界"\n乙,ABC\n');
  await sleep(300);
  const before = fs.readdirSync(dl).length;
  const started = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.modal button')].find((b) => /產生並下載/.test(b.textContent) && !b.disabled);
    if (!b) return null;
    b.click();
    return b.textContent.trim();
  });
  await sleep(8000);
  console.log('batch button:', started, 'new files:', fs.readdirSync(dl).length - before, fs.readdirSync(dl).filter((f) => f.endsWith('.zip')));
} else console.log('batch: no textarea found');

console.log('--- errors ---\n' + (logs.join('\n') || '(none)'));
await browser.close();
