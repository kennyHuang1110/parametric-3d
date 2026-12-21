// Phase 7: a photo of a tool on an A4 sheet → an editable pocket in a solid Gridfinity bin.
// Acceptance: a rectangle of known size measures right after perspective correction; the pocket
// is a sketch that can still be edited; everything comes and goes in one undo step.
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { zlibSync } from 'fflate';
import { homography, applyH } from '../../lib/photo-trace.ts';
const base = 'http://localhost:3123';
const dl = path.resolve('downloads-photopocket', Date.now().toString(36));
fs.mkdirSync(dl, { recursive: true });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ----- a synthetic photo, written as a greyscale PNG -----
function png(w, h, gray) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = gray[y * w + x];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', Buffer.from(zlibSync(raw))), chunk('IEND', Buffer.alloc(0))]);
}
// A4 lying landscape seen at an angle on a dark table; on it an 80 × 30 mm dark bar at the centre.
const W = 1000, Hh = 720;
const corners = [[140, 100], [880, 140], [940, 620], [70, 580]];
const toSheet = homography(corners, [[0, 0], [297, 0], [297, 210], [0, 210]]);
const gray = new Uint8Array(W * Hh);
for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
  let v = 0;
  for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
    const [mx, my] = applyH(toSheet, [x + (sx + 0.5) / 2, y + (sy + 0.5) / 2]);
    const on = mx >= 0 && mx <= 297 && my >= 0 && my <= 210;
    v += !on ? 55 : Math.abs(mx - 148.5) <= 40 && Math.abs(my - 105) <= 15 ? 30 : 236;
  }
  gray[y * W + x] = v / 4;
}
const photoPath = path.join(dl, 'tool-on-a4.png');
fs.writeFileSync(photoPath, png(W, Hh, gray));
fs.writeFileSync(path.join(dl, 'not-a-picture.txt'), 'hello');

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const logs = [];
const page = await (await browser.createBrowserContext()).newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('dialog', (d) => d.accept());
await page.setViewport({ width: 1366, height: 768 });
const settle = async () => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中') && !document.querySelector('.print-status')?.innerText.includes('更新模型中'), { timeout: 60000 }).catch(() => {}); await sleep(500); };
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const vol = () => page.evaluate(() => Number(document.querySelector('.hud dl')?.innerText.match(/體積\s*([\d.]+)/)?.[1]));
const size = () => page.evaluate(() => document.querySelector('.hud-stats')?.innerText.match(/尺寸\s*([\d.]+) × ([\d.]+) × ([\d.]+)/)?.slice(1, 4).map(Number) ?? null);
const names = () => page.$$eval('.studio-tree .tree-name', (es) => es.map((e) => e.innerText.trim()));
const toolSize = () => page.$eval('.photo-size strong', (e) => [Number(e.dataset.toolW), Number(e.dataset.toolH)]).catch(() => null);
const typeNum = async (label, v) => { await page.click(`.photo-pocket input[aria-label="${label}"]`, { clickCount: 3 }); await page.keyboard.type(String(v)); await page.keyboard.press('Tab'); await sleep(300); };

await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await page.click('.photo-open');
await page.waitForSelector('.photo-pocket');
ok('dialog opens; nothing to add yet', await page.$eval('.photo-pocket .modal-row:last-child button:last-child', (b) => b.disabled));

// A file that is not a picture.
await (await page.$('.photo-pocket input[type=file]')).uploadFile(path.join(dl, 'not-a-picture.txt'));
await sleep(600);
ok('a non-image file is refused with a message', ((await page.$eval('.photo-error', (e) => e.innerText).catch(() => '')).includes('讀不出來')) && !(await page.$('.photo-mark')));

