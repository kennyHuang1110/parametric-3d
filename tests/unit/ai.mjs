// AI picture page (AI-IMAGE-TO-PRINT-SPEC phase 2): request checks, prices, shapes and prompt templates.
import { checkRequest, cropBox, isCropped, MAX_PROMPT, MAX_REF_BYTES, MODELS, priceOf, RATIOS } from '../../lib/ai/types.ts';
import { buildPrompt, promptOf, PROMPTS } from '../../lib/ai/prompts.ts';
let fails = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${n} ${i}`); if (!c) fails++; };

const good = { model: MODELS[0].id, prompt: ' 海浪 ', ratio: '2:1', size: '1K', consent: 'google' };
const r = checkRequest(good, MODELS);
ok('a complete request passes, its text trimmed', r.ok && r.req.prompt === '海浪' && r.req.image === undefined);
const refused = (o) => { const x = checkRequest({ ...good, ...o }, MODELS); return !x.ok && x.error.length > 3; };
ok('refused: no text, too long, unknown model, shape or size', [{ prompt: '  ' }, { prompt: 5 }, { prompt: 'x'.repeat(MAX_PROMPT + 1) }, { model: 'other' }, { ratio: '16:9' }, { size: '4K' }, { size: undefined }, { size: 'toString' }].every(refused));
ok('refused: not an object', [null, 'x', 3, undefined].every((x) => !checkRequest(x, MODELS).ok));
ok('refused: a size the model does not make', refused({ model: 'gemini-3.1-flash-lite-image', size: '2K' }));
ok('nothing is sent without agreement to that company', [{ consent: false }, { consent: undefined }, { consent: true }, { consent: null }, { consent: 'openai' }, { model: 'gpt-image-2.6-flare' }].every(refused) && checkRequest({ ...good, model: 'gpt-image-2.6-flare', consent: 'openai' }, MODELS).ok);
ok('a picture needs its own agreement', refused({ image: 'AAAA' }) && refused({ image: 'AAAA', consentImage: true }) && refused({ image: 'AAAA', consentImage: 'openai' }) && checkRequest({ ...good, image: 'AAAA', consentImage: 'google' }, MODELS).ok);
ok('refused: a picture given as an address, a data URL, empty, or too large', ['https://example.com/a.png', 'data:image/png;base64,AAAA', '', 7, 'A'.repeat(Math.ceil(MAX_REF_BYTES / 3) * 4 + 4)].every((image) => refused({ image, consentImage: 'google' })));

ok('every model has a price for 1K', MODELS.every((m) => priceOf(MODELS, m.id, '1K') > 0) && priceOf(MODELS, 'other', '1K') === null);
const google = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '1:8', '8:1', '1:4', '4:1'];
ok('only shapes Google draws are asked for', RATIOS.every((x) => google.includes(x.ask)));
ok('the five shapes of the spec', RATIOS.map((x) => x.id).join() === '1:1,2:1,1:2,4:3,3:4');
ok('OpenAI is asked for the real shape in sizes it takes, so nothing is cut', RATIOS.every((x) => { const [w, h] = x.px.split('x').map(Number); return w % 16 === 0 && h % 16 === 0 && w * h >= 655360 && w * h <= 8294400 && Math.abs(w / h - x.value) < 1e-9 && !isCropped('openai', x.id); }) && isCropped('google', '2:1') && !isCropped('google', '1:1'));
const wide = cropBox(1376, 768, 2), tall = cropBox(768, 1376, 0.5);
ok('16:9 is cut to 2:1 from the middle, full width kept', wide.w === 1376 && wide.h === 688 && wide.x === 0 && wide.y === 40, JSON.stringify(wide));
ok('9:16 is cut to 1:2 the same way', tall.h === 1376 && tall.w === 688 && tall.x === 40);

ok('the six templates of the spec', PROMPTS.map((p) => p.label).join() === '藝術浮雕,灰階高度圖,多色藝術畫,剪影線稿,客製吊牌,浮雕燈片');
ok('no subject, no text to send', buildPrompt({ template: 'relief', subject: ' \n ', ratio: '1:1', edit: false, cropped: true }) === '');
const all = PROMPTS.map((p) => buildPrompt({ template: p.id, subject: p.example, ratio: '2:1', edit: false, cropped: true }));
ok('the text carries the subject and the template, differs per template, and fits', all.every((t, i) => t.includes(PROMPTS[i].example) && t.includes(PROMPTS[i].style) && t.length < MAX_PROMPT) && new Set(all).size === 6);
ok('only the cut shapes ask for room at the edges', buildPrompt({ template: 'relief', subject: 'a', ratio: '2:1', edit: false, cropped: true }).includes('上下邊緣') && buildPrompt({ template: 'relief', subject: 'a', ratio: '1:2', edit: false, cropped: true }).includes('左右邊緣') && !buildPrompt({ template: 'relief', subject: 'a', ratio: '1:1', edit: false, cropped: true }).includes('邊緣。'));
ok('a picture that is not cut needs no room', !buildPrompt({ template: 'relief', subject: 'a', ratio: '2:1', edit: false, cropped: false }).includes('上下邊緣'));
ok('with a reference the text asks for a change', buildPrompt({ template: 'tag', subject: '加粗', ratio: '1:1', edit: true, cropped: true }).startsWith('修改附上的圖片：加粗'));
ok('an unknown template falls back to the first', promptOf('nope') === PROMPTS[0]);
console.log(fails ? `${fails} failing` : 'all ok');
process.exitCode = fails ? 1 : 0;
