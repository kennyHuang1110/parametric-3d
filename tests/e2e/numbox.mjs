import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1400, height: 1000 },
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:3123/t/storage-box', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.hud dd', { timeout: 60000 });
const box = 'input[aria-label="寬數值"]';
const read = () => page.evaluate((b) => ({ box: document.querySelector(b).value, slider: document.querySelector('#param-width').value, hud: document.querySelector('.hud dd').innerText }), box);

// Type 120 (first keystroke "1" is below min 20) and press Enter.
await page.click(box, { clickCount: 3 });
await page.keyboard.type('120');
console.log('while typing:', await read());
await page.keyboard.press('Enter');
await sleep(1500);
console.log('after Enter 120:', await read());

// Out of range clamps on blur.
await page.click(box, { clickCount: 3 });
await page.keyboard.type('999');
await page.click('h1, header, body');
await sleep(1500);
console.log('after blur 999:', await read());

// Junk resets to the current value.
await page.click(box, { clickCount: 3 });
await page.keyboard.press('Backspace');
await page.keyboard.press('Tab');
await sleep(500);
console.log('after empty + Tab:', await read());
console.log('errors:', errs.length ? errs : 'none');
await browser.close();
