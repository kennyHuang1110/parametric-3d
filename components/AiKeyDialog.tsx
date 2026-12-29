'use client';

import { useEffect, useRef, useState } from 'react';
import { checkKeyFormat, type KeyStatus } from '@/lib/ai/key-format';

/**
 * AI settings: type the Gemini API key in. It is sent once to this tool's own
 * server, which keeps it in a local file; the browser does not keep it and
 * cannot read it back, so the field is always empty when the dialog opens.
 */
export default function AiKeyDialog({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/ai/key', { cache: 'no-store' })
      .then((r) => r.json())
      .then((s: KeyStatus) => setStatus(s))
      .catch(() => setError('讀不到設定狀態'));
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = async (method: 'PUT' | 'DELETE') => {
    setError(null);
    setDone(null);
    let body: string | undefined;
    if (method === 'PUT') {
      const v = checkKeyFormat(key);
      if (!v.ok) return setError(v.error);
      body = JSON.stringify({ key: v.key });
    }
    setBusy(true);
    try {
      const r = await fetch('/api/ai/key', { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body, cache: 'no-store' });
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
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal ai-key" role="dialog" aria-modal="true" aria-labelledby="ai-key-title">
        <header className="modal-head">
          <h2 id="ai-key-title">AI 設定</h2>
        </header>
        <p className="ai-key-status" role="status" data-configured={status ? String(status.configured) : ''} data-source={status?.source ?? ''}>
          {!status && '讀取中…'}
          {status && !status.configured && '還沒有設定 Gemini API Key。沒有 Key 時，本機圖片匯入和其他功能都照常可用。'}
          {status?.source === 'file' && '已設定 Gemini API Key（存在這台電腦的伺服器端，不會顯示出來）。'}
          {status?.source === 'env' && '已由伺服器的環境變數 GEMINI_API_KEY 設定，這裡不能更改。'}
        </p>
        {status && status.source !== 'env' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send('PUT');
            }}
          >
            <label htmlFor="ai-key-input">Gemini API Key</label>
            <input
              id="ai-key-input"
              ref={input}
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={status.configured ? '輸入新的 Key 會取代目前的' : '貼上 API Key'}
              autoComplete="off"
              spellCheck={false}
              disabled={locked || busy}
            />
            {locked && <small className="help error-text">只能在執行這個工具的電腦上（用 localhost 開啟）設定 API Key。</small>}
            <small className="help">
              Key 只會送到這個工具自己的伺服器，存成專案資料夾裡的 .env.ai.local（已排除在 Git 之外）；不會存在瀏覽器、專案檔或匯出的模型裡。之後用文字或照片生成圖片時，圖片和描述會送到 Google。
            </small>
            {error && <small className="help error-text" role="alert">{error}</small>}
            {done && <small className="help ai-key-done" role="status">{done}</small>}
            <div className="modal-row">
              {status.source === 'file' && (
                <button type="button" className="link danger" onClick={() => void send('DELETE')} disabled={locked || busy}>
                  移除 Key
                </button>
              )}
              <span className="spacer" />
              <button type="button" className="secondary" onClick={onClose}>
                關閉
              </button>
              <button type="submit" disabled={locked || busy || !key.trim()}>
                儲存
              </button>
            </div>
          </form>
        )}
        {status?.source === 'env' && (
          <div className="modal-row">
            <span className="spacer" />
            <button type="button" onClick={onClose}>
              關閉
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
