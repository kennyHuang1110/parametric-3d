// AI settings: the API keys are typed into a dialog, kept by the server only, and never come back to the browser.
// Runs its own server on :3125 with a key file of its own, so the machine's real keys are never read or changed.
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
const base = 'http://localhost:3125';
const root = path.resolve('..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p3d-key-'));
const file = path.join(tmp, 'keys');
const env = { ...process.env, P3D_AI_KEY_FILE: file };
delete env.GEMINI_API_KEY;
delete env.OPENAI_API_KEY;
let out = '';
const server = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', '3125'], { cwd: root, env });
server.stdout.on('data', (d) => (out += d));
server.stderr.on('data', (d) => (out += d));
process.on('exit', () => server.kill());
for (let i = 0; i < 80 && !out.includes('Ready'); i++) { if (server.exitCode !== null) throw new Error('server did not start: ' + out.slice(-300)); await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sent = [], received = [];
page.on('request', (r) => { if (r.url().includes('/api/ai/key')) sent.push({ method: r.method(), body: r.postData() ?? '' }); });
page.on('response', async (r) => { if (r.url().includes('/api/ai/key')) received.push(await r.text().catch(() => '')); });
await page.setViewport({ width: 1366, height: 768 });
/** A request with any headers at all (a browser would not let a page set Host or Origin). */
const raw = (method, headers, body, query = '') => new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port: 3125, path: '/api/ai/key' + query, agent: false, method, headers }, (res) => { let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => resolve({ status: res.statusCode, text: t })); });
  req.on('error', () => resolve({ status: 0, text: '' }));
  if (body) req.write(body);
  req.end();
});
const status = async () => JSON.parse((await raw('GET', { Host: 'localhost:3125' })).text);
// Not a real key: the right shape only.
const dummy = 'AQ.TEST' + 'x'.repeat(8) + '_not-a-real-key_' + Date.now().toString(36);

const first = await status();
ok('status says whether a key is set and from where, and nothing else', typeof first.configured === 'boolean' && Object.keys(first).sort().join() === 'configured,editable,source', JSON.stringify(first));
await page.goto(base + '/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.library-head .ai-settings');
await page.click('.library-head .ai-settings');
await page.waitForSelector('.ai-key-google .ai-key-status[data-configured]:not([data-configured=""])');
ok('the dialog opens from the library with an empty password field', (await page.$eval('#ai-key-title', (e) => e.innerText)) === 'AI 設定' && (first.source === 'env' || ((await page.$eval('#ai-key-input', (e) => e.type)) === 'password' && (await page.$eval('#ai-key-input', (e) => e.value)) === '' && (await page.$eval('#ai-key-input', (e) => e.autocomplete)) === 'off')));

