'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { getTemplate } from '@/templates';
import { defaultValues, normalizeValues, type ParamValue, type Values } from '@/lib/template';
import { createBuilder } from '@/lib/geometry-client';
import type { BuildStats, MeshPart } from '@/lib/geometry-types';
import { downloadBlob, toBinaryStl } from '@/lib/export/stl';
import { to3mf } from '@/lib/export/threemf';
import printers from '@/config/printers.json';
import ParamPanel from './ParamPanel';

const Viewer = dynamic(() => import('./Viewer'), {
  ssr: false,
  loading: () => <div className="viewer-loading">載入 3D 預覽…</div>,
});

type Printer = { id: string; name: string; bed: [number, number, number] };
const PRINTERS = printers as Printer[];

const store = {
  get<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable: fine, it's only a convenience */
    }
  },
};

export default function Editor({ templateId }: { templateId: string }) {
  const template = getTemplate(templateId)!;
  const valuesKey = `p3d:values:${templateId}`;

  const [values, setValues] = useState<Values>(() => defaultValues(template.params));
  const [loaded, setLoaded] = useState(false);
  const [printerId, setPrinterId] = useState(PRINTERS[0].id);
  const [parts, setParts] = useState<MeshPart[]>([]);
  const [stats, setStats] = useState<BuildStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const firstResult = useRef(true);

  // Restore last-used values and printer (per browser).
  useEffect(() => {
    const saved = store.get<Values>(valuesKey);
    if (saved) setValues(normalizeValues(template.params, saved));
    const savedPrinter = store.get<string>('p3d:printer');
    if (savedPrinter && PRINTERS.some((p) => p.id === savedPrinter)) setPrinterId(savedPrinter);
    setLoaded(true);
  }, [template, valuesKey]);

  const build = useMemo(
    () =>
      createBuilder((r) => {
        if (r.ok) {
          setParts(r.parts);
          setStats(r.stats);
          setError(null);
          if (firstResult.current) {
            firstResult.current = false;
            setFitKey((k) => k + 1);
          }
        } else {
          // Keep the last good preview on screen; just show why this one failed.
          setError(r.error);
        }
      }),
    [],
  );

  useEffect(() => {
    if (!loaded) return;
    build(templateId, values);
    store.set(valuesKey, values);
  }, [build, loaded, templateId, values, valuesKey]);

  const onChange = useCallback((key: string, value: ParamValue) => {
    setValues((v) => ({ ...v, [key]: value }));
  }, []);

  const printer = PRINTERS.find((p) => p.id === printerId) ?? PRINTERS[0];
  const overBed =
    !!stats && stats.size.some((s, i) => s > printer.bed[i] + 1e-6);

  const baseName = `${templateId}-${hashValues(values)}`;
  const exportStl = (only?: MeshPart) => {
    if (!parts.length) return;
    const list = only ? [only] : parts;
    downloadBlob(toBinaryStl(list), only ? `${baseName}-${only.name}.stl` : `${baseName}.stl`);
  };
  const export3mf = () => {
    if (!parts.length) return;
    downloadBlob(to3mf(parts), `${baseName}.3mf`);
  };

  return (
    <div className="editor">
      <header className="topbar">
        <Link href="/" className="back">
          ← 模板庫
        </Link>
        <h1>{template.name}</h1>
        <label className="printer">
          <span>印表機</span>
          <select
            value={printerId}
            onChange={(e) => {
              setPrinterId(e.target.value);
              store.set('p3d:printer', e.target.value);
            }}
          >
            {PRINTERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </header>

      <aside className="sidebar">
        <ParamPanel schema={template.params} values={values} onChange={onChange} />
        {parts.length > 0 && (
          <section className="parts" aria-label="零件">
            <h2>零件</h2>
            <ul>
              {parts.map((p, i) => (
                <li key={`${p.name}-${i}`}>
                  <span className="swatch" style={{ background: p.color }} aria-hidden="true" />
                  <span className="part-name">{p.name}</span>
                  <button type="button" className="link" onClick={() => exportStl(p)} disabled={!!error}>
                    STL
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="sidebar-actions">
          <button type="button" className="secondary" onClick={() => setValues(defaultValues(template.params))}>
            恢復預設值
          </button>
        </div>
      </aside>

      <main className="stage">
        <Viewer parts={parts} bed={printer.bed} size={stats?.size ?? null} fitKey={fitKey} overBed={overBed} />

        {error && (
          <div className="banner banner-error" role="alert">
            {error}（預覽顯示的是上一個有效結果）
          </div>
        )}
        {!error && overBed && (
          <div className="banner banner-warn" role="status">
            超出 {printer.name} 的成型範圍
          </div>
        )}

        <div className="hud">
          {stats ? (
            <dl>
              <div>
                <dt>尺寸</dt>
                <dd>
                  {stats.size.map((s) => s.toFixed(1)).join(' × ')} mm
                </dd>
              </div>
              <div>
                <dt>體積</dt>
                <dd>{(stats.volume / 1000).toFixed(1)} cm³</dd>
              </div>
              <div>
                <dt>三角面</dt>
                <dd>{stats.triangles.toLocaleString()}</dd>
              </div>
              <div>
                <dt>生成</dt>
                <dd>{stats.ms.toFixed(0)} ms</dd>
              </div>
            </dl>
          ) : (
            <span>生成中…</span>
          )}
          <div className="hud-actions">
            <button type="button" className="secondary" onClick={() => setFitKey((k) => k + 1)}>
              重設視角
            </button>
            <button type="button" className="secondary" onClick={() => exportStl()} disabled={!parts.length || !!error}>
              匯出 STL
            </button>
            <button
              type="button"
              onClick={export3mf}
              disabled={!parts.length || !!error}
              title="每個零件保留顏色，可在切片軟體分別指定線材"
            >
              匯出 3MF
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

/** Short, stable hash of the parameter values for export file names. */
function hashValues(values: Values) {
  const s = JSON.stringify(Object.keys(values).sort().map((k) => [k, values[k]]));
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
