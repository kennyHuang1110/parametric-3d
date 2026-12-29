// AI picture page (AI-IMAGE-TO-PRINT-SPEC phase 2). Never talks to Google or OpenAI and never uses the machine's real keys:
// it starts its own server on :3124 with dummy keys, a stand-in for both companies on this computer, and its own usage file.
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { PNG } from 'pngjs';
const root = path.resolve('..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p3d-ai-'));
const usageFile = path.join(tmp, 'usage.json');
const KEY = 'AQ.TEST_not-a-real-key_' + Date.now().toString(36);
const OKEY = 'sk-proj-TEST_not-a-real-key_' + Date.now().toString(36);
const base = 'http://localhost:3124';
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* A stand-in for Google: the words in the text pick the answer. */
const picture = (w, h, tint) => { const p = new PNG({ width: w, height: h }); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = Math.round(40 + 200 * Math.max(0, 1 - Math.hypot((x - w / 2) / (w / 2), (y - h / 2) / (h / 2)))); p.data.set([v, v, Math.min(255, v + tint), 255], (y * w + x) * 4); } return PNG.sync.write(p).toString('base64'); };
const asked = [];
let made = 0;
const mock = http.createServer((req, res) => {
  let t = '';
  req.on('data', (d) => (t += d));
  req.on('end', async () => {
    const b = JSON.parse(t);
    asked.push({ url: req.url, key: req.headers['x-goog-api-key'], body: b });
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.url.startsWith('/v1/images/')) {
      asked.at(-1).auth = req.headers.authorization;
      const no = (status, code, message, type = 'invalid_request_error') => send(status, { error: { message, type, code, param: null } });
      if (b.prompt.includes('BADKEY')) return no(401, 'invalid_api_key', `Incorrect API key provided: ${OKEY}`);
      if (b.prompt.includes('BLOCKED')) return no(400, 'moderation_blocked', 'Your request was rejected by the safety system.');
      if (b.prompt.includes('UNPAID')) return no(429, 'credit_balance_exhausted', 'You exceeded your current quota', 'insufficient_quota');
      if (b.prompt.includes('VERIFY')) return no(403, null, 'Your organization must be verified to use this model.');
      if (b.prompt.includes('BUSY')) return no(429, 'rate_limit_exceeded', 'Rate limit reached');
      if (b.prompt.includes('NOMODEL')) return no(404, 'model_not_found', 'The model does not exist');
      const [w, h] = b.size.split('x').map((n) => Number(n) / 4);
      return send(200, { created: 1, data: [{ b64_json: picture(w, h, ++made * 5) }], usage: { input_tokens: 1100, input_tokens_details: { text_tokens: 100, image_tokens: 1000 }, output_tokens: 2000, total_tokens: 3100 } });
    }
    const text = b.input[0].text;
    if (text.includes('BADKEY')) return send(401, [{ error: { code: 401, message: `API key not valid. ${KEY}`, status: 'UNAUTHENTICATED' } }]);
    if (text.includes('BLOCKED')) return send(400, { error: { code: 'safety', message: 'Request blocked due to safety violations.' } });
    if (text.includes('FREETIER')) return send(429, { error: { code: 'too_many_requests', message: 'Rate limit exceeded for model x (limit: 0 input tokens per minute on Free Tier).' } });
    if (text.includes('BUSY')) return send(429, { error: { code: 'too_many_requests', message: 'Rate limit exceeded (limit: 10 requests per minute).' } });
    if (text.includes('BROKEN')) return send(500, 'oops');
    if (text.includes('WORDS')) return send(200, { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'no picture' }] }] });
    if (text.includes('NOTPIC')) return send(200, { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: Buffer.from('<svg onload=alert(1)>').toString('base64') }] }] });
    if (text.includes('SLOW')) await sleep(30_000);
    const [w, h] = { '16:9': [640, 360], '9:16': [360, 640], '1:1': [400, 400], '4:3': [480, 360], '3:4': [360, 480] }[b.response_format.aspect_ratio];
    send(200, { status: 'completed', steps: [{ type: 'thought', summary: [{ type: 'image', data: 'AAAA' }] }, { type: 'model_output', content: [{ type: 'text', text: 'here' }, { type: 'image', mime_type: 'image/png', data: picture(w, h, ++made * 5) }] }] });
  });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));

