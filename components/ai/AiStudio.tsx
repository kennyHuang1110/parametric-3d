'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AiKeyDialog from '@/components/AiKeyDialog';
import TopBar from '@/components/TopBar';
import { listVersions, removeVersion, saveVersion, type Version } from '@/lib/ai/history';
import { buildPrompt, promptOf, PROMPTS } from '@/lib/ai/prompts';
import { cropBox, isCropped, MAX_PROMPT, PRICE_DATE, priceOf, PROVIDERS, RATIOS, REF_SIDE, type AiStatus, type ImageAnswer, type ImageRequest, type ProviderId, type RatioId, type SizeId } from '@/lib/ai/types';
import { giveImage } from '@/lib/image-handoff';
import { USES } from '@/lib/relief/uses';
import { checkImageFile, HEAD_BYTES, pixelProblem } from '@/lib/image-guard';
import { imageFileToValue } from '@/lib/image-load';
import { useUiPref } from '@/lib/ui-prefs';

const TARGETS = [
  { id: 'art-relief', label: '藝術浮雕', side: 800 },
  { id: 'image-outline', label: '圖片輪廓擠出', side: 600 },
  { id: 'lithophane', label: '浮雕燈片', side: 600 },
] as const;

interface Reference {
  blob: Blob;
  name: string;
  /** The version it came from, when it is not a file. */
  parent?: number;
}

async function toCanvas(blob: Blob, draw: (img: ImageBitmap) => { box: { x: number; y: number; w: number; h: number }; w: number; h: number }, background?: string) {
  const img = await createImageBitmap(blob);
  try {
    const problem = pixelProblem(img.width, img.height);
    if (problem) throw new Error(problem);
    const { box, w, h } = draw(img);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    if (background) {
      g.fillStyle = background;
      g.fillRect(0, 0, w, h);
    }
    g.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, w, h);
    return c;
  } finally {
    img.close();
  }
}
const encode = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('圖片轉換失敗'))), type, q));

