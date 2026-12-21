// UI-05: library search, categories, favourites, "continue where you left off", my-design thumbnails.
// Acceptance: 「杯墊」「鑰匙圈」 find the right templates; cards show what they are for and their
// fields; no "0 個預設組"; favourites and recent work survive a reload; designs carry a picture.
import puppeteer from 'puppeteer-core';
const base = 'http://localhost:3123';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.setViewport({ width: 1366, height: 768 });
const home = async () => { await page.goto(base + '/', { waitUntil: 'networkidle0' }); await page.waitForSelector('.cards .card'); await sleep(200); };
const shown = () => page.$$eval('.cards:not(.designs-cards) > .card', (es) => es.map((e) => e.dataset.template));
const search = async (q) => {
  await page.click('.lib-search', { clickCount: 3 });
  await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
  if (q) await page.keyboard.type(q); else await page.keyboard.press('Backspace');
  await sleep(250);
};
const filter = async (id) => { await page.click(`.lib-filter[data-filter="${id}"]`); await sleep(200); };
const settle = async () => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.print-status')?.innerText.includes('更新模型中') && !document.querySelector('.gizmo-bar')?.innerText.includes('計算中'), { timeout: 60000 }).catch(() => {}); await sleep(400); };

// ---------- fresh browser: everything listed, nothing recent ----------
await home();
const all = await shown();
ok('fresh: all 18 templates listed', all.length === 18, String(all.length));
ok('name tags come first, storage after', all[0] === 'name-tag' && all.indexOf('storage-box') > all.indexOf('maze-box'), all.slice(0, 4).join());
ok('fresh: no 繼續上次 yet', !(await page.$('.recent')));
const meta = await page.$$eval('.cards > .card', (es) => es.map((e) => e.innerText));
ok('no card says 0 個預設組 or "preset"', meta.every((t) => !/(^|\D)0 個預設組/.test(t) && !/preset/i.test(t)));
const nameTag = await page.$eval('.card[data-template="name-tag"]', (e) => ({ use: e.querySelector('.card-use')?.innerText, fields: e.querySelector('.card-fields')?.innerText, cat: e.querySelector('.card-cat')?.innerText }));
ok('name tag card: category, use line, quick fields', nameTag.cat === '名牌文字' && nameTag.use.includes('鑰匙圈') && nameTag.fields.startsWith('可調：文字、字級、文字效果'), JSON.stringify(nameTag));
ok('cards without quick fields list their first fields and a total', (await page.$eval('.card[data-template="storage-box"] .card-fields', (e) => e.innerText)).match(/^可調：.+ 等 \d+ 項$/) !== null);

// ---------- search ----------
await search('杯墊');
let r = await shown();
ok('「杯墊」 → the coaster first', r[0] === 'plate-coaster', r.join());
ok('count line says how many', (await page.$eval('.lib-count', (e) => e.innerText)).includes(`${r.length} 個模板`));
await search('鑰匙圈');
r = await shown();
ok('「鑰匙圈」 → name tag first, image outline also', r[0] === 'name-tag' && r.includes('image-outline'), r.join());
await search('完全找不到的字');
ok('no match: message and no cards', (await shown()).length === 0 && (await page.$eval('.lib-count', (e) => e.innerText)).includes('找不到「完全找不到的字」'));
await page.evaluate(() => [...document.querySelectorAll('.lib-count button')].find((b) => b.innerText.trim() === '顯示全部').click());
await sleep(200);
ok('顯示全部 clears the search', (await shown()).length === 18 && (await page.$eval('.lib-search', (e) => e.value)) === '');
await search('收納');
await page.focus('.lib-search');
await page.keyboard.press('Escape');
await sleep(200);
ok('Esc in the search box clears it', (await shown()).length === 18);

// ---------- categories ----------
await filter('storage');
const cats = await page.$$eval('.cards > .card .card-cat', (es) => es.map((e) => e.innerText));
ok('收納居家: only storage templates', cats.length >= 5 && cats.every((c) => c === '收納居家'), cats.join());
ok('pressed state on the active filter', (await page.$eval('.lib-filter[data-filter="storage"]', (e) => e.getAttribute('aria-pressed'))) === 'true');
await search('筆');
ok('search inside a category', (await shown()).join() === 'pen-holder', (await shown()).join());
await search('');
await filter('all');

// ---------- favourites ----------
await page.click('.card[data-template="maze-box"] .fav');
await sleep(200);
ok('star toggles on', (await page.$eval('.card[data-template="maze-box"] .fav', (e) => e.getAttribute('aria-pressed'))) === 'true');
ok('favourite moves to the front', (await shown())[0] === 'maze-box');
await home();
ok('favourite survives a reload', (await shown())[0] === 'maze-box' && (await page.$eval('.lib-filter[data-filter="favs"]', (e) => e.innerText)).includes('（1）'));
await filter('favs');
ok('收藏 filter shows only favourites', (await shown()).join() === 'maze-box');
await page.click('.card[data-template="maze-box"] .fav');
await sleep(200);
ok('un-starring empties the 收藏 view with a hint', (await shown()).length === 0 && (await page.$eval('.lib-count', (e) => e.innerText)).includes('還沒有收藏'));
await filter('all');
ok('order back to the catalogue order', (await shown()).join() === all.join());

