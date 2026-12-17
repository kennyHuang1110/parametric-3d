import puppeteer from 'puppeteer-core';
import path from 'node:path';
const out = path.resolve('shots');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1100, height: 800 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () => page.evaluate(() => { const t = (s) => document.querySelector(s)?.innerText.replace(/\n+/g, ' ') ?? '-'; return `${t('.hud dl')} | ${t('.checks')} | ${t('.estimate-total')}`; });
const settle = async () => { await sleep(2500); await page.waitForFunction(() => !document.querySelector('.check.pending'), { timeout: 60000 }).catch(() => {}); };
const setSelect = (val) => page.evaluate((val) => {
  const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === val));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(sel, val); sel.dispatchEvent(new Event('change', { bubbles: true }));
}, val);
for (const [id, sels] of [['desk-calendar', []], ['desk-calendar', ['display']], ['desk-calendar', ['display', 'nordic']], ['phone-stand', []], ['phone-stand', ['nordic']], ['desk-nameplate', []]]) {
  await page.goto(`http://localhost:3123/t/${id}`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.hud dd', { timeout: 60000 });
  for (const s of sels) { await setSelect(s); }
  await settle();
  const tag = [id, ...sels].join('-');
  console.log(tag, await state());
  await (await page.$('.stage')).screenshot({ path: `${out}/${tag}.png` });
}
console.log('--- errors ---\n' + (logs.join('\n') || '(none)'));
await browser.close();
