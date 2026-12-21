// Phase 8: sweep a section along a sketch path (with warnings where the path is too tight),
// and design versions: keep, compare, open an old one, save it as a design.
import puppeteer from 'puppeteer-core';
const base = 'http://localhost:3123';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const setNum = async (label, v) => { await page.click(`input[aria-label="${label}數值"]`, { clickCount: 3 }); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); await page.evaluate(() => document.activeElement?.blur()); };
const fields = () => page.$$eval('.pane-props .field label, .pane-props .field-check', (es) => es.map((e) => e.innerText.trim().split('\n')[0]));
const notes = () => page.$$eval('.studio-tree .step-notes li', (es) => es.map((e) => e.innerText.trim()));
const menu = async (text) => { await page.evaluate((text) => { const b = [...document.querySelectorAll('.studio-top-actions button')].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no menu item ' + text); b.click(); }, text); await sleep(300); };

await page.goto(base + '/studio', { waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });

// ---------- sweep ----------
await clickText('.studio-add-grid button', '草圖');
await settle();
// The sketch editor opens on a new sketch: close it to get to the fields.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^(完成|關閉草圖|完成草圖)$/.test(b.innerText.trim()))?.click());
await sleep(400);
const mode = await page.$('select#param-shape-mode') ? 'select#param-shape-mode' : await page.evaluate(() => { const s = [...document.querySelectorAll('.pane-props select')].find((x) => [...x.options].some((o) => o.value === 'sweep')); s.id = s.id || 'sweep-mode'; return '#' + s.id; });
const s0 = await size();
ok('a new sketch is a 30 × 20 extrusion', s0 && Math.abs(s0[0] - 30) < 0.1 && Math.abs(s0[1] - 20) < 0.1, String(s0));
ok('掃掠 is offered as a 做法', (await page.$eval(mode, (s) => [...s.options].map((o) => o.innerText))).some((t) => t.startsWith('掃掠')));
await page.select(mode, 'sweep');
await settle();
const f1 = await fields();
ok('sweep shows 截面 fields and hides 高度／扭轉／輪廓外擴', ['截面', '截面寬（或直徑）', '截面高'].every((l) => f1.includes(l)) && !f1.includes('高度') && !f1.includes('扭轉') && !f1.includes('輪廓外擴'), f1.join());
const s1 = await size();
ok('6 × 4 bar round the 30 × 20 outline: 36 × 26 × 4', Math.abs(s1[0] - 36) < 0.1 && Math.abs(s1[1] - 26) < 0.1 && Math.abs(s1[2] - 4) < 0.05, String(s1));
ok('volume = 24 mm² × 100 mm = 2.4 cm³', Math.abs((await vol()) - 2.4) < 0.06, String(await vol()));
ok('no warning on the step', (await notes()).length === 0);
// Open path: the closing edge is left out.
await page.evaluate(() => { const c = [...document.querySelectorAll('.pane-props .field-check')].find((l) => l.innerText.includes('不封閉')); c.querySelector('input').click(); });
await settle();
ok('不封閉 leaves out one 20 mm edge: 80 mm long, 1.9 cm³', Math.abs((await vol()) - 1.92) < 0.06, String(await vol()));
// U channel.
const prof = await page.evaluate(() => { const s = [...document.querySelectorAll('.pane-props select')].find((x) => [...x.options].some((o) => o.value === 'channel')); s.id = s.id || 'sweep-profile'; return '#' + s.id; });
await page.select(prof, 'channel');
await settle();
await setNum('截面寬（或直徑）', 12);
await setNum('截面高', 10);
const f2 = await fields();
ok('U 形槽 adds 壁厚', f2.includes('壁厚'), f2.join());
// Section 12 × 10 with 1.2 walls: 120 − 9.6 × 8.8 = 35.52 mm², × 80 mm = 2.84 cm³.
ok('cable channel volume = U section × length', Math.abs((await vol()) - 2.84) < 0.08, String(await vol()));
ok('channel stands 10 mm tall', Math.abs((await size())[2] - 10) < 0.05);
ok('still no warning (corners are mitres with long edges)', (await notes()).length === 0, (await notes()).join());
ok('exports allowed', !(await page.$eval('.hud-actions button:last-child', (b) => b.disabled)));
// Far too wide for the outline: the step says where it is too tight, and the model is still there.
await setNum('截面寬（或直徑）', 60);
const n1 = await notes();
ok('a section wider than the bends warns on the step, with a position', n1.some((t) => t.includes('轉得太急') && /\(-?\d+\.\d, -?\d+\.\d\)/.test(t)), n1.join(' | '));
ok('…a warning, not an error: there is still a model', (await vol()) > 0 && (await page.$eval('.studio-tree li', (e) => e.dataset.status)) === 'warn');
await setNum('截面寬（或直徑）', 12);
ok('back to 12: warning gone', (await notes()).length === 0);

// ---------- versions ----------
await menu('版本…');
await page.waitForSelector('.versions');
ok('empty at first', (await page.$$('.versions-list li')).length === 0 && !(await page.$('.versions-compare')));
ok('needs a name', await page.$eval('.versions form button', (b) => b.disabled));
await page.type('.versions input[aria-label="版本名稱"]', '寬 12');
await page.keyboard.press('Enter');
await sleep(400);
const row1 = await page.$eval('.versions-list li', (e) => e.innerText.replace(/\s+/g, ' '));
ok('version kept with its figures', row1.includes('寬 12') && /\d+\.\d × \d+\.\d × 10\.0 mm/.test(row1) && row1.includes('cm³') && row1.includes('1 個物件'), row1);
ok('same as now: says identical', (await page.$eval('.versions-same', (e) => e.innerText).catch(() => '')).includes('完全一樣'));
await page.keyboard.press('Escape');
await sleep(300);
ok('Esc closes', !(await page.$('.versions')));

// Change the design: wider channel, and add a box.
await setNum('截面寬（或直徑）', 16);
await clickText('.studio-add-grid button', '方塊');
await settle();
const vNow = await vol();
await menu('版本…');
await page.waitForSelector('.versions-compare');
await sleep(300);
const fig = await page.$$eval('.versions-figures tbody tr', (rs) => rs.map((r) => [...r.children].map((c) => c.innerText.trim())));
ok('figures: size, volume, weight, parts with differences', fig.length === 4 && fig[0][3] === 'X +2.0、Y +4.0' && Math.abs(Number(fig[1][2]) - Number(fig[1][1]) - Number(fig[1][3].replace(/[^\d.]/g, ''))) < 0.051 && fig[1][3].startsWith('+') && fig[2][3].startsWith('+') && fig[3][3] === '+1', JSON.stringify(fig));
const diff = await page.$$eval('.versions-diff tbody tr', (rs) => rs.map((r) => ({ kind: r.dataset.kind, cells: [...r.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim()) })));
ok('diff: the section width 12 → 16', diff.some((d) => d.kind === 'changed' && d.cells[0].includes('截面寬') && d.cells[1] === '12' && d.cells[2] === '16'), JSON.stringify(diff));
ok('diff: the box was added', diff.some((d) => d.kind === 'added' && d.cells[0].includes('方塊 1') && d.cells[1] === '（沒有）' && d.cells[2].includes('方塊')));
ok('diff: nothing else', diff.length === 2, String(diff.length));
// Keep the second version, compare the two the other way round.
await page.type('.versions input[aria-label="版本名稱"]', '寬 16 加方塊');
await page.keyboard.press('Enter');
await sleep(400);
ok('two versions, newest first', (await page.$$eval('.versions-list li', (ls) => ls.map((l) => l.dataset.version))).join() === '寬 16 加方塊,寬 12');
const ids = await page.$eval('select[aria-label="比較的舊版"]', (s) => [...s.options].map((o) => [o.value, o.innerText]));
await page.select('select[aria-label="比較的舊版"]', ids.find((o) => o[1] === '寬 16 加方塊')[0]);
await page.select('select[aria-label="比較的新版"]', ids.find((o) => o[1] === '寬 12')[0]);
await sleep(300);
const back = await page.$$eval('.versions-diff tbody tr', (rs) => rs.map((r) => ({ kind: r.dataset.kind, cells: [...r.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim()) })));
ok('the other way round: 16 → 12, box removed', back.some((d) => d.cells[1] === '16' && d.cells[2] === '12') && back.some((d) => d.kind === 'removed' && d.cells[2] === '（拿掉了）'), JSON.stringify(back));
await page.select('select[aria-label="比較的新版"]', ids.find((o) => o[1] === '寬 16 加方塊')[0]);
await sleep(200);
ok('the same version on both sides asks for two different ones', (await page.$eval('.versions-compare', (e) => e.innerText)).includes('選兩個不同的版本'));

// Save an old one as a design; open it; undo brings the newer design back.
await page.evaluate(() => [...document.querySelectorAll('.versions-list li')].find((l) => l.dataset.version === '寬 12').querySelector('.versions-actions button:nth-child(3)').click());
await sleep(300);
ok('另存為我的設計', (await page.$eval('.versions-msg', (e) => e.innerText)).includes('另存為我的設計') && (await page.evaluate(() => JSON.parse(localStorage.getItem('p3d:designs') ?? '[]').some((d) => d.name === '寬 12'))));
await page.evaluate(() => [...document.querySelectorAll('.versions-list li')].find((l) => l.dataset.version === '寬 12').querySelector('.versions-actions button:nth-child(2)').click());
await page.waitForFunction(() => !document.querySelector('.versions'));
await settle();
ok('開啟這一版: one body, the 12 mm channel again', (await page.$$('.studio-tree > ol > li')).length === 1 && Math.abs((await vol()) - 2.84) < 0.08 && (await page.$eval('.file-msg', (e) => e.innerText)).includes('已開啟版本'), String(await vol()));
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
await settle();
ok('one undo returns to the design from before opening', (await page.$$('.studio-tree > ol > li')).length === 2 && Math.abs((await vol()) - vNow) < 0.06, `${await vol()} vs ${vNow}`);

// Versions survive a reload; delete works.
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
await settle();
await menu('版本…');
await page.waitForSelector('.versions-list li');
ok('versions survive a reload', (await page.$$('.versions-list li')).length === 2);
await page.click('.versions-list li:first-child .versions-actions button.danger');
await sleep(300);
ok('刪除 removes one', (await page.$$eval('.versions-list li', (ls) => ls.map((l) => l.dataset.version))).join() === '寬 12');

// Phone.
await page.keyboard.press('Escape');
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.studio-top-actions', { timeout: 60000 });
await settle();
await menu('版本…');
await page.waitForSelector('.versions-compare');
const m = await page.evaluate(() => { const r = document.querySelector('.versions').getBoundingClientRect(); const el = document.querySelector('.versions'); return { sw: document.documentElement.scrollWidth, left: r.left, right: r.right, inner: el.scrollWidth - el.clientWidth }; });
ok('phone: versions dialog fits, tables wrap', m.sw <= 390 && m.left >= 0 && m.right <= 390 && m.inner <= 1, JSON.stringify(m));

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
