// Review 2026-12-22, P0: the single preview, the status line, the check list and the batch report
// judge a model by the same layout remarks. Jersey tag, body width 30 mm, number 88.
//   AMY                      no remarks            → ok, packed
//   RIVER RUNNERS            shrunk + merged       → warn, packed only when asked
//   新北市週末匹克球隊         too wide at min size  → error, reported and skipped
//   新北市週末匹克球代表隊     too wide + outside    → error, reported and skipped
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
const base = 'http://localhost:3123';
const dl = path.resolve('downloads-verdicts', Date.now().toString(36));
fs.mkdirSync(dl, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('dialog', (d) => d.accept());
await page.setViewport({ width: 1366, height: 768 });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, browserContextId: ctx.id });
const settle = async () => { await sleep(700); await page.waitForFunction(() => ['ok', 'warn', 'blocked'].includes(document.querySelector('.print-status')?.dataset.level), { timeout: 60000 }).catch(() => {}); await sleep(400); };
const status = () => page.$eval('.print-status', (e) => ({ level: e.dataset.level, items: e.title }));
const banner = () => page.$eval('.model-notes', (e) => ({ level: e.dataset.level, text: e.innerText.trim(), warn: e.classList.contains('banner-warn') })).catch(() => null);
const list = () => page.$$eval('.layout-notes li', (ls) => ls.map((l) => ({ level: l.dataset.level, code: l.dataset.code, field: l.dataset.field, text: l.innerText.replace(/\s+/g, ' ').trim() })));
const tab = async (id) => { await page.click(`[data-pane-tab="${id}"]`); await sleep(300); };
const open = async (values) => {
  await page.goto(`${base}/t/team-jersey`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((v) => localStorage.setItem('p3d:values:team-jersey', JSON.stringify(v)), { number: '88', width: 30, ...values });
  await page.goto(`${base}/t/team-jersey`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#param-player');
  await settle();
};
const setPlayer = async (v, wait = true) => { await page.click('#param-player', { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type(v); if (wait) await settle(); };

// ---------- single preview ----------
await open({ player: 'AMY' });
ok('short name: no banner, status clean', (await banner()) === null && (await status()).level === 'ok');
await tab('check');
ok('short name: nothing under 文字排版', (await list()).length === 0);

await open({ player: 'RIVER RUNNERS' });
let b = await banner(), st = await status();
ok('long English name: the banner is a warning and says what happened', b?.level === 'warn' && b.warn && b.text.includes('字級 6.5 →') && b.text.includes('黏在一起'), JSON.stringify(b));
ok('…and the status line counts it instead of a green tick', st.level === 'warn' && st.items.includes('黏在一起'), JSON.stringify(st));
ok('…but information (the shrink) is not counted as a warning', !st.items.includes('為了放進'));
await tab('check');
let L = await list();
ok('check list: shrink is information, merge is a warning, both on 名字', L.length === 2 && L[0].code === 'text.shrunk' && L[0].level === 'info' && L[1].code === 'text.merged' && L[1].level === 'warn' && L.every((x) => x.field === 'player' && x.text.includes('名字')), JSON.stringify(L));
// Click the warning: to the field, from above.
await page.click('.layout-notes li[data-code="text.merged"] button');
await sleep(700);
const went = await page.evaluate(() => ({ tab: document.querySelector('[data-pane-tab="props"]').getAttribute('aria-selected'), flash: document.querySelector('.pf.flash')?.dataset.param, view: document.querySelector('.stage canvas').dataset.view }));
ok('clicking the remark goes to its field and looks from above', went.tab === 'true' && went.flash === 'player' && went.view === 'top', JSON.stringify(went));
const mergedText = (await list()).find((x) => x.code === 'text.merged')?.text ?? (await page.evaluate(() => document.querySelector('.model-notes')?.innerText ?? ''));
const sel = await page.$eval('#param-player', (e) => ({ focused: document.activeElement === e, picked: e.value.slice(e.selectionStart, e.selectionEnd), start: e.selectionStart }));
ok('…and highlights the fused characters in the field, counted as typed', sel.focused && sel.picked.length >= 2 && !sel.picked.startsWith(' ') && (await page.evaluate(() => document.querySelector('.model-notes').innerText)).includes(`「${sel.picked[0]}」與`), JSON.stringify(sel));
// Try a lighter bold: preview first, then keep or go back in one step.
await tab('check');
const offer = await page.$eval('.layout-offer', (e) => e.innerText.trim()).catch(() => '');
ok('a lighter bold is offered', offer === '試用加粗 0.10 mm', offer);
await page.click('.layout-offer');
await settle();
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('p3d:values:team-jersey')).bold ?? 0.2);
const shownBold = async () => { await tab('props'); await page.evaluate(() => { const d = document.querySelector('details.advanced'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(200); const v = await page.$eval('input[aria-label="加粗數值"]', (e) => Number(e.value)); await tab('check'); return v; };
const trialText = await page.$eval('.layout-trial', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => '');
ok('trying it previews 0.10 mm and offers 保留／還原', trialText.includes('加粗 0.10 mm（原本 0.20 mm）') && (await shownBold()) === 0.1, trialText);
ok('…without saving it: what is stored is still 0.20 mm', (await stored()) === 0.2, String(await stored()));
// Reload without pressing 保留: back to the value from before.
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('#param-player');
await settle();
ok('reload before 保留: the bold is 0.20 mm again, no trial left over', (await shownBold()) === 0.2 && !(await page.$('.layout-trial')) && (await stored()) === 0.2);
// Try again, then go back in one step.
await page.click('.layout-offer');
await settle();
await page.evaluate(() => [...document.querySelectorAll('.layout-trial button')].find((x) => x.innerText.trim() === '還原').click());
await settle();
ok('還原 puts the bold back in one step and the warning returns', (await shownBold()) === 0.2 && (await stored()) === 0.2 && !(await page.$('.layout-trial')) && (await list()).some((x) => x.code === 'text.merged'));
// Try and keep: only now is it saved, and it survives a reload.
await page.click('.layout-offer');
await settle();
await page.evaluate(() => [...document.querySelectorAll('.layout-trial button')].find((x) => x.innerText.trim() === '保留').click());
await sleep(400);
ok('保留 saves 0.10 mm', (await stored()) === 0.1 && !(await page.$('.layout-trial')));
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('#param-player');
await settle();
ok('…and it is still 0.10 mm after a reload', (await shownBold()) === 0.1);
// Without bold the name only shrinks: information, green tick allowed.
await open({ player: 'RIVER RUNNERS', bold: 0 });
b = await banner();
ok('only shrunk: an information banner with the actual size, not a warning', b?.level === 'info' && !b.warn && b.text.includes('字級 6.5 →'), JSON.stringify(b));
ok('…and no layout warning in the status', !(await status()).items.includes('為了放進') && !(await status()).items.includes('黏在一起'));

await open({ player: '新北市週末匹克球隊' });
b = await banner(); st = await status();
ok('nine characters: says the room and the excess, as an error', b?.level === 'error' && b.text.includes('比 25.2 mm 多 1.8 mm'), JSON.stringify(b));
ok('…status is not a green tick and names the reason', st.level === 'warn' && st.items.includes('文字放不下'), JSON.stringify(st));
await tab('check');
L = await list();
ok('check list marks it as an error on 名字', L.some((x) => x.code === 'text.overflow' && x.level === 'error' && x.field === 'player'), JSON.stringify(L));

await open({ player: '新北市週末匹克球代表隊' });
await tab('check');
L = await list();
ok('eleven characters: overflow and outside the jersey are separate remarks', L.some((x) => x.code === 'text.overflow' && x.text.includes('多 7.8 mm')) && L.some((x) => x.code === 'layout.outside' && x.level === 'error'), JSON.stringify(L.map((x) => x.code)));
// Exporting with a layout error asks first; 回去修改 exports nothing, 仍要匯出 does.
const before3mf = () => fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).length;
const n0 = before3mf();
await sleep(1100);
await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click());
await page.waitForSelector('.export-confirm');
const reasons = await page.$$eval('.export-confirm-reasons li', (ls) => ls.map((l) => l.innerText));
ok('export with an error asks first and lists the errors only', reasons.length === 2 && reasons.some((r) => r.includes('名字：') && r.includes('多 7.8 mm')) && reasons.some((r) => r.includes('超出實體')) && !reasons.some((r) => r.includes('黏在一起')), reasons.join(' | '));
ok('回去修改 has the focus', await page.evaluate(() => document.activeElement?.innerText.trim() === '回去修改'));
await page.keyboard.press('Enter');
await sleep(1200);
ok('回去修改 closes the dialog and nothing is downloaded', !(await page.$('.export-confirm')) && before3mf() === n0);
await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click());
await page.waitForSelector('.export-confirm');
await page.evaluate(() => [...document.querySelectorAll('.export-confirm button')].find((x) => x.innerText.trim() === '仍要匯出').click());
for (let i = 0; i < 80 && before3mf() === n0; i++) await sleep(250);
ok('仍要匯出 downloads the file', before3mf() === n0 + 1 && !(await page.$('.export-confirm')));
// Fixed: a wider jersey takes the errors away.
await tab('props');
await page.click('input[aria-label="衣身寬數值"]', { clickCount: 3 }); await page.keyboard.type('90'); await page.keyboard.press('Enter');
await settle();
await tab('check');
L = await list();
ok('made wider: the errors are gone', !L.some((x) => x.level === 'error'), JSON.stringify(L.map((x) => `${x.code}:${x.level}`)));

// Quick edits: the result of the earlier value must not land on top of the later one.
await open({ player: 'AMY' });
await setPlayer('新北市週末匹克球代表隊', false);
await setPlayer('AMY', false);
const mid = await status();
ok('right after an edit the status is busy or pending, never a verdict for the old value', ['busy', 'pending'].includes(mid.level) || (mid.level === 'ok' && (await banner()) === null), JSON.stringify(mid));
await settle();
await sleep(1500);
ok('after quick edits the remarks are those of the last value (none)', (await banner()) === null && (await status()).level === 'ok' && (await page.$eval('#param-player', (e) => e.value)) === 'AMY', JSON.stringify(await banner()));
await setPlayer('AMY', false);
await setPlayer('新北市週末匹克球隊');
await sleep(800);
ok('…and the other way round ends on the error', (await banner())?.level === 'error');

// A warning alone does not ask.
await open({ player: 'RIVER RUNNERS' });
{
  const n1 = fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).length;
  await sleep(1100);
  await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click());
  for (let i = 0; i < 80 && fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).length === n1; i++) await sleep(250);
  ok('export with only a warning goes straight through', !(await page.$('.export-confirm')) && fs.readdirSync(dl).filter((x) => x.endsWith('.3mf')).length === n1 + 1);
}