await (await page.$('.photo-pocket input[type=file]')).uploadFile(photoPath);
await page.waitForSelector('.photo-size strong', { timeout: 20000 });
await sleep(400);
ok('the sheet was found automatically', (await page.$eval('.photo-step .help', (e) => e.innerText)).includes('已自動找到紙張') && !(await page.$('.photo-error')));
const s0 = await toolSize();
ok('known 80 × 30 mm bar measures within 1.5 % from auto-found corners', Math.abs(s0[0] - 80) / 80 < 0.015 && Math.abs(s0[1] - 30) / 30 < 0.03, s0.join(' × '));
ok('suggested bin: 3 × 1 cells, 3 units', (await page.$eval('.photo-fit', (e) => e.dataset.grid)) === '3x1x3', await page.$eval('.photo-fit', (e) => e.innerText));
ok('outline overlay is drawn on the straightened sheet', (await page.$eval('.photo-flat polygon', (e) => e.getAttribute('points').split(' ').length)) >= 4);

// Mark a corner badly with the keyboard: the measurement moves; 自動找紙張 puts it back.
await page.evaluate(() => document.querySelector('.photo-mark circle[data-corner="1"]').focus());
for (let i = 0; i < 6; i++) { await page.keyboard.down('Shift'); await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift'); }
await sleep(500);
const s1 = await toolSize();
ok('moving a corner 60 px changes the measured size', Math.abs(s1[0] - s0[0]) > 1, `${s0.join(' × ')} → ${s1.join(' × ')}`);
ok('…and the hint no longer says automatic', !(await page.$eval('.photo-step .help', (e) => e.innerText)).includes('已自動找到紙張'));
await clickText('.photo-step .help button', '自動找紙張');
await sleep(500);
ok('自動找紙張 restores the measurement', (await toolSize()).join() === s0.join());
// Dragging with the pointer also works.
const c = await (await page.$('.photo-mark circle[data-corner="2"]')).boundingBox();
await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await page.mouse.down(); await page.mouse.move(c.x - 40, c.y - 30, { steps: 5 }); await page.mouse.up();
await sleep(500);
ok('dragging a corner with the pointer changes the measurement', (await toolSize()).join() !== s0.join(), (await toolSize()).join(' × '));
await clickText('.photo-step .help button', '自動找紙張');
await sleep(400);

// Wrong sheet size scales the result: A5 is 148 / 210 of A4.
await page.select('.photo-pocket select[aria-label="紙張尺寸"]', 'a5');
await sleep(500);
const sA5 = await toolSize();
ok('choosing A5 scales the measurement by 148/210', Math.abs(sA5[0] / s0[0] - 210 / 297) < 0.01, `${sA5.join(' × ')}`);
await page.select('.photo-pocket select[aria-label="紙張尺寸"]', 'a4');
await sleep(500);

// Threshold: too low finds nothing and says so; 自動 recovers.
await page.$eval('.photo-pocket input[aria-label="深淺門檻"]', (e) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, '5'); e.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(500);
ok('threshold too low: no tool, add disabled, with a hint', !(await page.$('.photo-size strong')) && (await page.$eval('.photo-size', (e) => e.innerText)).includes('找不到') && (await page.$eval('.photo-pocket .modal-row:last-child button:last-child', (b) => b.disabled)));
await clickText('.photo-pocket .modal-row button', '自動');
await sleep(500);
ok('自動 threshold recovers', (await toolSize())?.join() === s0.join());

// Depth drives the height in 7 mm units.
await typeNum('深度', 20);
ok('20 mm deep → 4 units', (await page.$eval('.photo-fit', (e) => e.dataset.grid)) === '3x1x4');
await typeNum('深度', 10);
await typeNum('間隙', 0.5);

await page.click('.photo-pocket .modal-row:last-child button:last-child');
await page.waitForFunction(() => !document.querySelector('.photo-pocket'));
await settle();
ok('three bodies added: solid bin, pocket, finger notch', (await names()).join() === '收納盒（實心）,工具槽,手指槽', (await names()).join());
ok('the pocket is selected and a note says what was made', (await page.$eval('.studio-tree li.active .tree-name', (e) => e.innerText)) === '工具槽' && (await page.$eval('.file-msg', (e) => e.innerText)).includes('3 × 1 格'));
const sz = await size();
ok('bin is 125.5 × 41.5 mm and 3 units + lip tall', Math.abs(sz[0] - 125.5) < 0.2 && Math.abs(sz[1] - 41.5) < 0.2 && Math.abs(sz[2] - 24.8) < 0.3, sz.join(' × '));
const v = await vol();
// Preview up to the bin alone to get the solid volume.
await page.evaluate(() => document.querySelector('.studio-tree button[aria-label="預覽到「收納盒（實心）」"]').click());
await settle();
const vSolid = await vol();
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === '顯示全部').click());
await settle();
const cut = vSolid - v;
// 81 × 31 mm (0.5 mm clearance each side) × 10 mm deep ≈ 25.1 cm³, plus the notch outside the pocket.
ok('the pocket removes about 81 × 31 × 10 mm plus the notch', cut > 24.5 && cut < 29, `${vSolid} − ${v} = ${cut.toFixed(2)} cm³`);
ok('exports are allowed', !(await page.$eval('.hud-actions button:last-child', (b) => b.disabled)));