const env = { ...process.env, GEMINI_API_KEY: KEY, OPENAI_API_KEY: OKEY, P3D_AI_KEY_FILE: path.join(tmp, 'keys'), P3D_GEMINI_TEST_ORIGIN: `http://127.0.0.1:${mock.address().port}`, P3D_OPENAI_TEST_ORIGIN: `http://127.0.0.1:${mock.address().port}`, P3D_AI_USAGE_FILE: usageFile, P3D_AI_DAILY_USD: '1', P3D_AI_PER_MINUTE: '100', P3D_AI_TIMEOUT_MS: '4000' };
let log = '';
const start = async (extra = {}) => {
  const s = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', '3124'], { cwd: root, env: { ...env, ...extra } });
  s.stdout.on('data', (d) => (log += d));
  s.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 60; i++) { if (s.exitCode !== null) throw new Error('server did not start: ' + log.slice(-300)); if (log.includes('Ready')) break; await sleep(250); }
  return s;
};
const stop = async (s) => { const gone = new Promise((r) => s.once('exit', r)); s.kill(); await gone; log = ''; };
const raw = (method, headers, body) => new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port: 3124, path: '/api/ai/image', agent: false, method, headers: { Host: 'localhost:3124', 'Content-Type': 'application/json', ...headers } }, (res) => { let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => { let json = null; try { json = JSON.parse(t); } catch { /* not JSON */ } resolve({ status: res.statusCode, text: t, json }); }); });
  req.on('error', () => resolve({ status: 0, text: '' }));
  if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
  req.end();
});
const req = (o = {}) => ({ model: 'gemini-nano-banana-3', prompt: 'wave', ratio: '1:1', size: '1K', consent: 'google', ...o });
const oreq = (o = {}) => req({ model: 'gpt-image-2.6-flare', consent: 'openai', ...o });

