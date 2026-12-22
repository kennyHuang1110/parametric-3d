'use client';

import { useEffect, useRef } from 'react';

/**
 * Asked before exporting a model whose layout has an error (text wider than
 * its room, lettering outside the solid): go back and fix it, or export
 * anyway. Warnings do not ask.
 */
export default function ExportConfirm({ format, reasons, onBack, onExport }: { format: string; reasons: string[]; onBack: () => void; onExport: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onBack();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onBack()}>
      <div className="modal export-confirm" role="alertdialog" aria-modal="true" aria-labelledby="export-confirm-title">
        <header className="modal-head">
          <h2 id="export-confirm-title">這個模型有排版錯誤</h2>
        </header>
        <ul className="export-confirm-reasons">
          {reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
        <p className="help">照這樣匯出的 {format} 會和畫面上一樣（字會超出或擠在一起）。</p>
        <div className="modal-row">
          <span className="spacer" />
          <button type="button" ref={back} onClick={onBack}>
            回去修改
          </button>
          <button type="button" className="secondary" onClick={onExport}>
            仍要匯出
          </button>
        </div>
      </div>
    </div>
  );
}
