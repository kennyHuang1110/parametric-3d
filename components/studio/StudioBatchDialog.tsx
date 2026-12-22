'use client';

import { useEffect, useRef, useState } from 'react';
import { strToU8, zipSync } from 'fflate';
import { bandParts, buildSceneOnce } from '@/lib/geometry-client';
import { objectSizes, type MeshPart } from '@/lib/geometry-types';
import { toCsv } from '@/lib/csv';
import { downloadBlob, toBinaryStl } from '@/lib/export/stl';
import { to3mf } from '@/lib/export/threemf';
import { tplSchema } from '@/lib/studio/store';
import { batchColumns, parseStudioBatch, studioBatchTemplate } from '@/lib/studio/batch';
import { exportGate } from '@/lib/studio/export-gate';
import type { Project } from '@/lib/studio/types';

interface RowResult {
  line: number;
  name: string;
  status: 'ok' | 'warn' | 'error';
  messages: string[];
  parts: MeshPart[];
  size?: [number, number, number];
}

/**
 * Studio batch: one CSV row per file, setting variables and text bodies.
 * Check first (every row is built and checked), then pack the rows that work.
 */
export default function StudioBatchDialog({
  project,
  bed,
  printerName,
  onClose,
}: {
  project: Project;
  bed: [number, number, number];
  printerName: string;
  onClose: () => void;
}) {
  const [csv, setCsv] = useState('');
  const [format, setFormat] = useState<'stl' | '3mf'>('3mf');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [results, setResults] = useState<RowResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { params, vars, texts, conflicts } = batchColumns(project);
  const plan = project.colors;
  const byHeight = plan?.mode === 'height' && plan.changes.length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !running && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, onClose]);

  // A changed table needs checking again.
  useEffect(() => setResults(null), [csv]);

  const check = async () => {
    setError(null);
    setResults(null);
    const parsed = parseStudioBatch(csv, project, tplSchema, (i) => `自由設計-${String(i).padStart(2, '0')}`);
    if (parsed.error) return setError(parsed.error);
    setRunning(true);
    cancelled.current = false;
    const out: RowResult[] = [];
    try {
      for (let i = 0; i < parsed.rows.length && !cancelled.current; i++) {
        setProgress([i, parsed.rows.length]);
        const row = parsed.rows[i];
        if (row.errors.length) {
          out.push({ line: row.line, name: row.name, status: 'error', messages: row.errors, parts: [] });
          setResults([...out]);
          continue;
        }
        const r = await buildSceneOnce(row.project).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
        if (!r.ok) {
          out.push({ line: row.line, name: row.name, status: 'error', messages: [r.error], parts: [] });
        } else {
          // Same rule as the studio's export buttons (formula errors were caught when the row was parsed).
          const gate = exportGate({
            busy: false,
            error: null,
            partial: false,
            partCount: r.parts.length,
            steps: r.steps,
            formulaErrors: [],
            overBed: [...objectSizes(r.parts).values()].some((sz) => sz.some((v, k) => v > bed[k] + 1e-6)) ? printerName : null,
            name: (id) => row.project.bodies.find((b) => b.id === id)?.name ?? '?',
          });
          // A template body whose layout does not do what was asked (text too wide, outside the solid) fails the row,
          // like on the template page; its other remarks stay warnings.
          const nameOf = (id: string) => row.project.bodies.find((b) => b.id === id)?.name ?? '?';
          const layoutErrors = (r.issues ?? []).filter((n) => n.level === 'error').map((n) => `「${nameOf(n.bodyId)}」：${n.text}`);
          const errors = [...gate.blocked, ...layoutErrors];
          const warns = [...row.warnings, ...gate.warnings.filter((w) => !layoutErrors.includes(w))];
          out.push({
            line: row.line,
            name: row.name,
            status: errors.length ? 'error' : warns.length ? 'warn' : 'ok',
            messages: errors.length ? errors : warns.length ? warns : [`${r.stats.size.map((s) => s.toFixed(1)).join(' × ')} mm`],
            parts: errors.length ? [] : r.parts,
            size: r.stats.size,
          });
        }
        setResults([...out]);
      }
    } finally {
      setProgress(null);
      setRunning(false);
    }
  };

  // Rows with a warning (a name off the edge, too big for the bed) only when asked.
  const [withWarn, setWithWarn] = useState(false);
  const good = (results ?? []).filter((r) => r.status === 'ok' || (withWarn && r.status === 'warn'));
  const warned = (results ?? []).filter((r) => r.status === 'warn').length;

  const pack = async () => {
    if (!results) return;
    setRunning(true);
    try {
      const files: Record<string, Uint8Array> = {};
      for (const r of good) {
        const parts = format === '3mf' && byHeight && plan ? await bandParts(r.parts, plan) : r.parts;
        const blob = format === 'stl' ? toBinaryStl(parts) : to3mf(parts);
        files[`${r.name}.${format}`] = new Uint8Array(await blob.arrayBuffer());
      }
      const cell = (v: string) => (/^[=+\-@]/.test(v) ? `'${v}` : v);
      files['batch-report.csv'] = strToU8(
        toCsv([['line', 'name', 'status', 'size_mm', 'message'], ...results.map((r) => [r.line, cell(r.name), r.status, r.size ? r.size.map((s) => s.toFixed(2)).join('x') : '', cell(r.messages.join('；'))])]),
      );
      const zip = zipSync(files, { level: format === 'stl' ? 6 : 0 });
      downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `自由設計-batch-${good.length}.zip`);
    } catch (e) {
      setError(`打包失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="sbatch-title">
        <header className="modal-head">
          <h2 id="sbatch-title">批次客製</h2>
          <button type="button" className="link" onClick={onClose} disabled={running} aria-label="關閉">
            ✕
          </button>
        </header>
        <p className="help">
          每一列產生一個檔案。第一列是欄位：<code>檔名</code>
、<code>數量</code>（同一列要幾份，檔名加 -1、-2…）
          {params.length > 0 && <>、可調欄位（{params.map((x) => x.label).join('、')}）</>}
          {vars.length > 0 && <>、變數（{vars.join('、')}，可以填數字或公式）</>}
          {texts.length > 0 && <>、文字物件（{texts.map((t) => t.name).join('、')}）</>}。空白的格子沿用目前的值。先按「檢查」看每一列的結果，再打包能用的列。
        </p>
        {conflicts.length > 0 && (
          <div className="banner banner-error batch-conflicts" role="alert">
            <p>欄位名稱有衝突，先在時間軸或變數裡改名再來批次：</p>
            <ul>
              {conflicts.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="modal-row">
          <button
            type="button"
            className="secondary"
            disabled={conflicts.length > 0}
            onClick={() => downloadBlob(new Blob([studioBatchTemplate(project, '目前設計')], { type: 'text/csv' }), '自由設計-batch.csv')}
          >
            下載範本 CSV
          </button>
          <button type="button" className="secondary" onClick={() => fileRef.current?.click()} disabled={running}>
            開啟 CSV 檔…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void f.text().then(setCsv);
              e.target.value = '';
            }}
          />
        </div>
        <textarea
          className="csv-input"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          placeholder={`檔名,數量,${[...params.map((x) => x.label), ...vars, ...texts.map((t) => t.name)].slice(0, 2).join(',')}\n…`}
          spellCheck={false}
          disabled={running}
          aria-label="CSV 內容"
        />
        <div className="modal-row">
          <label className="printer">
            <span>格式</span>
            <select value={format} onChange={(e) => setFormat(e.target.value as 'stl' | '3mf')} disabled={running}>
              <option value="3mf">3MF（保留部件與顏色{byHeight ? '，依高度分段' : ''}）</option>
              <option value="stl">STL（部件合併）</option>
            </select>
          </label>
          <span className="spacer" />
          {running && progress ? (
            <button type="button" className="secondary" onClick={() => (cancelled.current = true)}>
              取消
            </button>
          ) : (
            <>
              <button type="button" className="secondary" onClick={() => void check()} disabled={!csv.trim() || running || conflicts.length > 0}>
                檢查
              </button>
              {warned > 0 && (
                <label className="field-check">
                  <input type="checkbox" checked={withWarn} onChange={(e) => setWithWarn(e.target.checked)} />
                  <span>有提醒的 {warned} 列也打包</span>
                </label>
              )}
              <button type="button" onClick={() => void pack()} disabled={!results || !good.length || running}>
                打包 {results ? good.length : ''} 個（ZIP）
              </button>
            </>
          )}
        </div>
        {progress && (
          <p className="batch-progress" role="status">
            檢查中 {progress[0] + 1} / {progress[1]}…
          </p>
        )}
        {error && (
          <p className="presets-msg error" role="alert">
            {error}
          </p>
        )}
        {results && results.length > 0 && (
          <>
            {!running && (
              <p className="presets-msg ok" role="status">
                {results.filter((r) => r.status === 'ok').length} 列沒問題，{warned} 列有提醒，{results.filter((r) => r.status === 'error').length} 列有錯誤
              </p>
            )}
            <ul className="batch-results">
              {results.map((r) => (
                <li key={`${r.line}:${r.name}`} className={r.status}>
                  <span className="batch-line">第 {r.line} 列</span>
                  <strong>{r.name}</strong>
                  <span>{r.messages.join('；')}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