// ---------- batch ----------
const CSV = ['name,player,number,width', 'amy,AMY,88,30', 'river,RIVER RUNNERS,88,30', 'team9,新北市週末匹克球隊,88,30', 'team11,新北市週末匹克球代表隊,88,30'].join('\n');
const stamps = () => new Set(fs.readdirSync(dl).map((x) => `${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`));
const newZip = async (before) => { for (let i = 0; i < 200; i++) { const f = fs.readdirSync(dl).find((x) => x.endsWith('.zip') && !before.has(`${x}@${fs.statSync(path.join(dl, x)).mtimeMs}`)); if (f) { await sleep(500); return f; } await sleep(250); } return null; };
const csvRows = (text) => text.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => { const out = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; });
async function batch(format, includeWarn) {
  await open({ player: 'AMY', width: 44 });
  await page.evaluate(() => [...document.querySelectorAll('.topbar .more-items button')].find((x) => x.innerText.trim() === '批次匯出…').click());
  await page.waitForSelector('.modal textarea');
  await page.$eval('.modal textarea', (e, v) => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, CSV);
  await page.select('.modal select', format);
  if (includeWarn) await page.click('.batch-warn input');
  const before = stamps();
  await page.evaluate(() => { const bs = [...document.querySelectorAll('.modal button:not(.secondary):not(.link)')].filter((x) => !x.disabled); bs[bs.length - 1].click(); });
  const zip = await newZip(before);
  await page.waitForFunction(() => document.querySelectorAll('.batch-results li').length === 4 && !document.querySelector('.batch-progress'), { timeout: 60000 });
  const ui = await page.$$eval('.batch-results li', (ls) => ls.map((l) => `${l.querySelector('strong').innerText}:${l.dataset.status}:${l.dataset.included}`));
  const summary = await page.$eval('.modal .presets-msg.ok', (e) => e.innerText);
  const files = zip ? unzipSync(new Uint8Array(fs.readFileSync(path.join(dl, zip)))) : {};
  // The next run downloads under the same name: move this one aside.
  if (zip) fs.renameSync(path.join(dl, zip), path.join(dl, `${format}-${includeWarn ? 'with-warnings' : 'default'}-${Date.now()}.zip.done`));
  const report = files['batch-report.csv'] ? csvRows(strFromU8(files['batch-report.csv'])) : [];
  return { zip, names: Object.keys(files).sort(), report, ui, summary };
}
for (const format of ['3mf', 'stl']) {
  const r = await batch(format, false);
  ok(`${format}: by default only the clean row is packed`, r.names.join() === `amy.${format},batch-report.csv`, r.names.join());
  ok(`${format}: the dialog shows each row's verdict`, r.ui.join() === 'amy:ok:yes,river:warn:no,team9:error:no,team11:error:no' && r.summary.includes('收錄 1 個檔案') && r.summary.includes('1 列有提醒未收錄') && r.summary.includes('2 列跳過'), `${r.ui.join()} | ${r.summary}`);
  const H = r.report[0] ?? [];
  const col = (name) => H.indexOf(name);
  const rows = r.report.slice(1);
  ok(`${format}: the report keeps every row with its line number, file name, status and whether it was packed`, rows.length === 4 && rows.map((x) => `${x[col('line')]}/${x[col('name')]}/${x[col('status')]}/${x[col('included')]}`).join() === '2/amy/ok/yes,3/river/warn/no,4/team9/error/no,5/team11/error/no', JSON.stringify(rows.map((x) => x.slice(0, 4))));
  ok(`${format}: reasons are written out`, rows[1][col('message')].includes('黏在一起') && rows[2][col('message')].includes('比 25.2 mm 多 1.8 mm') && rows[3][col('message')].includes('多 7.8 mm') && rows[3][col('message')].includes('超出實體'), rows.map((x) => x[col('message')]).join(' | ').slice(0, 300));
  ok(`${format}: the report says which checks were run and which were not`, rows.every((x) => x[col('checks')].includes('文字排版') && x[col('checks')].includes('未做薄壁與懸空分析')));
  ok(`${format}: skipped rows still report their size`, rows.every((x) => /^\d+\.\d+x\d+\.\d+x\d+\.\d+$/.test(x[col('size_mm')])));
}
{
  const r = await batch('3mf', true);
  ok('with 有提醒的列也收錄: the warned row is packed too, the errors still are not', r.names.join() === 'amy.3mf,batch-report.csv,river.3mf' && r.ui.join() === 'amy:ok:yes,river:warn:yes,team9:error:no,team11:error:no', `${r.names.join()} | ${r.ui.join()}`);
  const H = r.report[0], rows = r.report.slice(1);
  ok('…and the report still marks it as a warning', rows[1][H.indexOf('status')] === 'warn' && rows[1][H.indexOf('included')] === 'yes');
}

