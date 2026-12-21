'use client';

import type { BuildStats } from '@/lib/geometry-types';
import type { PrintStatus } from '@/lib/print-status';

const ICON: Record<PrintStatus['level'], string> = { empty: '·', busy: '…', blocked: '✕', pending: '…', warn: '!', ok: '✓' };

/**
 * The bottom bar shared by the template editor and the studio: where things
 * stand (rebuilding / blocked / not checked / N warnings / clean), size and an
 * estimated weight, the object and part counts, and the exports (3MF first).
 */
export default function ActionBar({
  status,
  onStatus,
  onCheck,
  stats,
  grams,
  objects,
  parts,
  blockedTitle,
  blockedWhy,
  exportDisabled,
  onStl,
  on3mf,
  extra,
}: {
  status: PrintStatus;
  /** Clicking the status: go to the problem (or the check panel). */
  onStatus: () => void;
  onCheck: () => void;
  stats: BuildStats | null;
  /** Estimated weight in g, or null when not known. */
  grams: number | null;
  objects: number;
  parts: number;
  blockedTitle: string;
  /** First blocking reason, shown beside the export buttons. */
  blockedWhy: string | null;
  exportDisabled: boolean;
  onStl: () => void;
  on3mf: () => void;
  /** More buttons before the exports (e.g. 重設視角). */
  extra?: React.ReactNode;
}) {
  return (
    <footer className="actionbar hud">
      <button
        type="button"
        className="print-status"
        data-level={status.level}
        onClick={onStatus}
        title={status.items.length ? status.items.join('\n') : status.text}
        aria-label={`列印狀態：${status.text}`}
      >
        <span className="print-status-icon" aria-hidden="true">
          {ICON[status.level]}
        </span>
        <span className="print-status-text">{status.text}</span>
      </button>
      {stats ? (
        <dl className="hud-stats">
          <div>
            <dt>尺寸</dt>
            <dd>{stats.size.map((v) => v.toFixed(1)).join(' × ')} mm</dd>
          </div>
          <div className="stat-volume">
            <dt>體積</dt>
            <dd>{(stats.volume / 1000).toFixed(1)} cm³</dd>
          </div>
          <div className="stat-weight">
            <dt>重量（估算）</dt>
            <dd>{grams === null ? '—' : `${grams.toFixed(1)} g`}</dd>
          </div>
          <div className="stat-count">
            <dt>成品／部件</dt>
            <dd>
              {objects} 件 · {parts} 個部件
            </dd>
          </div>
        </dl>
      ) : (
        <dl className="hud-stats">
          <div>
            <dt>尺寸</dt>
            <dd>生成中…</dd>
          </div>
        </dl>
      )}
      {stats && (
        <details className="hud-details">
          <summary>詳細</summary>
          <p>
            三角面 {stats.triangles.toLocaleString()} · 生成 {stats.ms.toFixed(0)} ms
          </p>
        </details>
      )}
      <span className="actionbar-gap" />
      <button type="button" className="secondary actionbar-check" onClick={onCheck}>
        檢查
      </button>
      {extra}
      <div className="hud-actions">
        {blockedWhy && (
          <span className="muted export-why" role="status" title={blockedTitle}>
            {blockedWhy}
          </span>
        )}
        <button type="button" className="secondary export-stl" onClick={onStl} disabled={exportDisabled} title={blockedTitle || '單色 STL：所有部件合成一個'}>
          匯出 STL
        </button>
        <button type="button" className="export-3mf" onClick={on3mf} disabled={exportDisabled} title={blockedTitle || '每個部件保留顏色，可在切片軟體分別指定線材'}>
          匯出 3MF
        </button>
      </div>
    </footer>
  );
}
