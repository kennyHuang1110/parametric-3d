// UI-06: named swatches, replace a colour everywhere, swap the two main colours, compare
// colour schemes, click a part to get to its colour.
// Acceptance: one-click colour changes can be undone; object grouping and colour-by-height
// stay as they were; swatches are recognisable by name.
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
const val = (page, sel) => page.$eval(sel, (e) => e.value.toLowerCase());
const pick = (page, scope, name) => page.evaluate((scope, name) => { const b = [...document.querySelectorAll(`${scope} .swatch-btn`)].find((x) => x.getAttribute('aria-label') === name); if (!b) throw new Error('no swatch ' + name); b.click(); }, scope, name);

// ---------- template page: name tag ----------
{
  const page = await open('/t/name-tag');
  await page.waitForSelector('#param-plateColor');
  await settle(page);
  const plate0 = await val(page, '#param-plateColor');
  const text0 = await val(page, '#param-textColor');
  ok('colour field shows a name next to the code', (await page.$eval('[data-param="plateColor"] .color-name', (e) => e.innerText)).length > 0);
  ok('swatches are folded until asked for', !(await page.$('[data-param="plateColor"] .swatch-row')));
  await page.click('[data-param="plateColor"] .swatch-toggle');
  await sleep(150);
  const names = await page.$$eval('[data-param="plateColor"] .swatch-btn', (es) => es.map((e) => e.innerText.trim()));
  ok('swatches carry their names (visible text and accessible name)', names.length >= 12 && ['白', '黑', '橘', '海軍藍'].every((n) => names.includes(n)), names.join());
  await pick(page, '[data-param="plateColor"]', '紅');
  await settle(page);
  ok('picking 紅 sets the plate colour and the name', (await val(page, '#param-plateColor')) === '#c0392b' && (await page.$eval('[data-param="plateColor"] .color-name', (e) => e.innerText)) === '紅');
  ok('the picked swatch is pressed', (await page.$eval('[data-param="plateColor"] .swatch-btn[aria-pressed="true"]', (e) => e.getAttribute('aria-label'))) === '紅');
  ok('復原配色 appears after a one-click change', !!(await page.$('.compare-undo')));
  await page.click('.compare-undo');
  await settle(page);
  ok('復原配色 puts the plate colour back, then goes away', (await val(page, '#param-plateColor')) === plate0 && !(await page.$('.compare-undo')));

  // Swap main and second colour.
  await page.click('.pair-swap');
  await settle(page);
  ok('⇄ 交換 swaps plate and text colours', (await val(page, '#param-plateColor')) === text0 && (await val(page, '#param-textColor')) === plate0);
  await page.click('.compare-undo');
  await settle(page);
  ok('…and one undo swaps them back', (await val(page, '#param-plateColor')) === plate0 && (await val(page, '#param-textColor')) === text0);
  ok('six named pairs', (await page.$$eval('.pair-row button:not(.pair-swap)', (es) => es.map((e) => e.innerText.trim()))).join() === '森林,海軍藍,石墨,黑白,莓果,薄荷');

  // Compare schemes: keep two, switch between them; only colours change.
  await clickText(page, '.pair-row button', '森林');
  await settle(page);
  await clickText(page, '.compare-head button', '＋ 加入目前配色');
  await sleep(300);
  ok('the same scheme cannot be added twice', await page.$eval('.compare-head button.secondary', (b) => b.disabled));
  await clickText(page, '.pair-row button', '海軍藍');
  await settle(page);
  await clickText(page, '.compare-head button', '＋ 加入目前配色');
  await sleep(300);
  const items = await page.$$eval('.compare-list li', (es) => es.map((e) => ({ on: e.classList.contains('on'), img: e.querySelector('img')?.src.slice(0, 22), label: e.querySelector('.compare-item').getAttribute('aria-label') })));
  ok('two candidates with pictures; the current one is marked', items.length === 2 && items.every((x) => x.img === 'data:image/jpeg;base64') && !items[0].on && items[1].on, JSON.stringify(items));
  ok('candidates are described by colour names', items[0].label.includes('深綠') && items[0].label.includes('暖金'), items[0].label);
  const pics = await page.$$eval('.compare-list img', (es) => es.map((e) => e.src));
  ok('the two pictures differ (each shows its own colours)', pics[0] !== pics[1]);
  // Change text, then apply the first candidate: colours go back, the text stays.
  await page.click('#param-text', { clickCount: 3 });
  await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
  await page.keyboard.type('Amy'); await page.keyboard.press('Enter');
  await settle(page);
  await page.click('.compare-list li:nth-child(1) .compare-item');
  await settle(page);
  ok('applying a candidate changes only the colours', (await val(page, '#param-plateColor')) === '#1f3a2a' && (await val(page, '#param-textColor')) === '#e6cba0' && (await page.$eval('#param-text', (e) => e.value)) === 'Amy');
  ok('marked candidate follows', (await page.$$eval('.compare-list li', (es) => es.map((e) => e.classList.contains('on')))).join() === 'true,false');
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#param-plateColor');
  await settle(page);
  ok('candidates survive a reload', (await page.$$('.compare-list li')).length === 2);
  await page.click('.compare-list li:nth-child(2) .compare-x');
  await sleep(200);
  ok('× removes a candidate', (await page.$$('.compare-list li')).length === 1);

  // Click the part in the preview: its colour field comes into view with the swatches open.
  await page.click('[data-pane-tab="check"]');
  await sleep(300);
  const box = await (await page.$('.stage canvas')).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await sleep(600);
  const hit = await page.evaluate(() => {
    const el = document.querySelector('.pf.flash');
    const r = el?.getBoundingClientRect();
    return el ? { key: el.dataset.param, open: !!el.querySelector('.swatch-row'), visible: r.top >= 0 && r.bottom <= innerHeight && r.width > 0 } : null;
  });
  ok('clicking the model goes to that part’s colour field, swatches open', !!hit && ['plateColor', 'textColor'].includes(hit.key) && hit.open && hit.visible, JSON.stringify(hit));
  // Dragging (orbiting) is not a click.
  await page.click('[data-pane-tab="check"]');
  await sleep(300);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  await sleep(400);
  ok('orbiting does not jump to the colour field', (await page.$eval('[data-pane-tab="check"]', (e) => e.getAttribute('aria-selected') === 'true' || e.classList.contains('on') || e.getAttribute('aria-pressed') === 'true')));
  await page.close();
}