// Still editable: the clearance is a field of the sketch.
ok('pocket shows 輪廓外擴 0.5', (await page.$eval('input[aria-label="輪廓外擴數值"]', (e) => e.value)) === '0.5');
await page.click('input[aria-label="輪廓外擴數值"]', { clickCount: 3 });
await page.keyboard.type('2'); await page.keyboard.press('Enter');
await settle();
const v2 = await vol();
ok('more clearance removes more', v2 < v - 2, `${v} → ${v2}`);
ok('the outline opens in the sketch editor', !!(await page.evaluate(() => [...document.querySelectorAll('.pane-props button')].some((b) => /編輯草圖|草圖/.test(b.innerText)))));

// One undo step for the clearance, one for the whole pocket set.
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
await settle();
ok('undo: clearance back', Math.abs((await vol()) - v) < 0.05);
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
await settle();
ok('undo again: bin, pocket and notch all gone in one step', (await names()).length === 0, (await names()).join());

// Esc closes the dialog without adding.
await page.click('.photo-open');
await page.waitForSelector('.photo-pocket');
await page.keyboard.press('Escape');
await sleep(300);
ok('Esc closes the dialog', !(await page.$('.photo-pocket')) && (await names()).length === 0);

// The solid option on the template page.
await page.goto(base + '/t/gridfinity-bin', { waitUntil: 'networkidle0' });
await page.waitForSelector('#param-solid');
await settle();
const hollow = await vol();
ok('hollow bin shows divider fields', !!(await page.$('#param-dividersX')));
await page.click('#param-solid');
await settle();
ok('實心 fills the bin and hides the dividers', (await vol()) > hollow * 2 && !(await page.$('#param-dividersX')), `${hollow} → ${await vol()}`);

// Phone: the dialog fits.
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.photo-open', { timeout: 60000 });
await page.evaluate(() => document.querySelector('.photo-open').click());
await page.waitForSelector('.photo-pocket');
await (await page.$('.photo-pocket input[type=file]')).uploadFile(photoPath);
await page.waitForSelector('.photo-size strong', { timeout: 20000 });
const m = await page.evaluate(() => { const r = document.querySelector('.photo-pocket').getBoundingClientRect(); const k = document.querySelector('.photo-mark').getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, left: r.left, right: r.right, markW: k.width, inner: document.querySelector('.photo-pocket').scrollWidth - document.querySelector('.photo-pocket').clientWidth }; });
ok('phone: dialog and photo fit the screen', m.sw <= 390 && m.left >= 0 && m.right <= 390 && m.markW <= 390 && m.inner <= 1, JSON.stringify(m));

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
