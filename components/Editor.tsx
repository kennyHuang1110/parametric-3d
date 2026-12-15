'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { getTemplate } from '@/templates';
import { defaultValues, normalizeValues, type ParamValue, type Values } from '@/lib/template';
import { analyzeBuild, createBuilder } from '@/lib/geometry-client';
import { objectSizes, type AnalysisResult, type BuildStats, type MeshPart } from '@/lib/geometry-types';
import { normalizePrint, type PrintSettings } from '@/lib/estimate';
import { hashValues, safeFileName } from '@/lib/names';
import { downloadBlob, toBinaryStl } from '@/lib/export/stl';
import { to3mf } from '@/lib/export/threemf';
import { captureCanvas, fetchPresets, uploadThumbnail, type PresetInfo } from '@/lib/presets-client';
import printers from '@/config/printers.json';
import ParamPanel from './ParamPanel';
import PresetBar from './PresetBar';
import PrintPanel from './PrintPanel';
import type { Focus } from './FocusMarker';
import BatchDialog from './BatchDialog';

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
      // Unavailable or over quota (a big image param). Drop the old entry so a
      // reload doesn't silently restore values from before this change.
      try {
        localStorage.removeItem(key);
      } catch {
        /* storage unavailable: fine, it's only a convenience */
      }
    }
  },
};

interface EditorProps {
  templateId: string;
  /** Preset to open with (from ?preset=). */
  initialPreset?: string;
  hasThumbnail: boolean;
}

