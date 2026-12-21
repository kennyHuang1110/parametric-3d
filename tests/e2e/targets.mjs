// Phase 3: a cut that acts only on the chosen plate; multi-select alignment and
// stacking; editing groups shown in the timeline; undo brings everything back.
import puppeteer from 'puppeteer-core';
const base = 'http://localhost:3123';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1440, height: 1000 } });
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
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const add = async (label) => { await clickText('.studio-add-grid button', label); await settle(); };
const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(); };
const selectRow = async (name, ctrl = false) => { const el = await page.evaluateHandle((n) => [...document.querySelectorAll('.studio-tree .tree-name')].find((e) => e.innerText.trim() === n).closest('button'), name); if (ctrl) await page.keyboard.down('Control'); await el.click(); if (ctrl) await page.keyboard.up('Control'); await sleep(300); };
const volume = () => page.evaluate(() => Number(document.querySelector('.hud-stats, .studio-hud, .hud')?.innerText.match(/體積\s*([\d.]+)/)?.[1]));
const posOf = async (name) => { await selectRow(name); return page.evaluate(() => ['X', 'Y', 'Z'].map((a) => Number(document.querySelector(`input[aria-label="${a}數值"]`).value))); };
const tags = () => page.$$eval('.studio-tree .obj-tag', (es) => es.map((e) => e.innerText));
const flags = () => page.$$eval('.step-flag', (es) => es.map((e) => `${e.className.includes('error') ? '✕' : '!'}${e.title}`).join(' | '));

// Two plates and a bar cutting through both.
await add('方塊'); await typeIn('input[aria-label="X數值"]', -25);           // 方塊 1 at x −25 (30×20×10)
await add('方塊'); await typeIn('input[aria-label="X數值"]', 25);            // 方塊 2 at x 25
await add('圓柱'); await typeIn('input[aria-label="直徑數值"]', 8); await typeIn('input[aria-label="高數值"]', 30);
await typeIn('input[aria-label="X數值"]', 0); await typeIn('input[aria-label="Z數值"]', -5);
await page.select('select[aria-label="方式"], #body-op', 'cut').catch(async () => { await clickText('.studio-inspector button', '挖掉'); });
await settle();
const vCylinderMiss = await volume();
// The cylinder at x = 0 touches neither plate: move it over plate 1 but make it a wide bar instead.
await selectRow('圓柱 1');
await page.evaluate(() => [...document.querySelectorAll('.studio-inspector button')].find((b) => b.innerText.trim() === '挖掉')?.click());
await typeIn('input[aria-label="直徑數值"]', 8);
await typeIn('input[aria-label="X數值"]', -25);
await settle();
const vBoth = (await volume());
// Now the hole is only over plate 1 anyway; use a second cut at x 25 limited to plate 1 → should do nothing to plate 2.
await add('圓柱'); await typeIn('input[aria-label="直徑數值"]', 8); await typeIn('input[aria-label="高數值"]', 30);
await typeIn('input[aria-label="X數值"]', 25); await typeIn('input[aria-label="Z數值"]', -5);
await page.evaluate(() => [...document.querySelectorAll('.studio-inspector button')].find((b) => b.innerText.trim() === '挖掉')?.click());
await settle();
const vTwoHoles = await volume();
ok('second cut (all) removes material from plate 2', vTwoHoles < vBoth - 0.3, `${vBoth} → ${vTwoHoles}`);
// Limit the second cut to plate 1 (which it doesn't touch): plate 2 is whole again.
await page.select('select[aria-label="作用對象"]', 'bodies');
await sleep(300);
await page.evaluate(() => { const l = [...document.querySelectorAll('.target-list label')].find((x) => x.innerText.trim() === '方塊 1'); l.querySelector('input').click(); });
await settle();
const vTargeted = await volume();
ok('cut limited to plate 1: plate 2 keeps its volume', Math.abs(vTargeted - vBoth) < 0.05, `${vTargeted} vs ${vBoth}`);
ok('timeline shows the target', (await tags()).some((t) => t.includes('→ 方塊 1')), (await tags()).join());
ok('cut that misses its target warns', (await flags()).includes('沒有碰到'), await flags());
// Retarget to plate 2: the hole is back.
await page.evaluate(() => { for (const n of ['方塊 1', '方塊 2']) { const l = [...document.querySelectorAll('.target-list label')].find((x) => x.innerText.trim() === n); l.querySelector('input').click(); } });
await settle();
ok('retargeted to plate 2: hole cut again', Math.abs((await volume()) - vTwoHoles) < 0.05, `${await volume()} vs ${vTwoHoles}`);
// Delete the target: the step errors out and nothing is cut by it; export blocked.
await selectRow('方塊 2');
await page.keyboard.press('Delete');
await settle();
ok('deleted target → error on the cut step', (await flags()).includes('✕') && (await flags()).includes('已不存在'), await flags());
ok('… export blocked', await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].every((b) => b.disabled)));
await page.keyboard.press('Control+z').catch(() => {});
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
await settle();
ok('undo brings plate 2 and the cut back', Math.abs((await volume()) - vTwoHoles) < 0.05 && !(await flags()).includes('✕'), `${await volume()} ${await flags()}`);

// Multi-select: align plate 2 and the second cylinder to plate 1's bottom edge in Y, then stack along X.
await selectRow('方塊 1');
await selectRow('方塊 2', true);
await selectRow('圓柱 2', true);
ok('align panel shows for 3', await page.evaluate(() => document.querySelector('.align-panel h2')?.innerText.includes('多選 3 個')));
const before = await page.$$eval('.studio-tree li.multi', (es) => es.length);
ok('two rows marked as multi', before === 2);
await selectRow('方塊 1'); await selectRow('方塊 2', true); await selectRow('圓柱 2', true);
await page.click('button[aria-label="Y 對齊中"]');
await settle();
const p2 = await posOf('方塊 2');
ok('Y centre aligned to plate 1 (y = 0)', p2[1] === 0, JSON.stringify(p2));
await selectRow('方塊 1'); await selectRow('方塊 2', true);
await typeIn('input[aria-label="排列間距"]', 5); // the panel keeps its gap while the selection stays
await page.click('button[aria-label="X 排成一列"]');
await settle();
const p2b = await posOf('方塊 2');
ok('stacked along X with a 5 mm gap: plate 2 at −25+15+5+15 = 10', p2b[0] === 10, JSON.stringify(p2b));
// Group them: both rows tagged; leaving the group removes the tag.
await selectRow('方塊 1'); await selectRow('方塊 2', true);
await clickText('.align-panel button', '編輯群組');
await sleep(300);
ok('group tags on both rows', (await tags()).filter((t) => t.startsWith('編輯群組')).length === 2, (await tags()).join());
await selectRow('方塊 2');
ok('inspector shows the group note', await page.evaluate(() => !!document.querySelector('.group-note')));
await clickText('.group-note button', '退出編輯群組');
await sleep(300);
ok('one left in the group', (await tags()).filter((t) => t.startsWith('編輯群組')).length === 1);
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
