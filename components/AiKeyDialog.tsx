'use client';

import { useEffect, useRef, useState } from 'react';
import { checkKeyFormat, type KeyStatus } from '@/lib/ai/key-format';
import { PROVIDERS, type ProviderId } from '@/lib/ai/types';

const PLAN_NOTE: Record<ProviderId, string> = {
  google: 'Gemini 的訂閱方案不等於 API 額度；生圖模型要在 Google AI Studio 開通付費。',
  openai: 'ChatGPT 訂閱不包含 API 用量；要在 OpenAI 平台另外儲值，生圖模型可能還要先完成組織驗證。',
};

/**
 * One company's key. It is sent once to this tool's own server, which keeps
 * it in a local file; the browser does not keep it and cannot read it back,
 * so the field is always empty when the dialog opens.
 */
function KeySection({ provider, focus }: { provider: ProviderId; focus: boolean }) {
  const { keyName, keyUrl } = PROVIDERS[provider];
  const url = `/api/ai/key?provider=${provider}`;
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(url, { cache: 'no-store' })
      .then((r) => r.json())
      .then((s: KeyStatus) => setStatus(s))
      .catch(() => setError('讀不到設定狀態'));
  }, [url]);
  // The field is there once the status is known.
  const ready = status !== null;
  useEffect(() => {
    if (focus && ready) input.current?.focus();
  }, [focus, ready]);

  const send = async (method: 'PUT' | 'DELETE') => {
    setError(null);
    setDone(null);
    let body: string | undefined;
    if (method === 'PUT') {
      const v = checkKeyFormat(key, provider);
      if (!v.ok) return setError(v.error);
      body = JSON.stringify({ key: v.key });
    }
    setBusy(true);
    try {
      const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body, cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) return setError(data?.error ?? '儲存失敗');
      setStatus(data as KeyStatus);
      // The typed key is dropped from the page as soon as the server has it.
      setKey('');
      setDone(method === 'PUT' ? '已儲存' : '已移除');
    } catch {
      setError('連不到伺服器');
    } finally {
      setBusy(false);
    }
  };

  const locked = status ? !status.editable : true;
  return (
    <section className={`ai-key-section ai-key-${provider}`} aria-label={keyName}>
      <h3>{keyName}</h3>
      <p className="ai-key-status" role="status" data-configured={status ? String(status.configured) : ''} data-source={status?.source ?? ''}>
        {!status && !error && '讀取中…'}
        {status && !status.configured && `還沒有設定 ${keyName}。`}
        {status?.source === 'file' && `已設定 ${keyName}（存在這台電腦的伺服器端，不會顯示出來）。`}
        {status?.source === 'env' && `已由伺服器的環境變數設定 ${keyName}，這裡不能更改。`}
      </p>
      {status && status.source !== 'env' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send('PUT');
          }}
        >
          <div className="ai-key-row">
            <input
              id={`ai-key-input${provider === 'google' ? '' : `-${provider}`}`}
              ref={input}
              type="password"
              aria-label={keyName}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={status.configured ? '輸入新的 Key 會取代目前的' : '貼上 API Key'}
              autoComplete="off"
              spellCheck={false}
              disabled={locked || busy}
            />
            <button type="submit" disabled={locked || busy || !key.trim()}>
              儲存
            </button>
            {status.source === 'file' && (
              <button type="button" className="link danger" onClick={() => void send('DELETE')} disabled={locked || busy}>
                移除 Key
              </button>
            )}
          </div>
          {locked && <small className="help error-text">只能在執行這個工具的電腦上（用 localhost 開啟）設定 API Key。</small>}
          {done && <small className="help ai-key-done" role="status">{done}</small>}
        </form>
      )}
      {error && <small className="help error-text" role="alert">{error}</small>}
      <small className="help">
        {PLAN_NOTE[provider]}
        <a href={keyUrl} target="_blank" rel="noreferrer">取得 Key</a>
      </small>
    </section>
  );
}

/** AI settings: the API keys of the companies that can draw. One is enough; none is fine for everything else. */
export default function AiKeyDialog({ onClose, provider = 'google' }: { onClose: () => void; provider?: ProviderId }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal ai-key" role="dialog" aria-modal="true" aria-labelledby="ai-key-title">
        <header className="modal-head">
          <h2 id="ai-key-title">AI 設定</h2>
        </header>
        <p className="help">AI 生圖設定其中一家就能用。沒有 Key 時，本機圖片匯入和其他功能都照常可用。</p>
        {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => <KeySection key={p} provider={p} focus={p === provider} />)}
        <small className="help">
          Key 只會送到這個工具自己的伺服器，存成專案資料夾裡的 .env.ai.local（已排除在 Git 之外）；不會存在瀏覽器、專案檔或匯出的模型裡。生圖時，文字和你選的參考圖片會送到所選模型的公司。
        </small>
        <div className="modal-row">
          <span className="spacer" />
          <button type="button" className="secondary" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