// Only rows with errors: nothing to pack, but the report can still be downloaded.
{
  await open({ player: 'AMY', width: 44 });
  await page.evaluate(() => [...document.querySelectorAll('.topbar .more-items button')].find((x) => x.innerText.trim() === '批次匯出…').click());
  await page.waitForSelector('.modal textarea');
  await page.$eval('.modal textarea', (e, v) => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, ['name,player,number,width', 'team9,新北市週末匹克球隊,88,30', 'team11,新北市週末匹克球代表隊,88,30'].join('\n'));
  const zips = fs.readdirSync(dl).filter((x) => x.endsWith('.zip')).length;
  await page.evaluate(() => { const bs = [...document.querySelectorAll('.modal button:not(.secondary):not(.link)')].filter((x) => !x.disabled); bs[bs.length - 1].click(); });
  await page.waitForFunction(() => document.querySelectorAll('.batch-results li').length === 2 && !document.querySelector('.batch-progress'), { timeout: 60000 });
  await sleep(500);
  const msg = await page.$eval('.modal [role=alert]', (e) => e.innerText);
  ok('two error rows: no ZIP, the reasons stay on screen, and the message points at the report', fs.readdirSync(dl).filter((x) => x.endsWith('.zip')).length === zips && msg.includes('下載檢查報表') && (await page.$$eval('.batch-results li', (ls) => ls.map((l) => l.dataset.status).join())) === 'error,error', msg);
  await page.click('.batch-report');
  let f = null;
  for (let i = 0; i < 80 && !f; i++) { f = fs.readdirSync(dl).find((x) => x === 'team-jersey-batch-report.csv'); if (!f) await sleep(250); }
  const rows = f ? csvRows(fs.readFileSync(path.join(dl, f), 'utf8')) : [];
  ok('下載檢查報表 gives the CSV with both rows and their reasons', rows.length === 3 && rows[1][rows[0].indexOf('status')] === 'error' && rows[1][rows[0].indexOf('included')] === 'no' && rows[2][rows[0].indexOf('message')].includes('多 7.8 mm'), JSON.stringify(rows.map((r) => r.slice(0, 4))));
}

