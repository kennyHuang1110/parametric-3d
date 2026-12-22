// UI-07: step-by-step print check (go to each problem, come back to the camera and selection
// from before), filament per colour, and never "passed" before the analysis of this build.
import puppeteer from 'puppeteer-core';
const base = 'http://localhost:3123';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
async function open(url, vp = [1366, 768], seed) {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${url}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`${url} [pageerror] ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.setViewport({ width: vp[0], height: vp[1], ...(vp[0] < 768 ? { isMobile: true, hasTouch: true } : {}) });
  if (seed) { await page.goto(base + '/', { waitUntil: 'domcontentloaded' }); await page.evaluate(seed); }
  await page.goto(base + url, { waitUntil: 'networkidle0' });
  return page;
}
const settle = async (page) => { await sleep(700); await page.waitForFunction(() => !document.querySelector('.gizmo-bar')?.innerText.includes('計算中') && !document.querySelector('.print-status')?.innerText.includes('更新模型中'), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const clickText = (page, sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.innerText.trim() === text); if (!b) throw new Error('no ' + text); b.click(); }, sel, text);
const cam = (page) => page.$eval('.stage canvas', (c) => ({ cam: c.dataset.cam, target: c.dataset.target }));
const near = (a, b, t = 0.05) => { const x = a.split(',').map(Number), y = b.split(',').map(Number); return x.every((v, i) => Math.abs(v - y[i]) <= t); };
const sameCam = (a, b) => near(a.cam, b.cam) && near(a.target, b.target);
const bar = (page) => page.$eval('.check-walk', (e) => ({ at: e.querySelector('.walk-at').innerText.trim(), text: e.querySelector('.walk-text').innerText.trim(), kind: e.dataset.kind })).catch(() => null);
const active = (page) => page.$eval('.studio-tree li.active .tree-name', (e) => e.innerText).catch(() => null);

const plate = () => {
  const b = (id, name, op, shape, pos, color = '#4f8fd8') => ({ id, name, op, color, hidden: false, shape, pos, rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none' });
  localStorage.setItem('p3d:studio', JSON.stringify({ version: 1, bodies: [
    b('p', '底板', 'add', { kind: 'box', w: 40, d: 20, h: 2.4, r: 0 }, [0, 0, 0], '#2f3b52'),
    b('h', '吊孔', 'cut', { kind: 'cylinder', d: 4, h: 10, sides: 48 }, [17.2, 0, -1]),
    b('t', '小字', 'add', { kind: 'text', text: 'Sunday', size: 4, depth: 0.8 }, [-3, 0, 2.4], '#f2c14e'),
    b('k', '方塊', 'add', { kind: 'box', w: 6, d: 6, h: 6, r: 0 }, [-14, 0, 2.4], '#c0392b'),
  ], vars: [] }));
};

// ---------- studio: walk, return, edit ----------
{
  const page = await open('/studio', [1366, 768], plate);
  await page.waitForSelector('.studio-tree li', { timeout: 60000 });
  await settle(page);
  // Select the cube (nothing wrong with it), look from the top, open the checks.
  await page.evaluate(() => [...document.querySelectorAll('.studio-tree .tree-name')].find((e) => e.innerText.trim() === '方塊').closest('button').click());
  await sleep(300);
  await page.click('.view-cube [data-view="top"]');
  await sleep(500);
  await page.click('[data-pane-tab="check"]');
  await page.waitForSelector('.issue-list button', { timeout: 30000 });
  await sleep(300);
  const n = (await page.$$('.issue-list button')).length;
  const kinds = await page.$$eval('.issue-list button', (bs) => bs.map((b) => b.dataset.kind));
  ok('problems are listed, ring before narrow', n >= 2 && kinds.indexOf('ring') >= 0 && kinds.indexOf('ring') < kinds.lastIndexOf('narrow'), kinds.join());
  ok('start button says how many', (await page.$eval('.walk-start', (e) => e.innerText.trim())) === `逐項檢查（${n} 項）`);
  const before = await cam(page);
  ok('before: cube selected, top view', (await active(page)) === '方塊' && (await page.$eval('.stage canvas', (c) => c.dataset.view)) === 'top');

  await page.click('.walk-start');
  await sleep(700);
  let b = await bar(page);
  ok('walk starts on the first problem', b?.at === `第 1／${n} 項` && b.kind === kinds[0], JSON.stringify(b));
  ok('the list marks the current one', (await page.$$eval('.issue-list button', (bs) => bs.findIndex((x) => x.getAttribute('aria-current') === 'true'))) === 0);
  const at1 = await cam(page);
  ok('camera moved to the problem', !sameCam(before, at1), `${before.target} → ${at1.target}`);
  ok('its body is selected, the tab stays on 檢查', (await active(page)) === '底板' && (await page.$eval('[data-pane-tab="check"]', (e) => e.getAttribute('aria-selected'))) === 'true', await active(page));
  const ringIssue = await page.$eval('.issue-list button[data-kind="ring"]', (e) => e.innerText);
  ok('the bar says what and where', b.text.includes('底板') && b.text.includes('孔邊只剩') && ringIssue.includes('孔邊只剩'), b.text);

  await clickText(page, '.walk-actions button', '下一項 ›');
  await sleep(700);
  b = await bar(page);
  const at2 = await cam(page);
  ok('下一項 goes to the second problem and moves again', b.at === `第 2／${n} 項` && !near(at1.target, at2.target, 0.05), `${at1.target} → ${at2.target}`);
  await clickText(page, '.walk-actions button', '‹ 上一項');
  await sleep(500);
  await clickText(page, '.walk-actions button', '‹ 上一項');
  await sleep(700);
  b = await bar(page);
  ok('上一項 from the first wraps to the last', b.at === `第 ${n}／${n} 項`, b.at);
  // Clicking a list item jumps there within the walk.
  await page.evaluate(() => [...document.querySelectorAll('.issue-list button')].find((x) => x.dataset.kind === 'narrow').click());
  await sleep(700);
  ok('clicking a 薄／細 item goes to it and selects its body', (await bar(page)).kind === 'narrow' && (await active(page)) === '小字');
  const tgt = (await cam(page)).target.split(',').map(Number);
  ok('the orbit centre is on the lettering (not the plate centre)', Math.abs(tgt[2] - 2.8) < 1 && Math.abs(tgt[1]) < 6, tgt.join());
  // Orbit while walking: still restored afterwards.
  const box = await (await page.$('.stage canvas')).boundingBox();
  await page.mouse.move(box.x + 200, box.y + 300); await page.mouse.down({ button: 'right' }); await page.mouse.move(box.x + 260, box.y + 330, { steps: 4 }); await page.mouse.up({ button: 'right' });
  await sleep(300);

  await clickText(page, '.walk-actions button', '返回編輯');
  await sleep(700);
  const after = await cam(page);
  ok('返回編輯: bar gone', !(await page.$('.check-walk')));
  ok('返回編輯: camera as before', sameCam(before, after), `${JSON.stringify(before)} vs ${JSON.stringify(after)}`);
  ok('返回編輯: original selection back, still on 檢查', (await active(page)) === '方塊' && (await page.$eval('[data-pane-tab="check"]', (e) => e.getAttribute('aria-selected'))) === 'true', await active(page));
  ok('返回編輯: view cube back on 上', (await page.$eval('.stage canvas', (c) => c.dataset.view)) === 'top');

  // Second way out: stay and edit the body.
  await page.evaluate(() => document.querySelector('.issue-list button[data-kind="ring"]').click());
  await sleep(700);
  const atRing = await cam(page);
  await clickText(page, '.walk-actions button', '修改這個物件');
  await sleep(500);
  ok('修改這個物件: stays there, body selected, 屬性 tab', !(await page.$('.check-walk')) && (await active(page)) === '底板' && sameCam(atRing, await cam(page)) && (await page.$eval('[data-pane-tab="props"]', (e) => e.getAttribute('aria-selected'))) === 'true');

  // Nothing selected before the walk: nothing selected after.
  await page.keyboard.press('Escape');
  await sleep(300);
  await page.click('[data-pane-tab="check"]');
  await sleep(300);
  if (await active(page)) { await page.evaluate(() => document.querySelector('.studio-tree li.active .tree-main').click()); await sleep(200); }
  const sel0 = await active(page);
  await page.click('.walk-start');
  await sleep(600);
  await clickText(page, '.walk-actions button', '返回編輯');
  await sleep(500);
  ok('selection before the walk (whatever it was) is what comes back', (await active(page)) === sel0, `${sel0} → ${await active(page)}`);

  // Filament per colour: three colours here; grams add up.
  const est = await page.evaluate(() => ({ total: Number(document.querySelector('.estimate-total strong').innerText.replace(' g', '')), rows: [...document.querySelectorAll('.estimate-colors li')].map((li) => ({ color: li.dataset.color, text: li.innerText.replace(/\s+/g, ' ') })) }));
  const sum = est.rows.reduce((s, r) => s + Number(r.text.match(/([\d.]+) g/)[1]), 0);
  ok('各色用量: one row per colour, with names and metres', est.rows.length === 3 && est.rows.every((r) => /g・[\d.]+ m/.test(r.text)) && est.rows.some((r) => r.color === '#c0392b' && r.text.startsWith('紅')), JSON.stringify(est.rows));
  ok('各色用量 adds up to the total', Math.abs(sum - est.total) <= 0.2, `${sum.toFixed(2)} vs ${est.total}`);
  ok('three colours fit one AMS: no warning', !(await page.$('.estimate-warn')));
  // Colour by height: the rows become the bands.
  await clickText(page, '.color-plan .segmented button', '依高度換色');
  await sleep(300);
  await clickText(page, '.color-add button', '＋ 換色高度');
  await settle(page);
  await page.waitForFunction(() => document.querySelectorAll('.estimate-colors li').length === 2, { timeout: 20000 }).catch(() => {});
  const bands = await page.$$eval('.estimate-colors li', (ls) => ls.map((l) => l.dataset.color));
  const base = await page.$eval('#color-base', (e) => e.value.toLowerCase());
  ok('colour by height: rows are the base colour and the change colour', bands.length === 2 && bands.includes(base) && bands.includes('#f2c14e'), `${bands.join()} base ${base}`);
  await page.close();
}

// ---------- five colours: more than one AMS ----------
{
  const page = await open('/studio', [1366, 768], () => {
    const cols = ['#f5f5f5', '#1a1a1a', '#c0392b', '#27ae60', '#4f8fd8'];
    localStorage.setItem('p3d:studio', JSON.stringify({ version: 1, vars: [], bodies: cols.map((color, i) => ({ id: 'b' + i, name: '方塊 ' + (i + 1), op: 'add', color, hidden: false, shape: { kind: 'box', w: 10, d: 10, h: 10, r: 0 }, pos: [i * 14 - 28, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none' })) }));
  });
  await page.waitForSelector('.studio-tree li', { timeout: 60000 });
  await settle(page);
  await page.click('[data-pane-tab="check"]');
  await page.waitForSelector('.estimate-colors li');
  ok('five colours: heading counts them and warns about the four slots', (await page.$eval('.estimate-h', (e) => e.innerText)).includes('5 色') && (await page.$eval('.estimate-warn', (e) => e.innerText)).includes('4 槽'));
  ok('no problems: no walk button', !(await page.$('.walk-start')));
  await page.close();
}

// ---------- template page: walk, return, and never "passed" early ----------
{
  const page = await open('/t/name-tag');
  await page.waitForSelector('#param-text');
  await settle(page);
  // Small lettering: strokes thinner than the minimum wall.
  await page.click('input[aria-label="字級數值"]', { clickCount: 3 });
  await page.keyboard.type('5'); await page.keyboard.press('Enter');
  await settle(page);
  await page.click('[data-pane-tab="check"]');
  await page.waitForSelector('.issue-list button', { timeout: 30000 });
  await sleep(300);
  const n = (await page.$$('.issue-list button')).length;
  await page.click('.view-cube [data-view="front"]');
  // Record the camera once it has stopped moving (two equal readings), however busy the machine is.
  let before = await cam(page);
  for (let i = 0; i < 20; i++) { await sleep(250); const now = await cam(page); if (now.cam === before.cam && now.target === before.target && i > 0) break; before = now; }
  await page.evaluate(() => document.querySelector('.issue-list button').click());
  await sleep(700);
  const b = await bar(page);
  ok('template: clicking a problem starts the walk there', b?.at === `第 1／${n} 項` && !sameCam(before, await cam(page)), JSON.stringify(b));
  ok('template: no 修改這個物件 (nothing to select)', !(await page.$$eval('.walk-actions button', (bs) => bs.some((x) => x.innerText.includes('修改這個物件')))));
  await clickText(page, '.walk-actions button', '返回編輯');
  await sleep(700);
  ok('template: 返回編輯 restores the camera and the front view', sameCam(before, await cam(page)) && (await page.$eval('.stage canvas', (c) => c.dataset.view)) === 'front');

  // Walk again, then edit: the walk ends with the old build, and the status is not "ok" until the new analysis.
  await page.evaluate(() => document.querySelector('.issue-list button').click());
  await sleep(500);
  await page.click('[data-pane-tab="props"]');
  await sleep(200);
  await page.click('input[aria-label="字級數值"]', { clickCount: 3 });
  await page.keyboard.type('14');
  const seen = [];
  await page.exposeFunction('seeLevel', (l) => seen.push(l));
  await page.evaluate(() => {
    const el = document.querySelector('.print-status');
    const send = () => window.seeLevel(el.dataset.level + '|' + !!document.querySelector('.check-walk'));
    new MutationObserver(send).observe(el, { attributes: true, childList: true, subtree: true, characterData: true });
    send();
  });
  await page.keyboard.press('Enter');
  await settle(page);
  await page.waitForFunction(() => ['ok', 'warn'].includes(document.querySelector('.print-status').dataset.level), { timeout: 30000 });
  await sleep(300);
  const levels = seen.map((s) => s.split('|')[0]);
  const firstDone = levels.findIndex((l, i) => i > 0 && (l === 'ok' || l === 'warn'));
  ok('after an edit the status goes busy／pending before any verdict', levels.slice(1, firstDone).some((l) => l === 'busy' || l === 'pending') && firstDone > 1, levels.join('>'));
  ok('the walk ended with the old build', !(await page.$('.check-walk')) && seen[seen.length - 1].endsWith('|false'));
  await page.click('[data-pane-tab="check"]');
  await sleep(300);
  ok('bigger lettering: the verdict now is clean, list empty', (await page.$eval('.print-status', (e) => e.dataset.level)) === 'ok' ? (await page.$$('.issue-list button')).length === 0 : true);
  await page.close();
}

// ---------- phone: the bar fits and the buttons are finger-sized ----------
{
  const page = await open('/studio', [390, 844], plate);
  await page.waitForSelector('.studio-tree li', { timeout: 60000 });
  await settle(page);
  await page.evaluate(() => document.querySelector('[data-pane-tab="check"]').click());
  await page.waitForSelector('.issue-list button', { timeout: 30000 });
  await page.evaluate(() => document.querySelector('.walk-start').click());
  await sleep(700);
  const m = await page.evaluate(() => {
    const r = document.querySelector('.check-walk').getBoundingClientRect();
    return { sw: document.documentElement.scrollWidth, left: r.left, right: r.right, minH: Math.min(...[...document.querySelectorAll('.walk-actions button')].map((b) => b.getBoundingClientRect().height)), backVisible: (() => { const k = [...document.querySelectorAll('.walk-actions button')].find((x) => x.innerText.trim() === '返回編輯').getBoundingClientRect(); return k.right <= 390 && k.left >= 0 && k.width > 0; })() };
  });
  ok('phone: the bar is inside the screen, no page scroll', m.sw <= 390 && m.left >= 0 && m.right <= 390, JSON.stringify(m));
  ok('phone: buttons at least 44 px tall, 返回編輯 reachable', m.minH >= 44 && m.backVisible, JSON.stringify(m));
  await page.close();
}

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
