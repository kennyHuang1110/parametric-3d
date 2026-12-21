// docs/UIUX.md T02, T03, T05, T07, T09: quick fields and swatches on template pages, tab switching on a
// tablet, blocked exports that say why and jump there, and keyboard handling of the 更多／專案 menu.
import puppeteer from 'puppeteer-core';
const base = 'http://localhost:3123';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
async function open(url, vp = [1366, 768]) {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${url}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`${url} [pageerror] ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.setViewport({ width: vp[0], height: vp[1] });
  await page.goto(base + url, { waitUntil: 'networkidle0' });
  return page;
}
const settle = async (page) => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中') && !document.querySelector('.print-status')?.innerText.includes('更新模型中'), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const clickText = (page, sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const typeIn = async (page, sel, v) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await settle(page); };
const status = (page) => page.$eval('.print-status', (e) => ({ level: e.dataset.level, text: e.innerText.trim() }));
const size = (page) => page.evaluate(() => document.querySelector('.hud-stats')?.innerText.match(/尺寸\s*([\d.]+) × ([\d.]+) × ([\d.]+)/)?.slice(1, 4).map(Number) ?? null);

// ---------- T02 name tag ----------
{
  const page = await open('/t/name-tag');
  await page.waitForSelector('.hud dd', { timeout: 60000 });
  await settle(page);
  ok('T02 quick fields first: text, size, effect, swatches, colours, hole', (await page.$$eval('.quick-group .pf, .quick-group .pair-swatches', (es) => es.length)) === 7);
  ok('T02 advanced collapsed, lists what it holds', await page.$eval('details.advanced', (d) => !d.open && d.querySelector('summary').innerText.includes('字距')));
  await typeIn(page, '#param-text', 'Amy');
  const s1 = await size(page);
  ok('T02 text change rebuilds (narrower plate)', s1 && s1[0] < 70, JSON.stringify(s1));
  ok('T02 changed field marked with 還原', (await page.$$eval('.pf.changed', (es) => es.length)) >= 1 && (await page.$eval('.pf.changed .field-reset', (e) => e.innerText)).includes('你好 Hello'));
  await clickText(page, '.pair-row button', '森林');
  await settle(page);
  const colors = await page.$$eval('.quick-group input[type=color]', (es) => es.map((e) => e.value));
  ok('T02 swatch sets both colours in one go', colors.join() === '#1f3a2a,#e6cba0', colors.join());
  ok('T02 swatch shows as chosen', (await page.$eval('.pair-row button[aria-pressed="true"]', (e) => e.innerText.trim())) === '森林');
  await page.select('#param-style', 'engrave');
  await settle(page);
  ok('T02 engrave: the text colour field is gone', !(await page.$('#param-textColor')), '');
  ok('T02 engrave: still one part', (await page.$eval('.stat-count dd', (e) => e.innerText)).includes('1 個部件'));
  await page.select('#param-style', 'raised');
  await settle(page);
  await page.click('#param-hole');
  await settle(page);
  const s2 = await size(page);
  ok('T02 hole off: plate gets shorter', s2 && s2[0] < s1[0], `${s1} → ${s2}`);
  const changedBefore = await page.$$eval('.pf.changed', (es) => es.length);
  await page.evaluate(() => document.querySelector('.pf.changed .field-reset').click());
  await settle(page);
  ok('T02 還原 puts a field back', (await page.$$eval('.pf.changed', (es) => es.length)) === changedBefore - 1, String(changedBefore));
  const st = await status(page);
  ok('T02 status reached a verdict (never "ok" before the analysis)', ['ok', 'warn'].includes(st.level), JSON.stringify(st));
  await page.close();
}

// ---------- T03 coaster ----------
{
  const page = await open('/t/plate-coaster');
  await page.waitForSelector('.hud dd', { timeout: 60000 });
  await settle(page);
  await typeIn(page, '#param-topText', 'CHAMPION');
  await typeIn(page, '#param-bottomText', 'Evangelina Montgomery Sterling');
  const banner = await page.evaluate(() => document.querySelector('.stage .banner')?.innerText ?? '');
  ok('T03 long bottom text: auto-fit note still shown', banner.includes('為了放進') || banner.includes('放不下'), banner);
  await page.evaluate(() => { const d = document.querySelector('details.advanced'); d.open = true; d.dispatchEvent(new Event('toggle')); });
  await sleep(300);
  await typeIn(page, 'input[aria-label="弧形最多佔數值"]', 170);
  await typeIn(page, '#param-diameter + *, input[aria-label="直徑數值"]', 120).catch(async () => typeIn(page, 'input[aria-label="直徑數值"]', 120));
  const s = await size(page);
  ok('T03 advanced and quick fields both drive the model (diameter 120)', s && Math.abs(s[0] - 120) < 0.5, JSON.stringify(s));
  await page.close();
}

// ---------- T05 tablet: tabs keep selection and scroll ----------
{
  const page = await open('/studio', [1024, 768]);
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  const add = async (l) => { await page.click('[data-pane-tab="objects"]'); await page.evaluate((l) => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === l).click(), l); await settle(page); };
  for (const l of ['方塊', '圓柱', '方塊', '圓柱', '方塊', '文字']) await add(l);
  ok('T05 adding switches to 屬性 with the new body', (await page.$eval('[data-pane-tab="props"]', (b) => b.getAttribute('aria-selected'))) === 'true' && !!(await page.$('#param-shape-text')));
  await page.$eval('.pane-props', (e) => { e.scrollTop = 220; e.dispatchEvent(new Event('scroll')); });
  await page.click('[data-pane-tab="check"]');
  await sleep(300);
  ok('T05 check tab shows the checks', await page.$eval('.pane-check', (e) => !!e.offsetParent && e.innerText.includes('列印檢查')));
  await page.click('[data-pane-tab="props"]');
  await sleep(300);
  ok('T05 back on 屬性: same body, scroll kept', (await page.$eval('#body-name', (e) => e.value)) === '文字 1' && (await page.$eval('.pane-props', (e) => e.scrollTop)) > 150, String(await page.$eval('.pane-props', (e) => e.scrollTop)));
  const c0 = await page.$eval('canvas', (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height), e.width / e.height]; });
  await page.click('.pane-toggle.right');
  await sleep(600);
  const c1 = await page.$eval('canvas', (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height), e.width / e.height]; });
  ok('T05 collapsing the side panel widens the preview without distortion', c1[0] > c0[0] + 200 && Math.abs(c1[2] - c1[0] / c1[1]) < 0.02, `${c0} → ${c1}`);
  await page.click('.pane-toggle.right');
  await sleep(600);
  ok('T05 reopened: still the text body', (await page.$eval('#body-name', (e) => e.value)) === '文字 1');
  await page.close();
}

// ---------- T07 blocked exports say why and lead there ----------
{
  const page = await open('/studio');
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  await page.evaluate(() => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === '圓環').click());
  await settle(page);
  await page.evaluate(() => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === '方塊').click());
  await settle(page);
  // Fail the torus step, then select the box: the status leads back to the torus.
  await page.evaluate(() => [...document.querySelectorAll('.studio-tree .tree-name')].find((e) => e.innerText.trim() === '圓環 1').closest('button').click());
  await sleep(300);
  await typeIn(page, 'input[aria-label="外徑數值"]', 4);
  await page.evaluate(() => [...document.querySelectorAll('.studio-tree .tree-name')].find((e) => e.innerText.trim() === '方塊 1').closest('button').click());
  await sleep(300);
  let st = await status(page);
  ok('T07 failed step: status blocked with the reason', st.level === 'blocked' && st.text.includes('外徑要大於粗細'), JSON.stringify(st));
  ok('T07 export buttons off', await page.$$eval('.hud-actions button', (bs) => bs.every((b) => b.disabled)));
  await page.click('.print-status');
  await sleep(400);
  ok('T07 clicking the status selects the failing body', (await page.$eval('#body-name', (e) => e.value)) === '圓環 1');
  await typeIn(page, 'input[aria-label="外徑數值"]', 30);
  st = await status(page);
  ok('T07 fixed: no longer blocked, exports on', st.level !== 'blocked' && (await page.$$eval('.hud-actions button', (bs) => bs.every((b) => !b.disabled))), JSON.stringify(st));
  // A change starts a rebuild: right after it, the exports are off and the status says the model is updating.
  await page.click('input[aria-label="外徑數值"]', { clickCount: 3 });
  await page.keyboard.type('33');
  const during = await page.evaluate(() => new Promise((res) => { document.querySelector('input[aria-label="外徑數值"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); requestAnimationFrame(() => res({ s: document.querySelector('.print-status').dataset.level, off: [...document.querySelectorAll('.hud-actions button')].every((b) => b.disabled) })); }));
  ok('T07 during a rebuild: status busy and exports off', during.s === 'busy' && during.off, JSON.stringify(during));
  await settle(page);
  // Partial preview blocks, and the status click shows everything again.
  await page.evaluate(() => document.querySelector('.studio-tree > ol > li button[aria-label^="預覽到"]').click());
  await settle(page);
  st = await status(page);
  ok('T07 partial preview: blocked', st.level === 'blocked' && st.text.includes('只預覽到'), JSON.stringify(st));
  await page.click('.print-status');
  await settle(page);
  ok('T07 status click shows all steps again', !(await page.$('.banner-step')) && (await status(page)).level !== 'blocked');
  await page.close();
}

// ---------- Timeline row menu (feedback): hide / move live in ⋯, the name keeps its room ----------
{
  const page = await open('/studio');
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  for (const l of ['方塊', '圓柱']) { await page.evaluate((l) => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === l).click(), l); await settle(page); }
  const names = () => page.$$eval('.studio-tree .tree-name', (es) => es.map((e) => e.innerText));
  await page.click('.studio-tree > ol > li:first-child .row-menu .more-button');
  await sleep(200);
  ok('row menu opens with hide and move', await page.$eval('.studio-tree > ol > li:first-child .row-menu .more-items', (m) => !m.hidden && m.innerText.includes('往後') && m.innerText.includes('隱藏')));
  await page.evaluate(() => [...document.querySelectorAll('.studio-tree > ol > li:first-child .row-menu .more-items button')].find((b) => b.innerText.trim() === '往後').click());
  await settle(page);
  ok('往後 moves the body down', (await names()).join() === '圓柱 1,方塊 1', (await names()).join());
  await page.evaluate(() => [...document.querySelectorAll('.studio-tree > ol > li:first-child .row-menu .more-items button')].find((b) => b.innerText.startsWith('隱藏')).click());
  await settle(page);
  ok('隱藏 hides it', await page.$eval('.studio-tree > ol > li:first-child', (l) => l.classList.contains('hidden-body')));
  const cut = await page.$$eval('.studio-tree .tree-name', (es) => es.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText));
  ok('names are not truncated', cut.length === 0, cut.join());
  await page.close();
}

// ---------- T09 menu keyboard ----------
{
  const page = await open('/studio');
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  await page.evaluate(() => [...document.querySelectorAll('.studio-add-grid button')].find((b) => b.innerText.trim() === '方塊').click());
  await settle(page);
  const trigger = '.topbar .more-button';
  await page.focus(trigger);
  await page.keyboard.press('Enter');
  await sleep(200);
  ok('T09 Enter opens the menu, focus moves into it', await page.evaluate(() => !document.querySelector('.more-items').hidden && document.querySelector('.more-items').contains(document.activeElement)));
  ok('T09 trigger reports expanded', (await page.$eval(trigger, (b) => b.getAttribute('aria-expanded'))) === 'true');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Delete');
  await sleep(300);
  ok('T09 Delete inside the menu does not delete the selected body', (await page.$$('.studio-tree > ol > li')).length === 1);
  await page.keyboard.press('Escape');
  await sleep(200);
  ok('T09 Esc closes the menu and returns focus to its button', await page.evaluate(() => document.querySelector('.more-items').hidden && document.activeElement === document.querySelector('.topbar .more-button')));
  ok('T09 Esc in the menu did not clear the selection', !!(await page.$('#body-name')));
  // Opening a dialog from the menu: background shortcuts stay off while it is open.
  await page.click(trigger);
  await clickText(page, '.studio-top-actions button', '批次客製…');
  await page.waitForSelector('.modal');
  await page.keyboard.press('w'); await page.keyboard.press('Delete');
  await sleep(300);
  ok('T09 keys in a dialog do not reach the canvas', (await page.$$('.studio-tree > ol > li')).length === 1);
  await page.keyboard.press('Escape');
  await sleep(300);
  ok('T09 Esc closes the dialog', !(await page.$('.modal')));
  // IME: composing text in a field must not trigger shortcuts or submit early.
  await page.evaluate(() => document.querySelector('#body-name').focus());
  await page.evaluate(() => { const el = document.activeElement; el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, isComposing: true })); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, isComposing: true })); el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '方' })); });
  await sleep(300);
  ok('T09 composing in a field: no shortcut, nothing deleted', (await page.$$('.studio-tree > ol > li')).length === 1 && (await page.$eval('.gizmo-bar button[aria-pressed="true"]', (b) => b.innerText)) === '移動');
  await page.close();
}
ok('no console errors', logs.length === 0, logs.join('\n'));
await browser.close();
process.exitCode = fails ? 1 : 0;
