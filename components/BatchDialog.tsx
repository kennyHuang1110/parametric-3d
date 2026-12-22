'use client';

import { batchVerdict } from '@/lib/notes';
import { useEffect, useRef, useState } from 'react';
import { strToU8, zipSync } from 'fflate';
import type { Template, Values } from '@/lib/template';
import type { PresetInfo } from '@/lib/presets-client';
import { buildOnce } from '@/lib/geometry-client';
import { objectSizes } from '@/lib/geometry-types';
import { parseBatch, batchTemplate } from '@/lib/batch';
import { toCsv } from '@/lib/csv';
import { estimate, type PrintSettings } from '@/lib/estimate';
import { downloadBlob, toBinaryStl } from '@/lib/export/stl';
import { to3mf } from '@/lib/export/threemf';

interface BatchDialogProps {
  template: Template;
  /** Current editor values: the base for cells left empty. */
  base: Values;
  presets: PresetInfo[];
  bed: [number, number, number];
  printerName: string;
  print: PrintSettings;
  onClose: () => void;
}

interface RowResult {
  line: number;
  name: string;
  status: 'ok' | 'warn' | 'error';
  message: string;
  /** Whether a file for this row went into the ZIP. */
  included: boolean;
}

export default function BatchDialog({ template, base, presets, bed, printerName, print, onClose }: BatchDialogProps) {
  const [csv, setCsv] = useState('');
  const [format, setFormat] = useState<'stl' | '3mf'>('stl');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [results, setResults] = useState<RowResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Rows with a warning (merged strokes, near an edge, over the bed) are packed only when asked for.
  const [includeWarn, setIncludeWarn] = useState(false);
  // The last run's report, downloadable on its own (also when no row was packed).
  const [reportCsv, setReportCsv] = useState<string | null>(null);
  const cancelled = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !running && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, onClose]);

  const downloadTemplate = () => {
    const text = batchTemplate(template.params, [
      { name: '目前參數', values: base },
      ...presets.map((p) => ({ name: p.name, values: p.values })),
    ]);
    downloadBlob(new Blob([text], { type: 'text/csv' }), `${template.id}-batch.csv`);
  };

  const loadFile = async (file: File | undefined) => {
    if (file) setCsv(await file.text());
  };

  const run = async () => {
    setError(null);
    setResults([]);
    setReportCsv(null);
    const parsed = parseBatch(csv, template.params, base, (i) => `${template.id}-${String(i).padStart(2, '0')}`);
    if (parsed.error) return setError(parsed.error);

    setRunning(true);
    cancelled.current = false;
    const files: Record<string, Uint8Array> = {};
    // What a row was judged on: this batch does not run the thin-wall / overhang analysis.
    const CHECKS = '參數、文字排版、成型範圍（未做薄壁與懸空分析）';
    const report: (string | number)[][] = [['line', 'name', 'status', 'included', 'size_mm', 'volume_cm3', 'grams', 'message', 'checks']];
    const out: RowResult[] = [];
    // A cell starting with = + - @ would run as a formula in a spreadsheet.
    const cell = (v: string) => (/^[=+\-@]/.test(v) ? `'${v}` : v);
    const push = (r: RowResult, extra: (string | number)[] = ['', '', '']) => {
      out.push(r);
      report.push([r.line, cell(r.name), r.status, r.included ? 'yes' : 'no', ...extra, cell(r.message), r.status === 'error' && extra[0] === '' ? '' : CHECKS]);
      setResults([...out]);
    };

    try {
    for (let i = 0; i < parsed.rows.length; i++) {
      if (cancelled.current) break;
      setProgress([i, parsed.rows.length]);
      const row = parsed.rows[i];
      if (row.errors.length) {
        push({ line: row.line, name: row.name, status: 'error', included: false, message: row.errors.join('；') });
        continue;
      }
      let r: Awaited<ReturnType<typeof buildOnce>>;
      try {
        r = await buildOnce(template.id, row.values);
      } catch (e) {
        r = { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
      if (!r.ok) {
        push({ line: row.line, name: row.name, status: 'error', included: false, message: r.error });
        continue;
      }
      // Judge first, then decide whether a file is written.
      const warnings = [...row.warnings];
      // Per object, like the editor: split pieces are placed on the bed separately.
      const sizes = objectSizes(r.parts);
      const over = [...sizes].filter(([, s]) => s.some((v, a) => v > bed[a] + 1e-6)).map(([n]) => n);
      if (over.length) warnings.push(`${sizes.size > 1 ? over.join('、') + ' ' : ''}超出 ${printerName} 的成型範圍`);
      const verdict = batchVerdict(r.issues ?? [], warnings);
      const grams = r.parts.reduce((n, p) => n + estimate(p.volume, p.area, print).grams, 0);
      const figures = [r.stats.size.map((s) => s.toFixed(2)).join('x'), (r.stats.volume / 1000).toFixed(2), grams.toFixed(1)];
      const summary = `${r.stats.size.map((s) => s.toFixed(1)).join(' × ')} mm，約 ${grams.toFixed(1)} g`;
      let included = verdict.status === 'ok' || (verdict.status === 'warn' && includeWarn);
      let message = verdict.status === 'ok' ? [summary, ...verdict.info].join('；') : [...verdict.reasons, ...verdict.info].join('；');
      let status = verdict.status;
      if (included) {
        try {
          const blob = format === 'stl' ? toBinaryStl(r.parts) : to3mf(r.parts);
          files[`${row.name}.${format}`] = new Uint8Array(await blob.arrayBuffer());
        } catch (e) {
          included = false;
          status = 'error';
          message = `匯出失敗：${e instanceof Error ? e.message : String(e)}`;
        }
      } else message += verdict.status === 'warn' ? '（有提醒，未收錄；勾選「有提醒的列也收錄」再產生）' : '（已跳過）';
      push({ line: row.line, name: row.name, status, included, message }, figures);
    }
    } finally {
      // Never leave the dialog locked (it can't be closed while running).
      setProgress(null);
      setRunning(false);
    }

    setReportCsv(report.length > 1 ? toCsv(report) : null);
    const count = Object.keys(files).length;
    if (count === 0) {
      setError(cancelled.current ? '已取消' : out.some((r) => r.status === 'warn') ? '沒有可收錄的列：有提醒的列預設不收錄，原因見下表（可以下載檢查報表）' : '沒有成功產生任何檔案：原因見下表（可以下載檢查報表）');
      return;
    }
    files['batch-report.csv'] = strToU8(toCsv(report));
    // A 3MF is already a zip; binary STL compresses well.
    const zip = zipSync(files, { level: format === 'stl' ? 6 : 0 });
    downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${template.id}-batch-${count}.zip`);
  };

  const okCount = results.filter((r) => r.included).length;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="batch-title">
        <header className="modal-head">
          <h2 id="batch-title">批次匯出</h2>
          <button type="button" className="link" onClick={onClose} disabled={running} aria-label="關閉">
            ✕
          </button>
        </header>

        <p className="help">
          第一列是參數名稱（例如 <code>{Object.keys(template.params).slice(0, 3).join(', ')}</code>），每一列產生一個檔案；
          <code>name</code> 欄是檔名。空白的格子沿用編輯器目前的值。每一列先檢查再決定要不要收錄：文字放不下、超出實體或建模失敗的列會跳過並寫出原因；有提醒（字黏在一起、太靠近邊緣、超出成型範圍）的列要勾選才收錄。這裡不做薄壁和懸空分析，請在單件預覽的「檢查」看。
        </p>
        <div className="modal-row">
          <button type="button" className="secondary" onClick={downloadTemplate}>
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
              void loadFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        <textarea
          className="csv-input"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          placeholder={`name,${Object.keys(template.params).slice(0, 2).join(',')}\n小號,…\n大號,…`}
          spellCheck={false}
          disabled={running}
          aria-label="CSV 內容"
        />

        <div className="modal-row">
          <label className="printer">
            <span>格式</span>
            <select value={format} onChange={(e) => setFormat(e.target.value as 'stl' | '3mf')} disabled={running}>
              <option value="stl">STL（每列一個檔，零件合併）</option>
              <option value="3mf">3MF（保留零件與顏色）</option>
            </select>
          </label>
          <label className="field-check batch-warn">
            <input type="checkbox" checked={includeWarn} onChange={(e) => setIncludeWarn(e.target.checked)} disabled={running} />
            有提醒的列也收錄
          </label>
          <span className="spacer" />
          {running ? (
            <button type="button" className="secondary" onClick={() => (cancelled.current = true)}>
              取消
            </button>
          ) : (
            <button type="button" onClick={() => void run()} disabled={!csv.trim()}>
              產生並下載 ZIP
            </button>
          )}
        </div>

        {progress && (
          <p className="batch-progress" role="status">
            生成中 {progress[0] + 1} / {progress[1]}…
          </p>
        )}
        {error && (
          <p className="presets-msg error" role="alert">
            {error}
          </p>
        )}
        {results.length > 0 && (
          <>
            {!running && (
              <p className="presets-msg ok" role="status">
                完成：收錄 {okCount} 個檔案，{results.filter((r) => r.status === 'warn' && !r.included).length} 列有提醒未收錄，{results.filter((r) => r.status === 'error').length} 列跳過
              </p>
            )}
            {!running && reportCsv && (
              <button type="button" className="secondary batch-report" onClick={() => downloadBlob(new Blob([reportCsv], { type: 'text/csv' }), `${template.id}-batch-report.csv`)}>
                下載檢查報表（CSV）
              </button>
            )}
            <ul className="batch-results">
              {results.map((r) => (
                <li key={r.line} className={r.status} data-status={r.status} data-included={r.included ? 'yes' : 'no'}>
                  <span className="batch-line">第 {r.line} 列</span>
                  <strong>{r.name}</strong>
                  <span>{r.message}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
