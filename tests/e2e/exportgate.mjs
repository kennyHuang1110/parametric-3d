// The studio's export buttons refuse a model that is partial, has a failed step
// or a formula error, and say why; they come back once the problem is fixed.
import puppeteer from 'puppeteer-core';
const base = 'http://localhost:3123';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1400, height: 950 } });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const page = await (await browser.createBrowserContext()).newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
const settle = async () => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const add = async (label) => { await page.evaluate((l) => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === l).click(), label); await settle(); };
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const state = () => page.evaluate(() => ({
  disabled: [...document.querySelectorAll('.hud-actions button')].map((b) => b.disabled),
  why: document.querySelector('.export-why')?.innerText ?? '',
  title: document.querySelector('.hud-actions button')?.title ?? '',
}));

// The first (empty) build may still be running on a busy machine: wait for it rather than read "still computing".
await page.waitForFunction(() => !(document.querySelector('.export-why')?.innerText ?? '').includes('還在計算'), { timeout: 60000 }).catch(() => {});
ok('empty project: export off, says the model is empty', (await state()).disabled.every(Boolean) && (await state()).why.includes('模型是空的'), JSON.stringify(await state()));
await add('圓環');
ok('a torus: export on', (await state()).disabled.every((d) => !d) && (await state()).why === '', JSON.stringify(await state()));

// A step that fails (outer diameter smaller than the tube) blocks and is named.
await typeIn('input[aria-label="外徑數值"]', 4);
let s = await state();
ok('failed step blocks', s.disabled.every(Boolean), JSON.stringify(s));
ok('… and names the step', s.why.includes('圓環') && s.why.includes('外徑要大於粗細'), s.why);
ok('… tooltip starts with 不能匯出', s.title.startsWith('不能匯出'), s.title);
await typeIn('input[aria-label="外徑數值"]', 30);
ok('fixed: export on again', (await state()).disabled.every((d) => !d), JSON.stringify(await state()));

// A formula that stops evaluating: the field is bound to a variable whose value goes bad.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === '＋ 新增變數').click());
await sleep(300);
await typeIn('input[aria-label="變數 1 名稱"]', '寬');
await typeIn('input[aria-label="寬 的值或公式"]', 60);
await typeIn('input[aria-label="外徑數值"]', '寬');
ok('field bound to a variable: export on', (await state()).disabled.every((d) => !d), JSON.stringify(await state()));
await typeIn('input[aria-label="寬 的值或公式"]', 'abc');
s = await state();
ok('formula error blocks', s.disabled.every(Boolean) && s.why.includes('公式錯誤'), JSON.stringify(s));
await typeIn('input[aria-label="寬 的值或公式"]', 30);
ok('variable fixed: export on', (await state()).disabled.every((d) => !d), JSON.stringify(await state()));

// Previewing up to a step.
await add('方塊');
ok('two bodies: export on', (await state()).disabled.every((d) => !d));
await page.evaluate(() => document.querySelector('.studio-tree > ol > li button[aria-label^="預覽到"]').click());
await settle();
s = await state();
ok('"up to here" blocks', s.disabled.every(Boolean) && s.why.includes('只預覽到'), JSON.stringify(s));
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === '顯示全部').click());
await settle();
ok('show all: export on', (await state()).disabled.every((d) => !d), JSON.stringify(await state()));

// A warning (text off the plate) does not block.
await add('文字');
await typeIn('input[aria-label="Z數值"]', 10);
await typeIn('input[aria-label="X數值"]', 80);
s = await state();
const flags = await page.$$eval('.step-flag', (es) => es.map((e) => e.className).join(' '));
ok('a warning only (text off the parts below): export stays on', s.disabled.every((d) => !d) && flags.includes('step-warn'), JSON.stringify(s) + ' ' + flags);
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
