'use client';

import { recordRecent } from '@/lib/library-prefs';
import { colorKeys, sameColor, schemeOf } from '@/lib/swatches';
import ColorCompare from './ColorCompare';
import CheckWalk from './CheckWalk';
import LayoutNotes from './LayoutNotes';
import { takeImage } from '@/lib/image-handoff';
import ChangeTable from './ChangeTable';
import ReliefPreview from './ReliefPreview';
import ReliefUses from './ReliefUses';
import { useOf } from '@/lib/relief/uses';
import ComplexityPanel from './ComplexityPanel';
import ExportConfirm from './ExportConfirm';
import { worstLevel, type Note } from '@/lib/notes';
import { issueText, orderIssues, stepIssue } from '@/lib/issues';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { getTemplate } from '@/templates';
import { defaultValues, normalizeValues, type ParamValue, type Values } from '@/lib/template';
import { analyzeBuild, createBuilder, mergeParts } from '@/lib/geometry-client';
import { objectSizes, type AnalysisResult, type BuildStats, type MeshPart } from '@/lib/geometry-types';
import { normalizePrint, type PrintSettings } from '@/lib/estimate';
import { hashValues, safeFileName } from '@/lib/names';
import { downloadBlob, toBinaryStl } from '@/lib/export/stl';
import { to3mf } from '@/lib/export/threemf';
import { captureCanvas, fetchPresets, uploadThumbnail, type PresetInfo } from '@/lib/presets-client';
import { loadPrinter, PRINTERS, savePrinterId } from '@/lib/printers';
import { estimate } from '@/lib/estimate';
import { exportGate, gateTitle } from '@/lib/studio/export-gate';
import { checkWarnings, printStatus, shortPrinterName } from '@/lib/print-status';
import { useMedia, useUiPref } from '@/lib/ui-prefs';
import { DEFAULT_SHOWCASE, normalizeShowcase, type ShowcaseSettings } from '@/lib/showcase';
import { downloadPicture, ShowcaseBar } from './Showcase';
import TopBar from './TopBar';
import { ViewCube, type ViewRequest } from './ViewTools';
import type { ViewName } from '@/lib/views';
import ActionBar from './ActionBar';
import PaneTabs, { usePaneScroll, type PaneId } from './PaneTabs';
import ParamPanel from './ParamPanel';
import PresetBar from './PresetBar';
import PrintPanel from './PrintPanel';
import type { Focus } from './FocusMarker';
import BatchDialog from './BatchDialog';

/** Remarks shown by their own panel (the change table, the complexity panel), not in the banner or the notes list. */
const PANEL_CODES = new Set(['relief.change', 'relief.complexity']);