export default function Editor({ templateId, initialPreset, hasThumbnail }: EditorProps) {
  const template = getTemplate(templateId)!;
  const valuesKey = `p3d:values:${templateId}`;
  const presetKey = `p3d:preset:${templateId}`;

  const [values, setValues] = useState<Values>(() => defaultValues(template.params));
  const [loaded, setLoaded] = useState(false);
  const [printerId, setPrinterId] = useState(PRINTERS[0].id);
  const [parts, setParts] = useState<MeshPart[]>([]);
  const [stats, setStats] = useState<BuildStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [fitKey, setFitKey] = useState(0);
  const firstResult = useRef(true);
  const [presets, setPresets] = useState<PresetInfo[]>([]);
  const [presetName, setPresetName] = useState<string | null>(null);
  const [thumbStatus, setThumbStatus] = useState<string | null>(null);
  const needThumb = useRef(!hasThumbnail);
  const stageRef = useRef<HTMLElement>(null);
  const [buildId, setBuildId] = useState(0);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [print, setPrint] = useState<PrintSettings>(() => normalizePrint(null));
  const [showMarks, setShowMarks] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);

  // Start from ?preset= if given, otherwise the last-used values in this browser.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await fetchPresets(templateId).catch(() => [] as PresetInfo[]);
      if (cancelled) return;
      setPresets(list);
      const fromUrl = initialPreset ? list.find((p) => p.name === initialPreset) : undefined;
      if (fromUrl) {
        setValues(fromUrl.values);
        setPresetName(fromUrl.name);
      } else {
        const saved = store.get<Values>(valuesKey);
        if (saved) setValues(normalizeValues(template.params, saved));
        const savedPreset = store.get<string>(presetKey);
        if (savedPreset && list.some((p) => p.name === savedPreset)) setPresetName(savedPreset);
      }
      const savedPrinter = store.get<string>('p3d:printer');
      if (savedPrinter && PRINTERS.some((p) => p.id === savedPrinter)) setPrinterId(savedPrinter);
      setPrint(normalizePrint(store.get<Partial<PrintSettings>>('p3d:print')));
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [template, templateId, initialPreset, valuesKey, presetKey]);

  useEffect(() => {
    if (loaded) store.set(presetKey, presetName);
  }, [loaded, presetKey, presetName]);

  const saveThumbnail = useCallback(
    async (auto: boolean) => {
      const canvas = stageRef.current?.querySelector('canvas');
      if (!canvas) return;
      try {
        // Render a couple of frames without the problem-area overlay first.
        setCapturing(true);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const png = await captureCanvas(canvas);
        setCapturing(false);
        await uploadThumbnail(templateId, png);
        needThumb.current = false;
        setThumbStatus(auto ? '已自動建立模板縮圖' : '已更新模板縮圖');
      } catch (e) {
        setThumbStatus(`縮圖儲存失敗：${(e as Error).message}`);
      } finally {
        setCapturing(false);
      }
      setTimeout(() => setThumbStatus(null), 3000);
    },
    [templateId],
  );

  // First render of a template without a thumbnail: capture one once the
  // camera has settled on the framed model.
  useEffect(() => {
    if (fitKey === 0 || !needThumb.current) return;
    const t = setTimeout(() => {
      if (needThumb.current) void saveThumbnail(true);
    }, 900);
    return () => clearTimeout(t);
  }, [fitKey, saveThumbnail]);

  const build = useMemo(
    () =>
      createBuilder((r) => {
        if (r.ok) {
          setParts(r.parts);
          setStats(r.stats);
          setNotes(r.notes);
          setBuildId(r.buildId);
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

  // Printability checks lag the preview a little so slider drags stay smooth.
  const { overhangDeg, minWall, minRing } = print;
  useEffect(() => {
    if (!buildId) return;
    let stale = false;
    const t = setTimeout(() => {
      analyzeBuild(buildId, { overhangDeg, minWall, minRing })
        .then((a) => {
          if (a && !stale) setAnalysis(a);
        })
        .catch(() => {});
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [buildId, overhangDeg, minWall, minRing]);
  // A problem picked from the print checks (cleared by the next build).
  const [focus, setFocus] = useState<Focus | null>(null);
  useEffect(() => setFocus(null), [buildId]);

  const onPrintChange = (s: PrintSettings) => {
    setPrint(s);
    store.set('p3d:print', s);
  };

  const onChange = useCallback((key: string, value: ParamValue) => {
    setValues((v) => ({ ...v, [key]: value }));
  }, []);

  const printer = PRINTERS.find((p) => p.id === printerId) ?? PRINTERS[0];
  // Each object is placed on the bed on its own (split baseplates, multiple
  // pieces), so the bed check is per object, not for the whole layout.
  const sizes = useMemo(() => objectSizes(parts), [parts]);
  const oversized = [...sizes].filter(([, s]) => s.some((v, i) => v > printer.bed[i] + 1e-6)).map(([n]) => n);
  const overBed = oversized.length > 0;

  const activePreset = presets.find((p) => p.name === presetName);
  const presetClean =
    !!activePreset && Object.keys(values).every((k) => activePreset.values[k] === values[k]);
  const baseName = `${templateId}-${presetClean ? safeFileName(activePreset.name) : hashValues(values)}`;
  const exportStl = (only?: MeshPart) => {
    if (!parts.length) return;
    const list = only ? [only] : parts;
    downloadBlob(toBinaryStl(list), only ? `${baseName}-${safeFileName(only.name)}.stl` : `${baseName}.stl`);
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
        <PresetBar
          templateId={templateId}
          values={values}
          current={presetName}
          presets={presets}
          onPresetsChange={setPresets}
          onCurrentChange={setPresetName}
          onLoad={(p) => {
            setValues(normalizeValues(template.params, p.values));
            setPresetName(p.name);
          }}
        />
        <ParamPanel schema={template.params} values={values} onChange={onChange} />
        <PrintPanel
          parts={parts}
          analysis={analysis?.buildId === buildId ? analysis : null}
          settings={print}
          onSettingsChange={onPrintChange}
          overBed={overBed}
          printerName={printer.name}
          showMarks={showMarks}
          onShowMarksChange={setShowMarks}
          onFocus={(it) => setFocus({ center: it.center, min: it.min, max: it.max, key: Date.now() })}
        />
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
          <button type="button" className="secondary" onClick={() => void saveThumbnail(false)} disabled={!parts.length}>
            設為模板縮圖
          </button>
          <button type="button" className="secondary" onClick={() => setBatchOpen(true)}>
            批次匯出…
          </button>
          {thumbStatus && (
            <p className={`presets-msg ${thumbStatus.includes('失敗') ? 'error' : 'ok'}`} role="status">
              {thumbStatus}
            </p>
          )}
        </div>
      </aside>

      <main className="stage" ref={stageRef}>
        <Viewer
          parts={parts}
          bed={printer.bed}
          size={stats?.size ?? null}
          fitKey={fitKey}
          overBed={overBed}
          // Overlay triangle indices only line up with the build they came from.
          marks={showMarks && !capturing && analysis?.buildId === buildId ? analysis.parts : null}
          focus={capturing ? null : focus}
        />

        {error && (
          <div className="banner banner-error" role="alert">
            {error}（預覽顯示的是上一個有效結果）
          </div>
        )}
        {!error && !overBed && notes.length > 0 && (
          <div className="banner banner-info" role="status">
            {notes.join('；')}
          </div>
        )}
        {!error && overBed && (
          <div className="banner banner-warn" role="status">
            {sizes.size > 1 ? `${oversized.join('、')} ` : ''}超出 {printer.name} 的成型範圍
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

      {batchOpen && (
        <BatchDialog
          template={template}
          base={values}
          presets={presets}
          bed={printer.bed}
          printerName={printer.name}
          print={print}
          onClose={() => setBatchOpen(false)}
        />
      )}
    </div>
  );
}