// ---------- free-form studio: a template used as a body reports the same remarks ----------
{
  const body = (id, name, player, pos = [0, 0, 0]) => ({ id, name, op: 'add', color: '#1f3a2a', hidden: false, pos, rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none', shape: { kind: 'template', templateId: 'team-jersey', values: { player, number: '88', width: 30 } } });
  const load = async (bodies, vars = []) => {
    await page.goto(`${base}/studio`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((p) => localStorage.setItem('p3d:studio', JSON.stringify(p)), { version: 1, bodies, vars });
    await page.goto(`${base}/studio`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.studio-tree li', { timeout: 60000 });
    await settle();
  };
  const sList = () => page.$$eval('.layout-notes li', (ls) => ls.map((l) => ({ level: l.dataset.level, code: l.dataset.code, field: l.dataset.field, owner: l.dataset.owner, text: l.innerText.replace(/\s+/g, ' ').trim() })));
  await load([body('b1', '球衣 long', 'WWWWWWWWWWWWWW')]);
  let st2 = await status();
  ok('studio, fourteen W: not a green tick; the status names the overflow', st2.level === 'warn' && st2.items.includes('文字放不下') && st2.items.includes('多 13.2 mm'), JSON.stringify(st2));
  await tab('check');
  let SL = await sList();
  ok('studio: the check list has the three remarks, on the body and its 名字 field', SL.map((x) => `${x.code}:${x.level}`).join() === 'text.overflow:error,text.merged:warn,layout.margin:warn' && SL.every((x) => x.owner === '球衣 long' && x.field === 'player' && x.text.includes('名字')), JSON.stringify(SL.map((x) => [x.code, x.owner])));
  ok('studio: the timeline flags the step', (await page.$eval('.studio-tree li', (e) => e.dataset.status)) === 'warn');
  // Deselect, then click the remark: the body is selected and its field shown.
  await page.keyboard.press('Escape');
  await sleep(200);
  await tab('check');
  await page.click('.layout-notes li[data-code="text.overflow"] button');
  await sleep(700);
  const went2 = await page.evaluate(() => ({ active: document.querySelector('.studio-tree li.active .tree-name')?.innerText, tab: document.querySelector('[data-pane-tab="props"]').getAttribute('aria-selected'), flash: document.querySelector('.pf.flash')?.dataset.param, field: !!document.querySelector('#param-tpl-player'), view: document.querySelector('.stage canvas').dataset.view }));
  ok('studio: clicking a remark selects the body, shows its field and looks from above', went2.active === '球衣 long' && went2.tab === 'true' && went2.flash === 'player' && went2.field && went2.view === 'top', JSON.stringify(went2));
  // Fix the name through the field: the layout remarks go, the status clears.
  await page.click('#param-tpl-player', { clickCount: 3 });
  await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
  await page.keyboard.type('AMY'); await page.keyboard.press('Enter');
  await settle();
  await tab('check');
  ok('studio: a short name clears the layout remarks and the status', (await sList()).length === 0 && (await status()).level === 'ok', JSON.stringify(await status()));

  await load([body('b1', '球衣 中文', '新北市週末匹克球代表隊')]);
  st2 = await status();
  await tab('check');
  SL = await sList();
  ok('studio, eleven Chinese characters: overflow and outside the solid are listed as errors', SL.some((x) => x.code === 'text.overflow' && x.level === 'error' && x.text.includes('多 7.8 mm')) && SL.some((x) => x.code === 'layout.outside' && x.level === 'error') && st2.level === 'warn' && st2.items.includes('超出實體'), JSON.stringify(SL.map((x) => x.code)));
  // Exporting asks first here too.
  await sleep(1100);
  await page.evaluate(() => [...document.querySelectorAll('.hud-actions button')].find((x) => x.innerText.trim() === '匯出 3MF').click());
  await page.waitForSelector('.export-confirm');
  ok('studio: export with a layout error asks first, naming the body', (await page.$$eval('.export-confirm-reasons li', (ls) => ls.map((l) => l.innerText))).every((r) => r.startsWith('「球衣 中文」：')));
  await page.keyboard.press('Escape');
  await sleep(300);
  ok('studio: Esc goes back without exporting', !(await page.$('.export-confirm')));

  // Two bodies with the same template: remarks stay with the right one; hiding it removes them.
  await load([body('b1', '球衣 A', 'AMY'), body('b2', '球衣 long', 'WWWWWWWWWWWWWW', [0, 60, 0])]);
  await tab('check');
  SL = await sList();
  ok('studio: of two jerseys only the bad one has remarks', SL.length === 3 && SL.every((x) => x.owner === '球衣 long'), JSON.stringify(SL.map((x) => x.owner)));
  await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('p3d:studio')); st.bodies[1].hidden = true; localStorage.setItem('p3d:studio', JSON.stringify(st)); });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.studio-tree li', { timeout: 60000 });
  await settle();
  await tab('check');
  ok('studio: hiding the bad body leaves no remarks behind', (await sList()).length === 0 && (await status()).level === 'ok', JSON.stringify(await status()));

  // Batch: every row carries the bad jersey, so no row may be packed, with or without warnings.
  await load([body('b1', '球衣 中文', '新北市週末匹克球代表隊'), { id: 'c1', name: '方塊', op: 'add', color: '#e67e22', hidden: false, pos: [60, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], pattern: { kind: 'none' }, mirror: 'none', shape: { kind: 'box', w: 10, d: 10, h: 5, r: 0 }, exprs: { 'shape:w': '邊' } }], [{ name: '邊', expr: '10' }]);
  await page.evaluate(() => [...document.querySelectorAll('.studio-top-actions button')].find((x) => x.innerText.trim() === '批次客製…').click());
  await page.waitForSelector('textarea[aria-label="CSV 內容"]');
  await page.$eval('textarea[aria-label="CSV 內容"]', (e, v) => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, ['檔名,邊', 'a,10', 'b,12'].join('\n'));
  await sleep(300);
  await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((x) => x.innerText.trim() === '檢查').click());
  await page.waitForFunction(() => document.querySelectorAll('.batch-results li').length === 2 && !document.querySelector('.batch-progress'), { timeout: 120000 });
  const brows = await page.$$eval('.batch-results li', (ls) => ls.map((l) => ({ cls: l.className, text: l.innerText.replace(/\s+/g, ' ') })));
  ok('studio batch: rows containing the bad jersey are errors with the reason, not ok', brows.every((r) => r.cls.includes('error') && r.text.includes('文字放不下') && r.text.includes('球衣 中文')), JSON.stringify(brows));
  const pack = await page.evaluate(() => { const b = [...document.querySelectorAll('.modal button')].find((x) => x.innerText.trim().startsWith('打包')); return b ? { disabled: b.disabled, text: b.innerText.trim() } : null; });
  ok('studio batch: nothing can be packed', !pack || pack.disabled || /打包 0 /.test(pack.text), JSON.stringify(pack));
}

ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