// ---------- template with fixed colours, and one with a palette ----------
{
  const page = await open('/t/pen-holder');
  await page.waitForSelector('.stage canvas');
  await settle(page);
  ok('no colour params: no 配色比較', !(await page.$('.color-compare')));
  const box = await (await page.$('.stage canvas')).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await sleep(400);
  ok('fixed colour: says so instead of jumping', ((await page.$eval('.part-msg', (e) => e.innerText).catch(() => '')).includes('顏色是固定的')));
  await page.close();
  const p2 = await open('/t/phone-stand');
  await p2.waitForSelector('#param-palette');
  await settle(p2);
  const b2 = await (await p2.$('.stage canvas')).boundingBox();
  await p2.mouse.click(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await sleep(600);
  ok('palette template: clicking a part goes to 配色', (await p2.$eval('.pf.flash', (e) => e.dataset.param).catch(() => null)) === 'palette');
  await p2.close();
}

// ---------- studio: used colours, replace, swap, undo; colour by height kept ----------
{
  const page = await open('/studio');
  await page.waitForSelector('.studio-add-grid button', { timeout: 60000 });
  for (const k of ['方塊', '圓柱', '方塊']) { await clickText(page, '.studio-add-grid button', k); await settle(page); }
  const tree = () => page.$$eval('.studio-tree .tree-main .swatch', (es) => es.map((e) => { const m = getComputedStyle(e).backgroundColor.match(/\d+/g).map(Number); return '#' + m.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join(''); }));
  const c0 = await tree();
  ok('three bodies, three colours', c0.length === 3 && new Set(c0).size === 3, c0.join());
  // Body colour field: named swatch, one undo step.
  await page.click('[data-color-field="body-color"] .swatch-toggle');
  await sleep(150);
  await pick(page, '[data-color-field="body-color"]', '橘');
  await settle(page);
  ok('body colour by swatch', (await tree())[2] === '#e67e22');
  // Now two bodies share 橘 (the cylinder was the palette's orange already?) — make the first one orange too.
  await page.evaluate(() => document.querySelectorAll('.studio-tree .tree-main')[0].click());
  await sleep(300);
  await page.click('[data-color-field="body-color"] .swatch-toggle').catch(() => {});
  await sleep(150);
  if (!(await page.$('[data-color-field="body-color"] .swatch-row'))) await page.click('[data-color-field="body-color"] .swatch-toggle');
  await pick(page, '[data-color-field="body-color"]', '橘');
  await settle(page);
  const c1 = await tree();
  ok('first and third are 橘 now', c1[0] === '#e67e22' && c1[2] === '#e67e22', c1.join());

  await page.click('[data-pane-tab="check"]');
  await sleep(400);
  const used = () => page.$$eval('.used-colors li', (es) => es.map((e) => ({ color: e.dataset.used, name: e.querySelector('.used-name').innerText, where: e.querySelector('.used-where').innerText })));
  const u1 = await used();
  ok('used colours: most used first, named, with counts', u1[0].color === '#e67e22' && u1[0].name === '橘' && /^\d 處$/.test(u1[0].where), JSON.stringify(u1));
  const nUsed = u1.length;
  // Replace 橘 everywhere with 海軍藍.
  await page.click('.used-colors li:first-child .used-row button');
  await sleep(150);
  await pick(page, '.used-colors li:first-child', '海軍藍');
  await settle(page);
  const c2 = await tree();
  ok('replace: every 橘 body is 海軍藍, the others untouched', c2.filter((c) => c === '#1f2f4a').length === c1.filter((c) => c === '#e67e22').length && !c2.includes('#e67e22') && c2.every((c, i) => c1[i] === '#e67e22' || c === c1[i]), c2.join());
  await page.evaluate(() => document.body.focus());
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await settle(page);
  ok('one Ctrl+Z undoes the whole replacement', (await tree()).join() === c1.join(), (await tree()).join());
  // Swap the two most used.
  const before = await used();
  await clickText(page, '.used-head button', '⇄ 交換主副色');
  await settle(page);
  const c3 = await tree();
  const [A, B] = [before[0].color, before[1].color];
  ok('swap: the two main colours trade places', c3.every((c, i) => (c1[i] === A ? c === B : c1[i] === B ? c === A : c === c1[i])), `${c1.join()} → ${c3.join()}`);
  await page.evaluate(() => document.body.focus());
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await settle(page);
  ok('one Ctrl+Z undoes the swap', (await tree()).join() === c1.join());
  ok('used list count unchanged after undo', (await used()).length === nUsed);

  // Colour by height: the list switches to the plan's colours; replacing leaves bodies and heights alone.
  await clickText(page, '.color-plan .segmented button', '依高度換色');
  await sleep(300);
  await clickText(page, '.color-add button', '＋ 換色高度');
  await settle(page);
  const z0 = await page.$eval('input[aria-label="第 1 個換色高度"]', (e) => e.value);
  const uh = await used();
  ok('height mode lists 底色 and the change', uh.length === 2 && uh.some((u) => u.where === '底色') && uh.some((u) => u.where.startsWith('Z ')), JSON.stringify(uh));
  const li = uh.findIndex((u) => u.where.startsWith('Z ')) + 1;
  await page.click(`.used-colors li:nth-child(${li}) .used-row button`);
  await sleep(150);
  await pick(page, `.used-colors li:nth-child(${li})`, '白');
  await settle(page);
  ok('height mode: change colour replaced, height kept', (await val(page, 'input[aria-label="第 1 個換色顏色"]')) === '#f5f5f5' && (await page.$eval('input[aria-label="第 1 個換色高度"]', (e) => e.value)) === z0);
  ok('height mode: body colours untouched', (await tree()).join() === c1.join());
  await clickText(page, '.color-plan .segmented button', '依部件分色');
  await sleep(300);
  ok('back to parts: the body colours are listed again', (await used())[0].color === '#e67e22');
  await clickText(page, '.color-plan .segmented button', '依高度換色');
  await sleep(300);
  ok('the height plan is still there', (await val(page, 'input[aria-label="第 1 個換色顏色"]')) === '#f5f5f5');
  await page.close();
}

// ---------- phone: swatches are usable, nothing overflows ----------
{
  const page = await open('/t/name-tag', [390, 844]);
  await page.waitForSelector('#param-plateColor');
  await settle(page);
  await page.evaluate(() => document.querySelector('[data-param="plateColor"] .swatch-toggle').click());
  await sleep(200);
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, h: Math.min(...[...document.querySelectorAll('[data-param="plateColor"] .swatch-btn')].map((b) => b.getBoundingClientRect().height)), right: Math.max(...[...document.querySelectorAll('[data-param="plateColor"] .swatch-btn')].map((b) => b.getBoundingClientRect().right)) }));
  ok('phone: swatch row wraps inside the screen', m.sw <= 390 && m.right <= 390, JSON.stringify(m));
  ok('phone: swatches are at least 32 px tall', m.h >= 32, String(m.h));
  await page.close();
}

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