const Viewer = dynamic(() => import('./Viewer'), {
  ssr: false,
  loading: () => <div className="viewer-loading">載入 3D 預覽…</div>,
});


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
  // A picture brought from the AI page: the values from before it, until it is kept or put back.
  const [handed, setHanded] = useState<{ before: Values; use?: string } | null>(null);
  const [printerId, setPrinterId] = useState(PRINTERS[0].id);
  const [parts, setParts] = useState<MeshPart[]>([]);
  const [stats, setStats] = useState<BuildStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const trialRef = useRef<{ key: string; prev: ParamValue; value: ParamValue } | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  // The same remarks with level and field: what the status line, the check list and the batch judge by.
  const [issues, setIssues] = useState<Note[]>([]);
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
  // A build is running or queued: the parts on screen are from older values.
  const [busyFlag, setBusy] = useState(true);
  // The values the result on screen was built from; an edit marks it stale during render.
  const requested = useRef<Values | null>(null);
  const [doneFor, setDoneFor] = useState<Values | null>(null);
  const busy = busyFlag || doneFor !== values;
  const [tab, setTab] = useState<PaneId>('props');
  const [expand, setExpand] = useState<'' | 'stage' | 'panel'>('');
  const narrow = useMedia('(max-width: 767px)');
  const panes = usePaneScroll(tab);
  // Camera only: standard views, the view the camera is in, and the model's dimensions.
  const [viewReq, setViewReq] = useState<ViewRequest | null>(null);
  const [activeView, setActiveView] = useState<ViewName | null>(null);
  const [showDims, setShowDims] = useState(false);

  // Start from ?preset= if given, otherwise the last-used values in this browser.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await fetchPresets(templateId).catch(() => [] as PresetInfo[]);
      if (cancelled) return;
      setPresets(list);
      const picture = template.params.image?.type === 'image' ? takeImage(templateId) : null;
      const fromUrl = initialPreset ? list.find((p) => p.name === initialPreset) : undefined;
      if (fromUrl) {
        setValues(fromUrl.values);
        setPresetName(fromUrl.name);
      } else {
        const saved = store.get<Values>(valuesKey);
        const last = saved ? normalizeValues(template.params, saved) : defaultValues(template.params);
        if (picture) {
          const use = templateId === 'art-relief' ? useOf(picture.use) : undefined;
          setValues(normalizeValues(template.params, { ...last, ...use?.patch(last), image: picture.image }));
          setHanded({ before: last, use: use?.label });
        } else if (saved) setValues(last);
        const savedPreset = store.get<string>(presetKey);
        if (savedPreset && list.some((p) => p.name === savedPreset)) setPresetName(savedPreset);
      }
      setPrinterId(loadPrinter().printer.id);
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

  // "繼續上次" on the library page: /t/<id> restores the last values.
  useEffect(() => {
    if (loaded) recordRecent({ href: `/t/${templateId}`, title: template.name, kind: 'template' });
  }, [loaded, templateId, template.name]);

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
      createBuilder((r, more) => {
        setBusy(more);
        if (!more) setDoneFor(requested.current);
        if (r.ok) {
          setParts(r.parts);
          setStats(r.stats);
          setNotes(r.notes);
          setIssues(r.issues ?? []);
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
    setBusy(true);
    requested.current = values;
    build(templateId, values);
    // A value being tried is only previewed: what is saved keeps the value from before until 保留 is pressed.
    const t = trialRef.current;
    store.set(valuesKey, t && values[t.key] === t.value ? { ...values, [t.key]: t.prev } : values);
  }, [build, loaded, templateId, values, valuesKey]);

  // Printability checks lag the preview a little so slider drags stay smooth.
  const { overhangDeg, minWall, minRing } = print;
  useEffect(() => {
    if (!buildId) return;
    let stale = false;
    const t = setTimeout(() => {
      analyzeBuild(buildId, { overhangDeg, minWall, minRing, joined: !!template.mergeStl })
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
  // Step-by-step check: the problem being looked at; the camera from before is put back on the way out.
  const [walk, setWalk] = useState<number | null>(null);
  const [camRestore, setCamRestore] = useState(0);
  useEffect(() => {
    setFocus(null);
    setWalk(null);
  }, [buildId]);
  // Showcase: the preview dressed up for a picture. Display only; leaving puts everything back.
  const [show, setShow] = useState(false);
  const [lookPref, setLookPref] = useUiPref<ShowcaseSettings>('showcase', DEFAULT_SHOWCASE);
  const look = useMemo(() => normalizeShowcase(lookPref), [lookPref]);
  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as HTMLElement).closest('select, .more-menu, .modal')) setShow(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [show]);
  const endWalk = () => {
    setWalk(null);
    setFocus(null);
    setCamRestore((n) => n + 1);
  };

  const onPrintChange = (s: PrintSettings) => {
    setPrint(s);
    store.set('p3d:print', s);
  };

  const onChange = useCallback((key: string, value: ParamValue) => {
    setValues((v) => ({ ...v, [key]: value }));
  }, []);

  // One-click colour changes (swatches, swap, a compared scheme) can be taken back one at a time.
  const colorHist = useRef<Values[]>([]);
  const [colorUndos, setColorUndos] = useState(0);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const applyColors = useCallback((patch: Values) => {
    const cur = valuesRef.current;
    if (Object.entries(patch).every(([k, v]) => cur[k] === v)) return;
    colorHist.current = [...colorHist.current.slice(-19), cur];
    setColorUndos(colorHist.current.length);
    setValues({ ...cur, ...patch });
  }, []);
  const undoColors = useCallback(() => {
    const prev = colorHist.current.pop();
    setColorUndos(colorHist.current.length);
    if (!prev) return;
    // Only the colour scheme goes back; text and sizes edited since stay.
    setValues((v) => ({ ...v, ...schemeOf(template.params, prev) }));
  }, [template.params]);

  // A value being tried from the check list (a lighter bold): dropped when the field is changed by hand.
  const [trial, setTrial] = useState<{ key: string; prev: ParamValue; value: ParamValue } | null>(null);
  trialRef.current = trial && values[trial.key] === trial.value ? trial : null;
  useEffect(() => {
    if (trial && values[trial.key] !== trial.value) setTrial(null);
  }, [trial, values]);

  // Click a part in the preview: go to the field that sets its colour.
  const [reveal, setReveal] = useState<{ key: string; n: number } | null>(null);
  const [partMsg, setPartMsg] = useState<string | null>(null);
  const onPartClick = useCallback(
    (i: number) => {
      const part = parts[i];
      if (!part) return;
      const cur = valuesRef.current;
      const key = colorKeys(template.params, cur).find((k) => sameColor(cur[k], part.color)) ?? (template.params.palette && cur.palette !== 'custom' ? 'palette' : undefined);
      if (!key) {
        setPartMsg(`「${part.name}」的顏色是固定的，這個模板沒有對應的顏色欄位`);
        setTimeout(() => setPartMsg(null), 4000);
        return;
      }
      setPartMsg(null);
      setTab('props');
      setReveal({ key, n: Date.now() });
    },
    [parts, template.params],
  );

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
  // A layout error asks before exporting (warnings do not).
  const [confirmExport, setConfirmExport] = useState<{ format: string; run: () => void } | null>(null);
  const guarded = (format: string, run: () => void) => (issues.some((n) => n.level === 'error') ? setConfirmExport({ format, run }) : run());
  const exportStl = (only?: MeshPart) => {
    if (!parts.length) return;
    const list = only ? [only] : parts;
    if (!only && template.mergeStl && parts.length > 1) {
      // Colour bands share faces: a single-colour STL is the bands joined into one closed solid.
      const name = baseName;
      mergeParts(parts, template.name).then(
        (merged) => downloadBlob(toBinaryStl([merged]), `${name}.stl`),
        (e) => setPartMsg(`STL 合併失敗：${e instanceof Error ? e.message : String(e)}`),
      );
      return;
    }
    downloadBlob(toBinaryStl(list), only ? `${baseName}-${safeFileName(only.name)}.stl` : `${baseName}.stl`);
  };
  const export3mf = () => {
    if (!parts.length) return;
    downloadBlob(to3mf(parts), `${baseName}.3mf`);
  };

  // One rule for every export button, and one status line for the action bar.
  const gate = exportGate({ busy, error, partial: false, partCount: parts.length, steps: [], formulaErrors: [], overBed: overBed ? printer.name : null, name: () => '' });
  const analysed = !!analysis && analysis.buildId === buildId;
  const listed = useMemo(() => (analysed ? orderIssues(analysis.issues) : []), [analysed, analysis]);
  const goIssue = (i: number) => {
    const it = listed[i];
    if (!it) return;
    setWalk(i);
    setFocus({ center: it.center, min: it.min, max: it.max, key: Date.now() });
  };
  const layoutWarnings = issues.filter((n) => n.level !== 'info');
  // The change table has its own section: its rows are not repeated in the banner.
  const bannerNotes = useMemo(() => { const table = new Set(issues.filter((n) => PANEL_CODES.has(n.code)).map((n) => n.text)); return notes.filter((t) => !table.has(t)); }, [notes, issues]);
  const fieldLabels = useMemo(() => Object.fromEntries(Object.entries(template.params).map(([k, d]) => [k, d.label])), [template.params]);
  const goNote = (n: Note) => {
    if (!n.field) return;
    setTab('props');
    setReveal({ key: n.field, n: Date.now() });
    setViewReq({ kind: 'top', key: Date.now() });
    // Highlight the characters the remark is about (positions are code points; the input counts UTF-16 units).
    const range = n.range;
    if (range) {
      setTimeout(() => {
        const el = document.getElementById(`param-${n.field}`);
        if (!(el instanceof HTMLInputElement)) return;
        const units = (k: number) => [...el.value].slice(0, k).join('').length;
        el.focus();
        el.setSelectionRange(units(range[0]), units(range[1]));
      }, 200);
    }
  };
  // Merged strokes: offer a lighter bold to try; it can be kept or taken back in one step.
  const boldDef = template.params.bold;
  const boldNow = Number(values.bold);
  const merged = issues.some((n) => n.code === 'text.merged' || n.code === 'text.holes-filled');
  const lighter = Math.floor((boldNow / 2) * 20 + 1e-9) / 20;
  const offer =
    merged && boldDef && boldDef.type === 'number' && boldNow > 0 && !trial
      ? {
          label: `加粗 ${lighter.toFixed(2)} mm`,
          onTry: () => {
            trialRef.current = { key: 'bold', prev: boldNow, value: lighter };
            setTrial(trialRef.current);
            setValues((v) => ({ ...v, bold: lighter }));
          },
        }
      : null;
  const status = printStatus({
    partCount: parts.length,
    busy,
    blocked: gate.blocked,
    analysed,
    // Layout remarks that need a look count like any other warning (information does not).
    warnings: [...gate.warnings, ...layoutWarnings.map((n) => n.text), ...(analysed ? checkWarnings(analysis, print, parts.length) : [])],
  });
  const grams = parts.length ? parts.reduce((n, p) => n + estimate(p.volume, p.area, print).grams, 0) : null;
  // The baseline for 還原: the preset in use, otherwise the template's defaults.
  const baseline = activePreset ? normalizeValues(template.params, activePreset.values) : defaultValues(template.params);

  return (
    <div className="ws editor" data-tab={tab} data-expand={expand || undefined} data-show={show || undefined}>
      <TopBar
        title={template.name}
        printer={shortPrinterName(printer.name)}
        menu={
          <>
            <label className="printer">
              <span>印表機</span>
              <select
                value={printerId}
                onChange={(e) => {
                  setPrinterId(e.target.value);
                  savePrinterId(e.target.value);
                }}
              >
                {PRINTERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="menu-sep" role="separator" />
            <button type="button" role="menuitem" onClick={() => setValues(defaultValues(template.params))}>
              恢復預設值
            </button>
            <button type="button" role="menuitem" onClick={() => setBatchOpen(true)}>
              批次匯出…
            </button>
            <button type="button" role="menuitem" onClick={() => void saveThumbnail(false)} disabled={!parts.length}>
              設為模板縮圖
            </button>
            <button type="button" role="menuitem" onClick={() => exportStl()} disabled={gate.blocked.length > 0}>
              匯出 STL（單色）
            </button>
          </>
        }
      />

      <div className="side">
        <PaneTabs
          tabs={[
            { id: 'props', label: '參數' },
            { id: 'check', label: '檢查', badge: status.level === 'warn' ? String(status.items.length) : undefined },
          ]}
          active={tab}
          onChange={setTab}
          extra={
            narrow ? (
              <button type="button" className="link pane-extra stage-size" onClick={() => setExpand(expand === 'stage' ? '' : 'stage')}>
                {expand === 'stage' ? '縮小預覽' : '放大預覽'}
              </button>
            ) : undefined
          }
        />
        <aside className="pane pane-props" aria-label="參數" {...panes.register('props')}>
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
          <ParamPanel
            schema={template.params}
            values={values}
            onChange={onChange}
            onChangeMany={applyColors}
            reveal={reveal}
            afterQuick={
              <>
                {templateId === 'art-relief' && <ReliefUses values={values} onApply={(next) => setValues(normalizeValues(template.params, next))} />}
                {templateId === 'art-relief' && <ReliefPreview values={values} />}
              <ColorCompare
                templateId={templateId}
                schema={template.params}
                values={values}
                onApply={applyColors}
                getCanvas={() => stageRef.current?.querySelector('canvas')}
                onUndo={colorUndos > 0 ? undoColors : undefined}
              />
              </>
            }
            quick={template.quick}
            colorPair={template.colorPair}
            baseline={baseline}
          />
        </aside>
        <aside className="pane pane-check" aria-label="檢查" {...panes.register('check')}>
          <ChangeTable notes={issues} fileName={baseName} />
          <LayoutNotes
            notes={issues.filter((n) => !PANEL_CODES.has(n.code))}
            title={templateId === 'art-relief' ? '圖片與分層' : undefined}
            labels={fieldLabels}
            onGo={goNote}
            offer={offer}
            trial={
              trial
                ? {
                    label: `加粗 ${Number(trial.value).toFixed(2)} mm（原本 ${Number(trial.prev).toFixed(2)} mm）`,
                    onKeep: () => {
                      // Only now does the tried value become the saved one.
                      trialRef.current = null;
                      setTrial(null);
                      store.set(valuesKey, values);
                    },
                    onUndo: () => {
                      const t = trial;
                      setTrial(null);
                      setValues((v) => ({ ...v, [t.key]: t.prev }));
                    },
                  }
                : null
            }
          />
          {templateId === 'art-relief' && <ComplexityPanel templateId={templateId} schema={template.params} values={values} parts={parts} notes={issues} onApply={(patch) => setValues((v) => normalizeValues(template.params, { ...v, ...patch }))} />}
          <PrintPanel
            parts={parts}
            analysis={analysed ? analysis : null}
            settings={print}
            onSettingsChange={onPrintChange}
            overBed={overBed}
            printerName={printer.name}
            showMarks={showMarks}
            onShowMarksChange={setShowMarks}
            onFocus={(_, i) => goIssue(i)}
            walk={walk}
          />
          {parts.length > 0 && (
            <section className="parts" aria-label="零件">
              <h2>零件</h2>
              <ul>
                {parts.map((p, i) => (
                  <li key={`${p.name}-${i}`}>
                    <span className="swatch" style={{ background: p.color }} aria-hidden="true" />
                    <span className="part-name">{p.name}</span>
                    <button type="button" className="link" onClick={() => exportStl(p)} disabled={gate.blocked.length > 0}>
                      STL
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!parts.length && <p className="pane-empty">模型生成後會在這裡列出檢查結果。</p>}
        </aside>
      </div>

      <main className="stage" ref={stageRef}>
        <Viewer
          parts={parts}
          bed={printer.bed}
          size={stats?.size ?? null}
          fitKey={fitKey}
          overBed={overBed}
          // Overlay triangle indices only line up with the build they came from.
          marks={(showMarks || walk !== null) && !capturing && analysed ? analysis.parts : null}
          camHold={walk !== null}
          camRestore={camRestore}
          focus={capturing ? null : focus}
          view={viewReq}
          onView={setActiveView}
          showDims={showDims && !capturing}
          onPartClick={show ? undefined : onPartClick}
          show={show ? look : null}
        />
        <div className="stage-top">
          {show && (
            <ShowcaseBar
              settings={look}
              onChange={setLookPref}
              onExit={() => setShow(false)}
              onPicture={() => {
                const canvas = stageRef.current?.querySelector('canvas');
                if (canvas) void downloadPicture(canvas, template.name).catch((e) => setError((e as Error).message));
              }}
            />
          )}
          {walk !== null && listed[walk] && (
            <CheckWalk
              at={walk}
              total={listed.length}
              part={parts[listed[walk].part]?.name ?? '?'}
              text={issueText(listed[walk], parts.map((p) => p.name))}
              kind={listed[walk].kind}
              onPrev={() => goIssue(stepIssue(walk, -1, listed.length))}
              onNext={() => goIssue(stepIssue(walk, 1, listed.length))}
              onBack={endWalk}
            />
          )}
          {handed && (
            <div className="banner banner-info handed" role="status">
              已帶入 AI 圖片{handed.use ? `，並套用「${handed.use}」的尺寸和外形` : ''}，其他設定沿用上次的。
              <button type="button" className="link" onClick={() => { setValues(handed.before); setHanded(null); }}>
                {handed.before.image ? '換回原本的圖片' : '不用這張圖片'}
              </button>
              <button type="button" className="link" onClick={() => setHanded(null)}>
                保留
              </button>
            </div>
          )}
          {partMsg && (
            <div className="banner banner-info part-msg" role="status">
              {partMsg}
            </div>
          )}
          {error && (
            <div className="banner banner-error" role="alert">
              {error}（預覽顯示的是上一個有效結果）
            </div>
          )}
          {!error && !overBed && bannerNotes.length > 0 && (
            <div className={`banner ${layoutWarnings.length ? 'banner-warn' : 'banner-info'} model-notes`} role="status" data-level={worstLevel(issues) ?? 'info'}>
              {bannerNotes.join('；')}
            </div>
          )}
          {!error && overBed && (
            <div className="banner banner-warn" role="status">
              {sizes.size > 1 ? `${oversized.join('、')} ` : ''}超出 {printer.name} 的成型範圍
            </div>
          )}
          {thumbStatus && (
            <div className={`banner ${thumbStatus.includes('失敗') ? 'banner-error' : 'banner-info'}`} role="status">
              {thumbStatus}
            </div>
          )}
        </div>
        <ViewCube active={activeView} onView={(v) => setViewReq({ kind: v, key: Date.now() })} onHome={() => setFitKey((k) => k + 1)} dims={showDims} onDims={show ? undefined : setShowDims} onShow={show ? undefined : () => { setWalk(null); setFocus(null); setShow(true); }} />
      </main>

      <ActionBar
        status={status}
        onStatus={() => setTab('check')}
        onCheck={() => setTab('check')}
        stats={stats}
        grams={grams}
        objects={sizes.size}
        parts={parts.length}
        blockedTitle={gateTitle(gate)}
        blockedWhy={gate.blocked[0] ?? null}
        exportDisabled={gate.blocked.length > 0}
        onStl={() => guarded('STL', () => exportStl())}
        on3mf={() => guarded('3MF', export3mf)}
      />

      {confirmExport && (
        <ExportConfirm
          format={confirmExport.format}
          reasons={issues.filter((n) => n.level === 'error').map((n) => `${n.field && fieldLabels[n.field] ? `${fieldLabels[n.field]}：` : ''}${n.text}`)}
          onBack={() => setConfirmExport(null)}
          onExport={() => {
            const run = confirmExport.run;
            setConfirmExport(null);
            run();
          }}
        />
      )}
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