// ---------- continue where you left off: a template ----------
await page.goto(base + '/t/plate-coaster', { waitUntil: 'networkidle0' });
await page.waitForSelector('#param-topText');
await settle();
await page.click('#param-topText', { clickCount: 3 });
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
await page.keyboard.type('LIBRARY');
await page.keyboard.press('Enter');
await settle();
await home();
const rec = await page.$$eval('.recent li', (es) => es.map((e) => e.innerText.replace(/\s+/g, ' ')));
ok('繼續上次 lists the coaster', rec.length === 1 && rec[0].includes('模板') && rec[0].includes('槓片杯墊') && /剛剛|分鐘前/.test(rec[0]), rec.join(' | '));
await page.click('.recent-link');
await page.waitForSelector('#param-topText');
await settle();
ok('going back restores the edited text', (await page.$eval('#param-topText', (e) => e.value)) === 'LIBRARY' && page.url().endsWith('/t/plate-coaster'));

// ---------- my design with a thumbnail, and the studio in 繼續上次 ----------
await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await page.evaluate(() => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === '方塊').click());
await settle();
await page.evaluate(() => [...document.querySelectorAll('.studio-top-actions button')].find((b) => b.innerText.trim() === '存到這個瀏覽器（我的設計）…').click());
await page.waitForSelector('input[aria-label="設計名稱"]');
await page.type('input[aria-label="設計名稱"]', '測試盒');
await page.keyboard.press('Enter');
await sleep(800);
ok('saved', (await page.$eval('.file-msg', (e) => e.innerText).catch(() => '')).includes('已存為我的設計'));
ok('selection is back after the capture', (await page.$$('.studio-tree [aria-current="true"]')).length > 0);
await home();
const rec2 = await page.$$eval('.recent li', (es) => es.map((e) => e.innerText.replace(/\s+/g, ' ')));
ok('繼續上次: studio first (named after the design), coaster second', rec2[0]?.includes('自由設計') && rec2[0]?.includes('測試盒') && rec2[1]?.includes('槓片杯墊'), rec2.join(' | '));
const thumb = await page.$eval('.designs-cards .card[data-design] img', async (img) => {
  await img.decode().catch(() => {});
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const seen = new Set();
  for (let i = 0; i < d.length; i += 4 * 37) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
  return { src: img.src.slice(0, 22), w: img.naturalWidth, colours: seen.size, len: img.src.length, data: img.src };
});
if (process.env.SHOTS) (await import('node:fs')).writeFileSync(process.env.SHOTS + '/design-thumb.jpg', Buffer.from(thumb.data.split(',')[1], 'base64'));
ok('design card has a JPEG thumbnail with a picture in it', thumb.src === 'data:image/jpeg;base64' && thumb.w === 240 && thumb.colours > 8 && thumb.len < 60000, JSON.stringify({ ...thumb, data: undefined }));
await search('測試盒');
ok('search finds my design and hides templates', (await page.$$('.designs-cards .card')).length === 1 && (await shown()).length === 0);
await search('杯墊');
ok('a template search hides the non-matching designs section', !(await page.$('.designs')));
await search('');
await page.click('.recent li:nth-child(2) .recent-x');
await sleep(200);
ok('× removes an entry from 繼續上次', (await page.$$('.recent li')).length === 1);
await home();
ok('…and it stays removed', (await page.$$('.recent li')).length === 1);

// ---------- phone ----------
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await home();
const ph = await page.evaluate(() => ({
  sw: document.documentElement.scrollWidth,
  filtersScroll: (() => { const f = document.querySelector('.lib-filters'); return f.scrollWidth >= f.clientWidth && f.getBoundingClientRect().right <= 390; })(),
  fav: (() => { const b = document.querySelector('.fav').getBoundingClientRect(); return [b.width, b.height]; })(),
  cols: getComputedStyle(document.querySelector('.cards:not(.designs-cards)')).gridTemplateColumns.split(' ').length,
  searchTop: document.querySelector('.lib-search').getBoundingClientRect().top,
}));
ok('phone: no page-wide horizontal scroll', ph.sw <= 390, String(ph.sw));
ok('phone: filters stay inside the screen', ph.filtersScroll);
ok('phone: star button is at least 44 × 44', ph.fav[0] >= 44 && ph.fav[1] >= 44, JSON.stringify(ph.fav));
ok('phone: two cards per row, search on the first screen', ph.cols === 2 && ph.searchTop < 844, JSON.stringify(ph));
await page.evaluate(() => window.scrollTo(0, 1500));
await sleep(200);
ok('phone: search bar sticks to the top when scrolling', Math.abs(await page.$eval('.lib-tools', (e) => e.getBoundingClientRect().top)) < 2);

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