{
  ok('no key yet: the dialog says the rest of the tool works without one', (await page.$eval('.ai-key-google .ai-key-status', (e) => e.innerText)).includes('還沒有設定') && !fs.existsSync(file));
  await page.type('#ai-key-input', 'too short');
  await page.keyboard.press('Enter');
  await sleep(400);
  ok('a string that cannot be a key is refused in the dialog, nothing is sent', (await page.$eval('.ai-key .error-text', (e) => e.innerText)).includes('太短') && sent.filter((s) => s.method === 'PUT').length === 0);
  ok('the refusal is shown in the error colour, not as grey help text', await page.evaluate(() => getComputedStyle(document.querySelector('.ai-key .error-text')).color !== getComputedStyle(document.querySelector('.ai-key .help:not(.error-text)')).color));
  await page.click('#ai-key-input', { clickCount: 3 });
  await page.keyboard.type(dummy);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ai-key-google .ai-key-status[data-source="file"]', { timeout: 10000 });
  ok('saved: the dialog says it is set, the field is emptied', (await page.$eval('.ai-key-google .ai-key-status', (e) => e.innerText)).includes('已設定') && (await page.$eval('#ai-key-input', (e) => e.value)) === '' && (await page.$eval('.ai-key-done', (e) => e.innerText)) === '已儲存');
  ok('the key went to the server once, and no answer carries it back', sent.filter((s) => s.body.includes(dummy)).length === 1 && received.length >= 2 && received.every((t) => !t.includes(dummy)), `${received.length} responses`);
  const kept = await page.evaluate((k) => ({ html: document.documentElement.outerHTML.includes(k), local: Object.keys(localStorage).some((x) => (localStorage.getItem(x) ?? '').includes(k)), session: Object.keys(sessionStorage).some((x) => (sessionStorage.getItem(x) ?? '').includes(k)), cookie: document.cookie.includes(k) }), dummy);
  ok('nothing in the page, localStorage, sessionStorage or cookies holds it', !kept.html && !kept.local && !kept.session && !kept.cookie, JSON.stringify(kept));
  ok('it is in the server-side file; the real one is ignored by Git', fs.readFileSync(file, 'utf8').includes(`GEMINI_API_KEY=${dummy}`) && execFileSync('git', ['check-ignore', '.env.ai.local'], { cwd: root, encoding: 'utf8' }).trim() === '.env.ai.local');
  // Reopen: still set, still not shown.
  await page.reload({ waitUntil: 'networkidle0' });
  await page.click('.library-head .ai-settings');
  await page.waitForSelector('.ai-key-google .ai-key-status[data-source="file"]');
  ok('after a reload it is still set and the field is still empty', (await page.$eval('#ai-key-input', (e) => e.value)) === '' && !(await page.content()).includes(dummy));

  // The other company's key: its own field, its own line, and neither disturbs the other.
  const second = 'sk-proj-TEST_not-a-real-key_' + 'z'.repeat(130);
  await page.waitForSelector('#ai-key-input-openai');
  await page.type('#ai-key-input-openai', dummy);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ai-key-openai .error-text');
  ok('a Gemini key typed into the OpenAI field is refused and not sent', (await page.$eval('.ai-key-openai .error-text', (e) => e.innerText)).includes('Gemini') && !fs.readFileSync(file, 'utf8').includes('OPENAI'));
  await page.click('#ai-key-input-openai', { clickCount: 3 });
  await page.keyboard.type(second);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ai-key-openai .ai-key-status[data-source="file"]', { timeout: 10000 });
  ok('both keys are kept side by side', fs.readFileSync(file, 'utf8').includes(`GEMINI_API_KEY=${dummy}`) && fs.readFileSync(file, 'utf8').includes(`OPENAI_API_KEY=${second}`) && received.every((t) => !t.includes(second)));
  await page.screenshot({ path: 'shots/ai-keys.png' });
  await page.evaluate(() => [...document.querySelectorAll('.ai-key-openai button')].find((b) => b.innerText.includes('移除 Key')).click());
  await page.waitForSelector('.ai-key-openai .ai-key-status[data-configured="false"]', { timeout: 10000 });
  ok('removing one leaves the other', fs.readFileSync(file, 'utf8').includes(dummy) && !fs.readFileSync(file, 'utf8').includes('OPENAI'));
  ok('an unknown company is refused', (await raw('GET', { Host: 'localhost:3125' }, undefined, '?provider=other')).status === 400);

  // Requests a page on another site, or another computer, could make.
  const body = JSON.stringify({ key: 'OTHER' + 'y'.repeat(30) });
  const cross = await raw('PUT', { Host: 'localhost:3125', Origin: 'http://evil.example', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, body);
  const form = await raw('PUT', { Host: 'localhost:3125', 'Content-Type': 'text/plain', 'Content-Length': Buffer.byteLength(body) }, body);
  const remote = await raw('PUT', { Host: 'tool.example.com', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, body);
  const remoteDel = await raw('DELETE', { Host: 'tool.example.com' });
  ok('refused: another site\'s request, a non-JSON body, and a request not made to localhost (set or remove)', cross.status === 403 && form.status === 415 && remote.status === 403 && remoteDel.status === 403 && fs.readFileSync(file, 'utf8').includes(dummy), [cross.status, form.status, remote.status, remoteDel.status].join());
  ok('a refusal does not echo the key either', ![cross, form, remote].some((r) => r.text.includes('OTHER')));
  const bad = await raw('PUT', { Host: 'localhost:3125', 'Content-Type': 'application/json', 'Content-Length': 12 }, '{"key":"no"}');
  ok('the server checks the shape too', bad.status === 400 && fs.readFileSync(file, 'utf8').includes(dummy));

  await page.evaluate(() => [...document.querySelectorAll('.ai-key button')].find((b) => b.innerText.includes('移除 Key')).click());
  await page.waitForSelector('.ai-key-google .ai-key-status[data-configured="false"]', { timeout: 10000 });
  ok('移除 Key: the file is gone and the status is back to not set', !fs.existsSync(file) && (await status()).configured === false);
}
await page.keyboard.press('Escape');
await sleep(200);
ok('Esc closes the dialog', !(await page.$('.ai-key')));
ok('no console errors', logs.length === 0, logs.slice(0, 3).join(' | '));
await browser.close();
await new Promise((r) => { server.once('exit', r); server.kill(); });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