/** What leaves the browser: redrawn smaller as JPEG, so camera details in the file (place, time) are not sent. */
async function referenceData(blob: Blob): Promise<string> {
  const c = await toCanvas(blob, (i) => {
    const s = Math.min(1, REF_SIDE / Math.max(i.width, i.height));
    return { box: { x: 0, y: 0, w: i.width, h: i.height }, w: Math.max(1, Math.round(i.width * s)), h: Math.max(1, Math.round(i.height * s)) };
  }, '#ffffff');
  const b = new Uint8Array(await (await encode(c, 'image/jpeg', 0.92)).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The answer as a PNG in the shape that was asked for. */
async function finish(a: ImageAnswer, ratio: RatioId, cropped: boolean) {
  const raw = Uint8Array.from(atob(a.data), (ch) => ch.charCodeAt(0));
  const r = RATIOS.find((x) => x.id === ratio)!;
  const c = await toCanvas(new Blob([raw], { type: a.mime }), (i) => {
    const box = cropped ? cropBox(i.width, i.height, r.value) : { x: 0, y: 0, w: i.width, h: i.height };
    return { box, w: box.w, h: box.h };
  });
  return { blob: await encode(c, 'image/png'), width: c.width, height: c.height };
}

function Picture({ blob, alt, className }: { blob: Blob; alt: string; className?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={alt} className={className} /> : null;
}

const usd = (n: number) => `US$${n.toFixed(n < 0.1 ? 3 : 2)}`;

/** `/ai`: text or a reference picture → a picture to model from, with every result kept as a version. */
export default function AiStudio() {
  const router = useRouter();
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [template, setTemplate] = useState(PROMPTS[0].id as string);
  const [subject, setSubject] = useState('');
  const [ratio, setRatio] = useState<RatioId>(PROMPTS[0].ratio);
  const [model, setModel] = useState('');
  const [size, setSize] = useState<SizeId>('1K');
  const [ref, setRef] = useState<Reference | null>(null);
  // Agreeing to one company says nothing about the other.
  const [okGoogle, setOkGoogle] = useUiPref('ai-consent-text', false);
  const [okOpenai, setOkOpenai] = useUiPref('ai-consent-text-openai', false);
  const [consentImage, setConsentImage] = useState<ProviderId | null>(null);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<{ text: string; code?: string; provider?: ProviderId } | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLTextAreaElement>(null);

  const refresh = useCallback(() => {
    fetch('/api/ai/image', { cache: 'no-store' })
      .then(async (r) => {
        const b = await r.json();
        if (!r.ok) throw new Error(b?.error);
        setStatus(b as AiStatus);
        setModel((m) => m || (b as AiStatus).defaultModel);
      })
      .catch((e: Error) => setError({ text: e.message || '讀不到 AI 設定狀態' }));
  }, []);
  useEffect(() => {
    refresh();
    listVersions().then(
      (v) => {
        setVersions(v);
        setCurrent((c) => c ?? v[0]?.id ?? null);
      },
      () => setError({ text: '讀不到這個瀏覽器裡的版本歷史' }),
    );
    return () => abort.current?.abort();
  }, [refresh]);
  useEffect(() => {
    if (!busy) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);
  const closeKey = useCallback(() => {
    setKeyOpen(false);
    refresh();
  }, [refresh]);

  const t = promptOf(template);
  const chosen = status?.models.find((m) => m.id === model);
  const provider = chosen?.provider ?? 'google';
  const company = PROVIDERS[provider];
  const agreed: Record<ProviderId, boolean> = { google: okGoogle, openai: okOpenai };
  const cropped = isCropped(provider, ratio);
  const prompt = useMemo(() => buildPrompt({ template, subject, ratio, edit: !!ref, cropped }), [template, subject, ratio, ref, cropped]);
  const price = status ? priceOf(status.models, model, size) : null;
  const shown = versions.find((v) => v.id === current) ?? null;

  const chooseReference = (r: Reference | null) => {
    setRef(r);
    // Each picture is agreed to on its own.
    setConsentImage(null);
  };

  const generate = async (o: { template: string; subject: string; prompt: string; ratio: RatioId; model: string; size: SizeId; ref: Reference | null }) => {
    const to = status?.models.find((m) => m.id === o.model)?.provider;
    if (!to) return;
    setError(null);
    setBusy(true);
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const req: ImageRequest = { model: o.model, prompt: o.prompt, ratio: o.ratio, size: o.size, consent: agreed[to] ? to : null, ...(o.ref ? { image: await referenceData(o.ref.blob), consentImage } : {}) };
      const r = await fetch('/api/ai/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req), signal: ctl.signal, cache: 'no-store' });
      const body = await r.json().catch(() => null);
      if (body?.usage) setStatus((s) => (s ? { ...s, usage: body.usage } : s));
      if (!r.ok || !body) return setError({ text: body?.error ?? '生圖失敗，請再試一次', code: body?.code, provider: to });
      const pic = await finish(body as ImageAnswer, o.ratio, isCropped(to, o.ratio));
      const v: Version = {
        id: crypto.randomUUID(), no: Math.max(0, ...versions.map((x) => x.no)) + 1, at: new Date().toISOString(), edit: !!o.ref, parent: o.ref?.parent,
        template: o.template, subject: o.subject, prompt: o.prompt, ratio: o.ratio, size: o.size, model: o.model, usd: (body as ImageAnswer).usd, ...pic,
      };
      setVersions((list) => [v, ...list]);
      setCurrent(v.id);
      await saveVersion(v).catch(() => setError({ text: '圖片已生成，但存不進版本歷史（瀏覽器空間不足？）：請先下載 PNG，離開這頁就會不見' }));
    } catch (e) {
      if (ctl.signal.aborted) setError({ text: `已取消。${PROVIDERS[to].name} 可能已經開始生成，所以這次仍計入今天的用量`, code: 'cancelled' });
      else setError({ text: e instanceof TypeError ? '連不到這個工具的伺服器' : (e as Error).message || '生圖失敗，請再試一次' });
      refresh();
    } finally {
      if (abort.current === ctl) abort.current = null;
      setBusy(false);
    }
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    const verdict = checkImageFile(f, new Uint8Array(await f.slice(0, HEAD_BYTES).arrayBuffer()));
    if (!verdict.ok) return setError({ text: verdict.error });
    if (verdict.kind === 'svg') return setError({ text: '參考圖片請用 PNG、JPG 或 WebP' });
    chooseReference({ blob: f, name: f.name });
  };

  const send = async (v: Version, id: string, side: number, use?: string) => {
    try {
      giveImage(id, await imageFileToValue(v.blob, side), use);
      router.push(`/t/${id}`);
    } catch (e) {
      setError({ text: (e as Error).message || '圖片帶不過去' });
    }
  };
  const download = (v: Version) => {
    const url = URL.createObjectURL(v.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-${String(v.no).padStart(3, '0')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const missing = !status ? '讀取中…'
    : !status.allowed ? '只能在執行這個工具的電腦上（用 localhost 開啟）生圖'
    : !status.configured[provider] ? `還沒有設定 ${company.keyName}`
    : !prompt ? '先描述想要的圖片'
    : prompt.length > MAX_PROMPT ? `描述太長，請縮短 ${prompt.length - MAX_PROMPT} 個字`
    : price === null ? '這個模型不支援這個尺寸'
    : !agreed[provider] ? '先勾選同意傳送文字'
    : ref && consentImage !== provider ? '先勾選同意傳送這張圖片'
    : null;
  const shownFrom = status?.models.find((m) => m.id === shown?.model)?.provider ?? null;
  const again = shown && !shown.edit && status?.allowed && shownFrom && status.configured[shownFrom] && agreed[shownFrom] && !busy && priceOf(status.models, shown.model, shown.size) !== null;

  return (
    <div className="ai-page">
      {keyOpen && <AiKeyDialog onClose={closeKey} provider={provider} />}
      <TopBar title="AI 圖片工作室" menu={<button type="button" onClick={() => setKeyOpen(true)}>AI 設定（API Key）…</button>} />
      <div className="ai-body">
        <form
          className="ai-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!missing && !busy) void generate({ template, subject, prompt, ratio, model, size, ref });
          }}
        >
          {status && !status.configured[provider] && (
            <div className="ai-nokey" role="status">
              還沒有設定 {company.keyName}，所以不能用這個模型生圖。{Object.values(status.configured).some(Boolean) ? '可以在下面改選另一家的模型。' : '模板可以直接上傳自己的圖片，不需要 Key。'}
              <button type="button" className="secondary" onClick={() => setKeyOpen(true)}>設定 API Key</button>
            </div>
          )}
          <fieldset>
            <legend>用途</legend>
            <div className="ai-kinds">
              {PROMPTS.map((p) => (
                <button key={p.id} type="button" className="secondary" data-kind={p.id} aria-pressed={template === p.id} onClick={() => { setTemplate(p.id); setRatio(p.ratio); }}>
                  {p.label}
                </button>
              ))}
            </div>
            <small className="help">{t.help}</small>
          </fieldset>

          <div className="field">
            <label htmlFor="ai-subject">{ref ? '要改什麼' : '畫什麼'}</label>
            <textarea id="ai-subject" ref={subjectRef} rows={4} value={subject} maxLength={2000} placeholder={ref ? '例：把背景拿掉，線條加粗' : `例：${t.example}`} onChange={(e) => setSubject(e.target.value)} />
          </div>

          <div className="ai-ref">
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="參考圖片" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
            {ref ? (
              <>
                <Picture blob={ref.blob} alt="參考圖片" />
                <span>{ref.parent ? `修改第 ${ref.parent} 版` : `修改「${ref.name}」`}</span>
                <button type="button" className="link danger" onClick={() => chooseReference(null)}>不用參考圖片</button>
              </>
            ) : (
              <button type="button" className="secondary" onClick={() => file.current?.click()}>用一張圖片來改…</button>
            )}
          </div>

          <div className="field">
            <span className="ai-label">比例</span>
            <div className="ai-kinds" role="group" aria-label="比例">
              {RATIOS.map((r) => (
                <button key={r.id} type="button" className="secondary" data-ratio={r.id} aria-pressed={ratio === r.id} onClick={() => setRatio(r.id)}>{r.id}</button>
              ))}
            </div>
            {cropped && <small className="help">Google 沒有 {ratio}：會先生成 {RATIOS.find((r) => r.id === ratio)!.ask}，再從中間裁成 {ratio}。</small>}
          </div>

          <div className="ai-two">
            <div className="field">
              <label htmlFor="ai-model">模型</label>
              <select id="ai-model" value={model} onChange={(e) => { setModel(e.target.value); if (status && priceOf(status.models, e.target.value, size) === null) setSize('1K'); }}>
                {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
                  <optgroup key={p} label={`${PROVIDERS[p].name}${status && !status.configured[p] ? '（還沒設定 Key）' : ''}`}>
                    {status?.models.filter((m) => m.provider === p).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ai-size">尺寸</label>
              <select id="ai-size" value={size} onChange={(e) => setSize(e.target.value as SizeId)}>
                {(['1K', '2K'] as const).filter((s) => !chosen || chosen.usd[s] !== undefined).map((s) => <option key={s} value={s}>{s === '1K' ? '1K（建模夠用）' : '2K'}</option>)}
              </select>
            </div>
          </div>

          {prompt && (
            <details className="ai-prompt">
              <summary>實際送出的文字</summary>
              <p>{prompt}</p>
            </details>
          )}

          <div className="ai-consent">
            <label>
              <input type="checkbox" checked={agreed[provider]} onChange={(e) => (provider === 'openai' ? setOkOpenai : setOkGoogle)(e.target.checked)} />
              我同意把上面的文字傳送到 {company.name} 生圖
            </label>
            {ref && (
              <label>
                <input type="checkbox" checked={consentImage === provider} onChange={(e) => setConsentImage(e.target.checked ? provider : null)} />
                我同意把這張圖片傳送到 {company.name}（會離開這台電腦；有人像時請先取得對方同意）
              </label>
            )}
          </div>

          <div className="ai-go">
            {busy ? (
              <button type="button" className="secondary" onClick={() => abort.current?.abort()}>取消（{seconds} 秒）</button>
            ) : (
              <button type="submit" disabled={!!missing}>{ref ? '修改圖片' : '生成圖片'}{price !== null ? `（約 ${usd(price)}）` : ''}</button>
            )}
            {missing && !busy && <small className="help ai-missing">{missing}</small>}
            {error && <small className="help error-text" role="alert" data-code={error.code ?? ''}>{error.text}</small>}
            {error?.code === 'billing' && error.provider && <a href={PROVIDERS[error.provider].billingUrl} target="_blank" rel="noreferrer">開啟 {PROVIDERS[error.provider].name} 的付費設定</a>}
            {status && (
              <small className="help ai-usage" data-count={status.usage.count}>
                今天 {status.usage.count} 張，約 {usd(status.usage.usd)}／上限 {usd(status.usage.limitUsd)}。金額照 {PRICE_DATE} 的公開價目估算，實際以各公司的帳單為準。
              </small>
            )}
          </div>
        </form>

        <main className="ai-main" aria-busy={busy}>
          {shown ? (
            <>
              <div className="ai-picture">
                <Picture blob={shown.blob} alt={`第 ${shown.no} 版：${shown.subject}`} />
                {busy && <div className="ai-wait" role="status">生成中…</div>}
              </div>
              <div className="ai-info" data-version={shown.no} data-width={shown.width} data-height={shown.height}>
                <strong>第 {shown.no} 版</strong>
                <span className="muted">
                  {promptOf(shown.template).label}・{status?.models.find((m) => m.id === shown.model)?.label ?? shown.model}・{shown.width} × {shown.height}{shown.parent ? `・改自第 ${shown.parent} 版` : ''}
                </span>
                <p>{shown.subject}</p>
              </div>
              <div className="ai-actions" role="group" aria-label="做成模型">
                <span className="ai-label">做成</span>
                {[...TARGETS].sort((a, b) => Number(b.id === promptOf(shown.template).use) - Number(a.id === promptOf(shown.template).use)).map((x, i) => (
                  <button key={x.id} type="button" className={i ? 'secondary' : undefined} data-target={x.id} onClick={() => void send(shown, x.id, x.side)}>{x.label}</button>
                ))}
              </div>
              <div className="ai-actions" role="group" aria-label="浮雕用途">
                <span className="ai-label">浮雕做成</span>
                {USES.filter((u) => u.id !== 'panel').map((u) => (
                  <button key={u.id} type="button" className="secondary" data-use={u.id} title={u.help} onClick={() => void send(shown, 'art-relief', 800, u.id)}>{u.label}</button>
                ))}
              </div>
              <div className="ai-actions">
                <button type="button" className="secondary" disabled={busy} onClick={() => { chooseReference({ blob: shown.blob, name: '', parent: shown.no }); setTemplate(shown.template); setRatio(shown.ratio); setSubject(''); subjectRef.current?.focus(); }}>以這張修改</button>
                <button type="button" className="secondary" disabled={!again} title={shown.edit ? '修改過的版本請用「以這張修改」' : '用同樣的文字和設定再生成一張，會另外計費'} onClick={() => void generate({ ...shown, ref: null })}>重新生成</button>
                <button type="button" className="secondary" onClick={() => download(shown)}>下載 PNG</button>
              </div>
              <small className="help">AI 圖片的明暗不是量測過的深度：做成模型後請先看預覽和列印檢查。{shownFrom === 'google' && 'Google 會在圖片裡加上看不見的 SynthID 浮水印。'}</small>
            </>
          ) : (
            <div className="ai-empty">{busy ? <span role="status">生成中，通常需要十幾秒到一分鐘…</span> : '生成的圖片會出現在這裡，每一張都會留在下方的版本歷史。'}</div>
          )}

          {versions.length > 0 && (
            <section className="ai-history" aria-label="版本歷史">
              <h2>版本歷史<span className="muted">{versions.length} 張，只存在這個瀏覽器</span></h2>
              <ul>
                {versions.map((v) => (
                  <li key={v.id} data-no={v.no}>
                    <button type="button" className="ai-thumb" aria-pressed={v.id === current} title={v.subject} onClick={() => setCurrent(v.id)}>
                      <Picture blob={v.blob} alt="" />
                      <span>第 {v.no} 版{v.parent ? `（改自 ${v.parent}）` : ''}</span>
                    </button>
                    <button
                      type="button"
                      className="link danger"
                      aria-label={`刪除第 ${v.no} 版`}
                      onClick={() => {
                        if (!confirm(`刪除第 ${v.no} 版？刪了就找不回來。`)) return;
                        removeVersion(v.id).then(
                          () => {
                            const rest = versions.filter((x) => x.id !== v.id);
                            setVersions((l) => l.filter((x) => x.id !== v.id));
                            if (current === v.id) setCurrent(rest[0]?.id ?? null);
                          },
                          () => setError({ text: '刪除失敗' }),
                        );
                      }}
                    >
                      刪除
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