let server = await start();
let browser;
try {
  /* ---------- the route ---------- */
  const st = await raw('GET');
  ok('status: configured, models, today\'s use; never the key', st.status === 200 && st.json.configured.google && st.json.configured.openai && st.json.allowed && st.json.models.length >= 4 && st.json.usage.count === 0 && !st.text.includes(KEY));
  const good = await raw('POST', {}, req());
  ok('a request returns a picture and counts its cost', good.status === 200 && good.json.mime === 'image/png' && good.json.usage.count === 1 && Math.abs(good.json.usage.usd - 0.0336) < 1e-9);
  const sent = asked.at(-1);
  ok('Google gets the key in a header, the text, the shape, and is asked not to store it', sent.url === '/v1beta/interactions' && sent.key === KEY && sent.body.store === false && sent.body.input.length === 1 && sent.body.response_format.aspect_ratio === '1:1' && !JSON.stringify(sent.body).includes(KEY));
  const a = await raw('POST', {}, oreq({ ratio: '2:1' }));
  const os1 = asked.at(-1);
  ok('OpenAI gets its own key, the text and the real 2:1 size', a.status === 200 && os1.url === '/v1/images/generations' && os1.auth === `Bearer ${OKEY}` && !os1.key && os1.body.size === '1536x768' && os1.body.quality === 'medium' && os1.body.n === 1);
  ok('the cost is corrected from the token counts it returns', Math.abs(a.json.usd - (100 * 5e-6 + 1000 * 8e-6 + 2000 * 30e-6)) < 1e-9 && Math.abs(a.json.usage.usd - 0.0336 - a.json.usd) < 1e-9, String(a.json.usd));
  const e1 = await raw('POST', {}, oreq({ image: picture(64, 64, 0), consentImage: 'openai' }));
  ok('a change goes to the edits address with the picture inside, not kept there', e1.status === 200 && asked.at(-1).url === '/v1/images/edits' && asked.at(-1).body.images[0].image_url.startsWith('data:image/png;base64,') && asked.at(-1).body.store === false);
  const oe = {};
  for (const w of ['BADKEY', 'BLOCKED', 'UNPAID', 'VERIFY', 'BUSY', 'NOMODEL']) oe[w] = await raw('POST', {}, oreq({ prompt: w }));
  ok('OpenAI\'s refusals are told apart, cost nothing and repeat nothing', Object.values(oe).map((e) => e.json.code).join() === 'key,blocked,billing,verify,quota,model' && oe.NOMODEL.json.usage.count === 3 && Object.values(oe).every((e) => !e.text.includes(OKEY) && !/quota|safety system|must be/.test(e.json.error)), Object.values(oe).map((e) => e.json.code).join());
  const keysSent = asked.every((x) => (x.url.startsWith('/v1/images/') ? !x.key && !JSON.stringify(x).includes(KEY) : x.key === KEY && !JSON.stringify(x).includes(OKEY)));
  ok('neither company is ever sent the other one\'s key', keysSent);
  const n0 = asked.length;
  const refusals = await Promise.all([
    raw('POST', { Origin: 'http://evil.example' }, req()), raw('POST', { Host: 'tool.example.com' }, req()), raw('POST', { 'Content-Type': 'text/plain' }, req()),
    raw('POST', {}, oreq({ consent: 'google' })), raw('POST', {}, req({ image: Buffer.from('<svg xmlns="x">').toString('base64'), consentImage: 'google' })), raw('POST', {}, req({ image: 'http://169.254.169.254/', consentImage: 'google' })),
    raw('POST', {}, req({ model: '../x' })), raw('POST', {}, '{nope'), raw('POST', {}, 'x'.repeat(12 * 1024 * 1024)),
  ]);
  ok('refused before Google is asked: other site, other computer, not JSON, no consent, not a picture, an address, unknown model, broken, too large', refusals.map((r) => r.status).join() === '403,403,415,400,415,400,400,400,413' && asked.length === n0, refusals.map((r) => r.status).join());
  const errs = {};
  for (const w of ['BADKEY', 'BLOCKED', 'FREETIER', 'BUSY', 'BROKEN', 'WORDS', 'NOTPIC']) errs[w] = await raw('POST', {}, req({ prompt: w }));
  ok('Google\'s refusals are told apart', Object.values(errs).map((e) => e.json.code).join() === 'key,blocked,billing,quota,upstream,empty,empty', Object.values(errs).map((e) => e.json.code).join());
  ok('no error repeats the key or Google\'s own text', Object.values(errs).every((e) => !e.text.includes(KEY) && !/Rate limit|not valid|safety viol|svg/.test(e.text)));
  ok('refusals cost nothing; an answer that may have been billed stays counted', errs.BUSY.json.usage.count === 3 && errs.NOTPIC.json.usage.count === 6, `${errs.BUSY.json.usage.count},${errs.NOTPIC.json.usage.count}`);
  const slow = await raw('POST', {}, req({ prompt: 'SLOW' }));
  ok('a request that takes too long is given up, and counted', slow.status === 504 && slow.json.code === 'timeout' && slow.json.usage.count === 7);
  ok('the key and the text are not in the server log or the usage file', !log.includes(KEY) && !log.includes(OKEY) && !log.includes('SLOW') && !fs.readFileSync(usageFile, 'utf8').match(/AQ\.|SLOW|wave/));

  /* ---------- the page ---------- */
  browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.setViewport({ width: 1366, height: 768 });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: tmp, browserContextId: ctx.id });
  const press = (sel, text) => page.evaluate((s, t) => { const b = [...document.querySelectorAll(s)].find((x) => x.innerText.trim().startsWith(t)); if (!b || b.disabled) return false; b.click(); return true; }, sel, text);
  const info = () => page.$eval('.ai-info', (e) => ({ no: Number(e.dataset.version), w: Number(e.dataset.width), h: Number(e.dataset.height), text: e.innerText }));
  const version = (n) => page.waitForSelector(`.ai-info[data-version="${n}"]`, { timeout: 15000 });
  const canGo = () => page.$eval('.ai-go button[type=submit]', (b) => !b.disabled);
  const tick = (i) => page.evaluate((k) => document.querySelectorAll('.ai-consent input')[k].click(), i);

  await page.goto(base + '/', { waitUntil: 'networkidle0' });
  await page.click('.ai-link');
  await page.waitForSelector('.ai-usage');
  ok('the library links to the AI page, which opens empty', page.url().endsWith('/ai') && !!(await page.$('.ai-empty')) && !(await canGo()));
  await page.type('#ai-subject', 'ocean wave');
  ok('text alone is not enough: agreement comes first', !(await canGo()) && (await page.$eval('.ai-missing', (e) => e.innerText)).includes('同意'));
  await tick(0);
  ok('the text that will be sent can be read, and the price is on the button', (await page.$eval('.ai-prompt p', (e) => e.textContent)).includes('ocean wave') && (await page.$eval('.ai-go button', (e) => e.innerText)).includes('US$0.034') && (await canGo()));
  await page.screenshot({ path: 'shots/ai-form.png' });
  const shownPrompt = await page.$eval('.ai-prompt p', (e) => e.textContent);
  await page.click('.ai-go button');
  await version(1);
  const one = await info();
  ok('2:1 is asked for as 16:9 and cut to 2:1', asked.at(-1).body.response_format.aspect_ratio === '16:9' && one.w === 640 && one.h === 320, `${one.w}x${one.h}`);
  ok('what was sent is what was shown', asked.at(-1).body.input[0].text === shownPrompt);
  await press('.ai-actions button', '重新生成');
  await version(2);
  ok('重新生成 makes a second version; the first is kept', (await page.$$('.ai-history li')).length === 2 && asked.at(-1).body.input[0].text === shownPrompt);
  await press('.ai-actions button', '以這張修改');
  await page.type('#ai-subject', 'thicker lines');
  ok('changing a picture asks for agreement again, for the picture', !(await canGo()) && (await page.$$('.ai-consent input')).length === 2);
  await tick(1);
  await page.click('.ai-go button');
  await version(3);
  const edit = asked.at(-1).body.input;
  ok('the change is sent with the picture, as JPEG', edit.length === 2 && edit[1].mime_type === 'image/jpeg' && Buffer.from(edit[1].data, 'base64').subarray(0, 2).toString('hex') === 'ffd8' && edit[0].text.includes('thicker lines'));
  ok('the version says what it came from', (await info()).text.includes('改自第 2 版'));

  // A reference from a file: a text file is refused, a photo's hidden details do not leave.
  await press('.ai-ref button', '不用參考圖片');
  const fake = path.join(tmp, 'fake.png');
  fs.writeFileSync(fake, 'hello');
  await (await page.$('.ai-ref input[type=file]')).uploadFile(fake);
  await page.waitForSelector('.ai-go .error-text');
  ok('a file that is not a picture is refused', (await page.$eval('.ai-go .error-text', (e) => e.innerText)).includes('不是可讀的圖片'));
  const plain = Buffer.from(picture(300, 200, 0), 'base64');
  const { crc32 } = await import('node:zlib');
  const note = Buffer.from('tEXtComment\0SECRET-PLACE', 'latin1'), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(note.length - 4);
  crc.writeUInt32BE(crc32(note));
  const tagged = path.join(tmp, 'tagged.png');
  fs.writeFileSync(tagged, Buffer.concat([plain.subarray(0, 33), len, note, crc, plain.subarray(33)]));
  await (await page.$('.ai-ref input[type=file]')).uploadFile(tagged);
  await page.waitForSelector('.ai-ref img');
  ok('a new picture needs a new agreement', !(await page.evaluate(() => document.querySelectorAll('.ai-consent input')[1].checked)));
  await tick(1);
  await page.click('.ai-go button');
  await version(4);
  ok('notes hidden in the file are not sent', !Buffer.from(asked.at(-1).body.input[1].data, 'base64').includes('SECRET'));
  ok('a version changed from a file cannot be regenerated from text alone', await page.evaluate(() => [...document.querySelectorAll('.ai-actions button')].find((b) => b.innerText === '重新生成').disabled));
  await press('.ai-ref button', '不用參考圖片');

  // Failures leave the pictures alone.
  const subject = async (t) => { await page.click('#ai-subject', { clickCount: 3 }); await page.keyboard.type(t); };
  await subject('FREETIER');
  await page.click('.ai-go button');
  await page.waitForSelector('.error-text[data-code="billing"]');
  ok('no free allowance: says so and links to the plan page', (await page.$eval('.ai-go a', (a) => a.href)).startsWith('https://aistudio.google.com/') && (await page.$$('.ai-history li')).length === 4);
  await subject('SLOW');
  await page.click('.ai-go button');
  await sleep(500);
  await press('.ai-go button', '取消');
  await page.waitForSelector('.error-text[data-code="cancelled"]');
  ok('取消 stops waiting and keeps the versions', (await canGo()) && (await info()).no === 4);

  await press('.ai-actions button', '下載 PNG');
  let file = null;
  for (let i = 0; i < 40 && !file; i++) { file = fs.readdirSync(tmp).find((f) => f === 'ai-004.png'); await sleep(150); }
  ok('下載 PNG saves a real PNG', !!file && PNG.sync.read(fs.readFileSync(path.join(tmp, file))).width > 0);

  // The other company, from the same page.
  await page.select('#ai-model', 'gpt-image-2.6-flare');
  await subject('gpt mountain');
  ok('agreeing to Google does not agree to OpenAI', !(await canGo()) && (await page.$eval('.ai-consent', (e) => e.innerText)).includes('OpenAI'));
  ok('no cutting is announced where none happens', !(await page.$eval('.ai-form', (e) => e.innerText)).includes('Google 沒有 2:1'));
  await tick(0);
  await page.click('.ai-go button');
  await version(5);
  const five = await info();
  ok('the OpenAI picture arrives as a version of its own, uncut at 2:1', asked.at(-1).url === '/v1/images/generations' && five.w === 384 && five.h === 192 && five.text.includes('GPT Image'), `${five.w}x${five.h}`);
  await page.screenshot({ path: 'shots/ai-openai.png' });
  await page.click('.ai-history [aria-label="刪除第 5 版"]');
  await version(4);

  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.ai-info');
  ok('the history is there after a reload', (await page.$$('.ai-history li')).length === 4 && (await info()).no === 4);
  await page.click('.ai-history [aria-label="刪除第 4 版"]');
  await version(3);
  ok('a version can be removed; the others stay', (await page.$$('.ai-history li')).length === 3);
  const stored = await page.evaluate((ks) => ks.some((k) => JSON.stringify({ ...localStorage }).includes(k) || document.documentElement.outerHTML.includes(k)), [KEY, OKEY]);
  ok('the key is nowhere in the page or localStorage', !stored);
  await page.screenshot({ path: 'shots/ai-history.png' });
  await page.setViewport({ width: 390, height: 844 });
  await sleep(300);
  ok('a phone-width page does not scroll sideways', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: 'shots/ai-phone.png' });
  await page.setViewport({ width: 1366, height: 768 });

  /* ---------- into a model ---------- */
  await page.click('.ai-thumb');
  await page.click('.ai-actions [data-target="art-relief"]');
  await page.waitForSelector('.handed', { timeout: 20000 });
  const image = () => page.evaluate(() => JSON.parse(localStorage.getItem('p3d:values:art-relief') ?? '{}').image ?? '');
  await page.waitForFunction(() => ['ok', 'warn', 'blocked'].includes(document.querySelector('.print-status')?.dataset.level), { timeout: 60000 });
  await sleep(500);
  const box = await page.evaluate(() => document.querySelector('.hud-stats').innerText.match(/尺寸\s*([\d.]+) × ([\d.]+)/).slice(1, 3).map(Number));
  ok('藝術浮雕 opens with the picture, built at its 2:1 shape', page.url().endsWith('/t/art-relief') && (await image()).startsWith('data:image/png') && Math.abs(box[0] / box[1] - 2) < 0.03, box.join(' × '));
  await page.screenshot({ path: 'shots/ai-relief.png' });
  await press('.handed button', '不用這張圖片');
  await sleep(500);
  ok('the picture can be put back to what it was', (await image()) === '' && !(await page.$('.handed')));
  await page.reload({ waitUntil: 'networkidle0' });
  ok('it is brought in once, not again on reload', !(await page.$('.handed')));
  // Straight into a use: the picture and the use's outline together, and both can be taken back.
  const sizeBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('p3d:values:art-relief')).width);
  await page.goto(base + '/ai', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.ai-actions [data-use="keyring"]');
  await page.click('.ai-actions [data-use="keyring"]');
  await page.waitForSelector('.handed', { timeout: 20000 });
  await sleep(800);
  const kv = await page.evaluate(() => JSON.parse(localStorage.getItem('p3d:values:art-relief')));
  ok('浮雕做成 鑰匙圈: the picture arrives with the key ring outline', (await page.$eval('.handed', (e) => e.innerText)).includes('鑰匙圈') && kv.width === 45 && kv.ring === 'tab' && kv.image.startsWith('data:image/png'));
  await press('.handed button', '不用這張圖片');
  await sleep(500);
  const back = await page.evaluate(() => JSON.parse(localStorage.getItem('p3d:values:art-relief')));
  ok('…and taking it back restores the size too', back.width === sizeBefore && back.ring === 'none' && back.image === '');
  // The two refusals the browser itself reports as failed loads were asked for above.
  const real = logs.filter((l) => !/Failed to load resource.*(402|499|504)/.test(l));
  ok('no console errors', real.length === 0, real.slice(0, 3).join(' | '));

  /* ---------- limits, and no key ---------- */
  await stop(server);
  server = await start({ P3D_AI_DAILY_USD: (JSON.parse(fs.readFileSync(usageFile, 'utf8')).usd + 0.05).toFixed(4) });
  const over = [];
  for (let i = 0; i < 3; i++) over.push(await raw('POST', {}, req()));
  const spent = (await raw('GET')).json.usage;
  ok('the day\'s cap holds across a restart', over.map((r) => r.status).join() === '200,429,429' && over.at(-1).text.includes('費用上限') && spent.usd <= spent.limitUsd, `${spent.count} / ${spent.usd.toFixed(3)}`);
  await stop(server);
  fs.writeFileSync(usageFile, '{broken');
  server = await start({ P3D_AI_PER_MINUTE: '2' });
  const n1 = asked.length;
  ok('a damaged usage record stops pictures instead of lifting the cap', (await raw('POST', {}, req())).status === 500 && asked.length === n1);
  fs.writeFileSync(usageFile, JSON.stringify({ date: '2020-01-01', count: 9, usd: 9 }));
  const burst = await Promise.all([1, 2, 3, 4].map(() => raw('POST', {}, req())));
  ok('a new day starts from zero; the per-minute limit holds for requests at once', burst.filter((r) => r.status === 200).length <= 2 && burst.filter((r) => r.status === 429).length >= 2, burst.map((r) => r.status).join());
} finally {
  await browser?.close();
  if (server.exitCode === null) await stop(server);
  mock.close();
  mock.closeAllConnections();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
