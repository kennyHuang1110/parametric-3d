'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import * as THREE from 'three';
import { templates, getTemplate } from '@/templates';
import { normalizeValues } from '@/lib/template';
import { analyzeBuild, bandParts, createSceneBuilder } from '@/lib/geometry-client';
import type { AnalysisResult, BuildStats, SceneMesh, ScenePart } from '@/lib/geometry-types';
import type { StepNote } from '@/lib/studio/build';
import { normalizePrint, type PrintSettings } from '@/lib/estimate';
import { safeFileName } from '@/lib/names';
import { downloadBlob, toBinaryStl } from '@/lib/export/stl';
import { to3mf } from '@/lib/export/threemf';
import { tplSchema, useStudio } from '@/lib/studio/store';
import { applyFormulas, unbindMoved, type FormulaError } from '@/lib/studio/formulas';
import type { Vars } from '@/lib/expr';
import VarsPanel from './VarsPanel';
import { measureDetail, measureText, type Section } from '@/lib/studio/section';
import { normalizeProject, OP_LABELS, SHAPE_LABELS, type Body, type Op, type ShapeKind, type Vec3 } from '@/lib/studio/types';
import { rectLoop } from '@/lib/studio/sketch';
import SketchEditor from './SketchEditor';
import RegionPicker from './RegionPicker';
import {
  COPY_SCHEMA,
  FINISH_SCHEMA,
  finishValues,
  withFinishValue,
  copyValues,
  PLACE_SCHEMA,
  placeValues,
  SHAPE_SCHEMAS,
  shapeValues,
  withCopyValue,
  withPlaceValue,
  withShapeValue,
} from '@/lib/studio/schemas';
import { loadPrinter, PRINTERS, printerById, savePrinterId, type Printer } from '@/lib/printers';
import ParamPanel, { type Formulas } from '../ParamPanel';
import PrintPanel from '../PrintPanel';
import ColorPanel from './ColorPanel';
import { bundleProject, unpackAssets } from '@/lib/studio/bundle';
import StudioBatchDialog from './StudioBatchDialog';
import { colorBands, layerFrom } from '@/lib/studio/colors';
import type { Focus } from '../FocusMarker';

const StudioViewer = dynamic(() => import('./StudioViewer'), {
  ssr: false,
  loading: () => <div className="viewer-loading">載入 3D 預覽…</div>,
});


const ADDABLE: ShapeKind[] = ['box', 'cylinder', 'cone', 'sphere', 'torus', 'text', 'sketch', 'mesh', 'image'];
// Templates that make sense as a building block (mesh-prep has its own file field).
const TEMPLATE_CHOICES = templates.filter((t) => t.id !== 'mesh-prep');

export default function Studio() {
  const s = useStudio();
  const { project, selected } = s;
  const body = project.bodies.find((b) => b.id === selected) ?? null;
  // Variables' values and any formula that doesn't work (the fields keep their last good value).
  const formulaInfo = useMemo(() => applyFormulas(project, tplSchema), [project]);
  const varErrors = useMemo(() => Object.fromEntries(formulaInfo.errors.filter((e) => e.bodyId === null).map((e) => [e.key, e.msg])), [formulaInfo]);

  const [parts, setParts] = useState<ScenePart[]>([]);
  const [tools, setTools] = useState<SceneMesh[]>([]);
  const [local, setLocal] = useState<SceneMesh[]>([]);
  const [stats, setStats] = useState<BuildStats | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [steps, setSteps] = useState<StepNote[]>([]);
  /** Preview only the timeline up to (and including) this body. */
  const [upTo, setUpTo] = useState<string | null>(null);
  const upToIx = upTo ? project.bodies.findIndex((b) => b.id === upTo) : -1;
  const partial = upToIx >= 0 && upToIx < project.bodies.length - 1;
  const [error, setError] = useState<string | null>(null);
  const [buildId, setBuildId] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [showMarks, setShowMarks] = useState(true);
  const [sketching, setSketching] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [refOutline, setRefOutline] = useState<[number, number][][]>([]);
  const [section, setSection] = useState<Section>({ on: false, axis: 'y', pos: 0, flip: false });
  const [measuring, setMeasuring] = useState(false);
  const [measurePts, setMeasurePts] = useState<Vec3[]>([]);
  const measuringRef = useRef(false);
  measuringRef.current = measuring;
  const sketchingRef = useRef(false);
  sketchingRef.current = !!sketching || picking;
  const sketchBody = project.bodies.find((b) => b.id === sketching && b.shape.kind === 'sketch') ?? null;
  const [print, setPrint] = useState<PrintSettings>(() => normalizePrint(readJson('p3d:print') ?? {}));
  // The printer picked on any page (template editor or here); the bed, the checks and the batch all use it.
  const [printer, setPrinter] = useState<Printer>(() => loadPrinter().printer);
  useEffect(() => {
    const { note } = loadPrinter();
    if (note) setFileMsg(note);
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileMsg, setFileMsg] = useState<string | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  useEffect(() => {
    if (!fileMsg) return;
    const t = setTimeout(() => setFileMsg(null), 6000);
    return () => clearTimeout(t);
  }, [fileMsg]);

  const build = useMemo(
    () =>
      createSceneBuilder((r) => {
        setBusy(false);
        if (r.ok) {
          setParts(r.parts);
          setTools(r.tools);
          setLocal(r.local);
          setStats(r.stats);
          setNotes(r.notes);
          setSteps(r.steps);
          setRefOutline(r.ref);
          setBuildId(r.buildId);
          setError(null);
        } else setError(r.error);
      }),
    [],
  );
  useEffect(() => {
    setBusy(true);
    build(partial ? { ...project, bodies: project.bodies.slice(0, upToIx + 1) } : project, sketching);
  }, [project, build, sketching, partial, upToIx]);
  // The step previewed up to was deleted: show everything again.
  useEffect(() => {
    if (upTo && upToIx < 0) setUpTo(null);
  }, [upTo, upToIx]);
  /** Each body's problems: formulas that don't work, then what the build found. */
  const stepNotes = useMemo(() => {
    const m = new Map<string, StepNote[]>();
    const push = (n: StepNote) => m.set(n.bodyId, [...(m.get(n.bodyId) ?? []), n]);
    for (const e of formulaInfo.errors) if (e.bodyId) push({ bodyId: e.bodyId, level: 'error', msg: `公式：${e.msg}` });
    for (const n of steps) push(n);
    return m;
  }, [formulaInfo, steps]);

  // Model extent per axis, for the section slider.
  const extent = useMemo(() => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of parts)
      for (let i = 0; i < p.positions.length; i += 3)
        for (let k = 0; k < 3; k++) {
          const v = p.positions[i + k];
          if (v < lo[k]) lo[k] = v;
          if (v > hi[k]) hi[k] = v;
        }
    return lo.map((v, k) => (Number.isFinite(v) ? [Math.floor(v * 10) / 10, Math.ceil(hi[k] * 10) / 10] : [-50, 50])) as [number, number][];
  }, [parts]);
  const axisIx = { x: 0, y: 1, z: 2 }[section.axis];
  const middle = (axis: Section['axis']) => {
    const [a, b] = extent[{ x: 0, y: 1, z: 2 }[axis]];
    return Math.round(((a + b) / 2) * 10) / 10;
  };

  // The sketched body was deleted (or undone away): close the editor.
  useEffect(() => {
    if (sketching && !sketchBody) setSketching(null);
  }, [sketching, sketchBody]);
  // The 3D view narrows while sketching: frame the model again.
  const isSketching = !!sketchBody;
  useEffect(() => {
    // After the canvas has resized to its new width.
    const t = setTimeout(() => setFitKey((n) => n + 1), 150);
    return () => clearTimeout(t);
  }, [isSketching]);

  useEffect(() => {
    if (!buildId || !parts.length) return;
    let stale = false;
    const t = setTimeout(() => {
      analyzeBuild(buildId, { overhangDeg: print.overhangDeg, minWall: print.minWall, minRing: print.minRing })
        .then((a) => !stale && a && setAnalysis(a))
        .catch(() => {});
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [buildId, parts.length, print.overhangDeg, print.minWall, print.minRing]);
  // A problem picked from the print checks (cleared by the next build).
  const [focus, setFocus] = useState<Focus | null>(null);
  useEffect(() => setFocus(null), [buildId]);

  // Keyboard: W/E/R gizmo, Delete, Ctrl+Z/Y, Ctrl+D, Esc, F.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      const st = useStudio.getState();
      const k = e.key.toLowerCase();
      if (k === 'escape' && !sketchingRef.current) setPicking(false);
      if (k === 'escape' && measuringRef.current && !sketchingRef.current) {
        // First Esc clears the points, the next one leaves measuring.
        setMeasurePts((p) => {
          if (!p.length) setMeasuring(false);
          return [];
        });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        st.redo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'd') {
        e.preventDefault();
        if (st.selected) st.duplicate(st.selected);
      } else if (e.ctrlKey || e.metaKey || e.altKey) return;
      // The sketch editor has its own keys (Delete removes a point, Esc closes).
      else if (sketchingRef.current) {
        if (k === 'escape') setPicking(false);
        return;
      }
      else if (k === 'w') st.setMode('translate');
      else if (k === 'e') st.setMode('rotate');
      else if (k === 'r') st.setMode('scale');
      else if (k === 'f') setFitKey((n) => n + 1);
      else if (k === 'escape') st.select(null);
      else if ((k === 'delete' || k === 'backspace') && st.selected) st.remove(st.selected);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const overBed = !!stats && stats.size.some((v, i) => v > printer.bed[i] + 1e-6);
  const plan = project.colors;
  const bands = useMemo(() => (plan?.mode === 'height' && plan.changes.length ? colorBands(plan) : null), [plan]);
  const bandLayers = useMemo(() => (bands && plan ? bands.map((b) => (Number.isFinite(b.z0) ? layerFrom(plan, b.z0) : 1)) : []), [bands, plan]);
  const export3mf = async () => {
    try {
      const out = bands && plan ? await bandParts(parts, plan) : parts;
      downloadBlob(to3mf(out), `${safeFileName(stamp())}.3mf`);
    } catch (e) {
      setError(`匯出失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const stamp = () => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `自由設計-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  };

  /** Drop the body so its lowest point (pattern copies included) touches the bed. */
  const dropToBed = (b: Body) => {
    const shape = local.find((l) => l.bodyId === b.id);
    // Mirrored across the XY plane it is symmetric about z = 0: no height puts it all above the bed.
    if (!shape || b.mirror === 'z') return;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...b.pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler((b.rot[0] * Math.PI) / 180, (b.rot[1] * Math.PI) / 180, (b.rot[2] * Math.PI) / 180, 'ZYX')),
      new THREE.Vector3(...b.scale),
    );
    let minZ = Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < shape.positions.length; i += 3) {
      v.set(shape.positions[i], shape.positions[i + 1], shape.positions[i + 2]).applyMatrix4(m);
      minZ = Math.min(minZ, v.z);
    }
    // A linear pattern stepping down puts its last copy lowest (circular copies turn about Z: same height).
    const p = b.pattern;
    if (p.kind === 'linear') minZ += Math.min(0, p.step[2] * (Math.max(1, Math.round(p.n)) - 1));
    if (Number.isFinite(minZ)) {
      const pos: Vec3 = [b.pos[0], b.pos[1], Math.round((b.pos[2] - minZ) * 1000) / 1000];
      s.update(b.id, { pos, exprs: unbindMoved(b, { pos }) });
    }
  };

  const addSketch = () => {
    s.add('sketch');
    setPicking(false);
    setSketching(useStudio.getState().selected);
  };
  /** A face was clicked: a new sketch lies on it, its +Z along the face normal. */
  const sketchOnFace = (point: Vec3, normal: Vec3) => {
    setPicking(false);
    const r = (x: number, k = 100) => Math.round(x * k) / k;
    s.add('sketch', {
      name: `面上草圖 ${project.bodies.filter((b) => b.shape.kind === 'sketch').length + 1}`,
      pos: [r(point[0]), r(point[1]), r(point[2])],
      rot: faceRotation(normal),
      shape: { kind: 'sketch', loops: [rectLoop(20, 20)], dims: [], mode: 'extrude', h: 5, dir: 'up', taper: 100, twist: 0, angle: 360 },
    });
    setSketching(useStudio.getState().selected);
  };

  /** Saved with its imported model files packed in, so it opens on another computer. */
  const exportProject = async () => {
    const { file, missing, count } = await bundleProject(project);
    downloadBlob(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }), `${stamp()}.p3d.json`);
    setFileMsg(
      missing.length
        ? `已存檔，但這個瀏覽器裡沒有「${missing.join('、')}」，那些模型沒有一起存`
        : count
          ? `已存檔（含 ${count} 個模型檔；圖片本來就在專案裡）`
          : '已存檔',
    );
  };
  const importProject = async (file: File | undefined) => {
    if (!file) return;
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      return setError('看不懂這個專案檔');
    }
    const p = normalizeProject(raw);
    if (!p) return setError('看不懂這個專案檔');
    // Models packed in the file go into this browser before the first build looks for them.
    const { stored, bad } = await unpackAssets(raw);
    s.load(p);
    setFitKey((n) => n + 1);
    setFileMsg(bad.length ? `有 ${bad.length} 個模型檔損毀：${bad.join('、')}` : stored ? `已開啟，還原 ${stored} 個模型檔` : '已開啟');
  };

  return (
    <div className={`editor studio${sketchBody ? ' sketching' : ''}`}>
      <header className="topbar">
        <Link href="/" className="back">
          ← 模板庫
        </Link>
        <h1>自由設計</h1>
        <label className="printer">
          <span>印表機</span>
          <select
            value={printer.id}
            onChange={(e) => {
              const next = printerById(e.target.value);
              if (!next) return;
              setPrinter(next);
              savePrinterId(next.id);
            }}
          >
            {PRINTERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="studio-top-actions">
          <button type="button" className="secondary" onClick={s.undo} disabled={!s.past.length} title="Ctrl+Z">
            復原
          </button>
          <button type="button" className="secondary" onClick={s.redo} disabled={!s.future.length} title="Ctrl+Y">
            重做
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!project.bodies.length || confirm('清空目前的設計？（可以按復原找回來）')) s.load({ version: 1, bodies: [] });
            }}
          >
            新設計
          </button>
          <button type="button" className="secondary" onClick={() => fileRef.current?.click()}>
            開啟專案…
          </button>
          {fileMsg && (
            <span className="muted file-msg" role="status">
              {fileMsg}
            </span>
          )}
          <button type="button" className="secondary" onClick={() => void exportProject()} disabled={!project.bodies.length}>
            存成專案檔
          </button>
          <button type="button" className="secondary" onClick={() => setBatchOpen(true)} disabled={!project.bodies.length} title="用 CSV 換名字、換變數，一次產生很多個">
            批次客製…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              void importProject(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      <aside className="sidebar">
        <section className="studio-add">
          <h2>新增</h2>
          <div className="studio-add-grid">
            {ADDABLE.map((k) => (
              <button key={k} type="button" className="secondary" onClick={() => (k === 'sketch' ? addSketch() : s.add(k))}>
                {SHAPE_LABELS[k]}
              </button>
            ))}
          </div>
          <select
            value=""
            aria-label="加入模板"
            onChange={(e) => {
              const t = getTemplate(e.target.value);
              if (t) s.add('template', { name: t.name, shape: { kind: 'template', templateId: t.id, values: {} } });
            }}
          >
            <option value="">加入模板…</option>
            {TEMPLATE_CHOICES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </section>

        <VarsPanel vars={formulaInfo.vars} errors={varErrors} />

        <section className="studio-tree">
          <h2>時間軸（由上往下套用）</h2>
          {project.bodies.length === 0 && <p className="muted">還沒有東西。從上面新增一個形狀開始。</p>}
          <ol>
            {project.bodies.map((b, i) => {
              const bad = stepNotes.get(b.id) ?? [];
              const level = bad.some((n) => n.level === 'error') ? 'error' : bad.length ? 'warn' : '';
              const after = partial && i > upToIx;
              return (
              <li key={b.id} className={`${b.id === selected ? 'active' : ''}${b.hidden ? ' hidden-body' : ''}${after ? ' after-step' : ''}`} data-status={level || 'ok'}>
                <button type="button" className="tree-main" onClick={() => s.select(b.id)}>
                  <span className={`op op-${b.op}`}>{OP_LABELS[b.op]}</span>
                  <span className="swatch" style={{ background: b.op === 'add' ? b.color : 'transparent' }} />
                  <span className="tree-name">{b.name}</span>
                  {level && (
                    <span className={`step-flag step-${level}`} title={bad.map((n) => n.msg).join('\n')} aria-label={level === 'error' ? '錯誤' : '注意'}>
                      {level === 'error' ? '✕' : '!'}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className={`link${upTo === b.id && partial ? ' on' : ''}`}
                  title={upTo === b.id && partial ? '顯示全部步驟' : '只預覽到這一步（後面的先不套用）'}
                  aria-label={`預覽到「${b.name}」`}
                  disabled={i === project.bodies.length - 1 && !partial}
                  onClick={() => setUpTo(upTo === b.id && partial ? null : b.id)}
                >
                  到此
                </button>
                <button type="button" className="link" title={b.hidden ? '顯示' : '隱藏（暫時不套用）'} onClick={() => s.update(b.id, { hidden: !b.hidden })}>
                  {b.hidden ? '顯示' : '隱藏'}
                </button>
                <button type="button" className="link" title="往前" disabled={i === 0} onClick={() => s.reorder(b.id, -1)}>
                  ↑
                </button>
                <button type="button" className="link" title="往後" disabled={i === project.bodies.length - 1} onClick={() => s.reorder(b.id, 1)}>
                  ↓
                </button>
                {bad.length > 0 && (
                  <ul className="step-notes">
                    {bad.map((n, k) => (
                      <li key={k} className={`step-${n.level}`}>
                        {n.msg}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
              );
            })}
          </ol>
        </section>

        {body && <Inspector key={body.id} body={body} vars={formulaInfo.vars} errors={formulaInfo.errors} onDrop={() => dropToBed(body)} onSketch={() => setSketching(body.id)} />}

        {parts.length > 0 && <ColorPanel plan={plan} parts={parts} onChange={(c) => s.commit({ ...useStudio.getState().project, colors: c }, 'colors')} />}

        <PrintPanel
          parts={parts}
          analysis={analysis?.buildId === buildId ? analysis : null}
          settings={print}
          onSettingsChange={(p) => {
            setPrint(p);
            writeJson('p3d:print', p);
          }}
          overBed={overBed}
          printerName={printer.name}
          showMarks={showMarks}
          onShowMarksChange={setShowMarks}
          onFocus={(it) => {
            setFocus({ center: it.center, min: it.min, max: it.max, key: Date.now() });
            const id = parts[it.part]?.bodyId;
            if (id) s.select(id);
          }}
        />
      </aside>

      <main className="stage">
        <div className="studio-view">
          <StudioViewer
            parts={parts}
            tools={tools}
            local={local}
            bodies={project.bodies}
            selected={selected}
            onSelect={s.select}
            onPlace={(id, place) => {
              const b = useStudio.getState().project.bodies.find((x) => x.id === id);
              if (b) s.update(id, { ...place, exprs: unbindMoved(b, place) });
            }}
            mode={s.mode}
            snap={s.snap}
            bed={printer.bed}
            overBed={overBed}
            fitKey={fitKey}
            marks={showMarks && analysis?.buildId === buildId ? analysis.parts : null}
            picking={picking}
            onPickFace={sketchOnFace}
            onPickCancel={() => setPicking(false)}
            section={section}
            measuring={measuring}
            measurePts={measurePts}
            onMeasurePt={(p) => setMeasurePts((old) => (old.length >= 2 ? [p] : [...old, p]))}
            focus={focus}
            bands={bands}
            bandLayers={bandLayers}
          />
        </div>

        {sketchBody && sketchBody.shape.kind === 'sketch' && (
          <SketchEditor
            key={sketchBody.id}
            name={sketchBody.name}
            sketch={sketchBody.shape}
            refs={refOutline}
            revolve={sketchBody.shape.mode === 'revolve'}
            vars={formulaInfo.vars}
            onChange={({ loops, dims }, key) => {
              const b = useStudio.getState().project.bodies.find((x) => x.id === sketchBody.id);
              if (b?.shape.kind === 'sketch') s.update(b.id, { shape: { ...b.shape, loops, dims } }, key && `sketch:${key}`);
            }}
            onClose={() => setSketching(null)}
          />
        )}

        <div className="gizmo-bar" role="toolbar" aria-label="操作模式">
          {(
            [
              ['translate', '移動', 'W'],
              ['rotate', '旋轉', 'E'],
              ['scale', '縮放', 'R'],
            ] as const
          ).map(([m, label, key]) => (
            <button key={m} type="button" className={s.mode === m ? 'on' : 'secondary'} onClick={() => s.setMode(m)} title={key}>
              {label}
            </button>
          ))}
          <label className="field-check">
            <input type="checkbox" checked={s.snap} onChange={(e) => s.setSnap(e.target.checked)} />
            <span>對齊（1 mm／15°）</span>
          </label>
          <button
            type="button"
            className={picking ? 'on' : 'secondary'}
            disabled={!parts.length || !!sketching || measuring}
            onClick={() => setPicking((v) => !v)}
            title="點模型上的一個平面，在那個面上畫草圖"
          >
            在面上畫草圖
          </button>
          {picking && <span className="pick-hint">點模型上的一個平面…（Esc 取消）</span>}
          <button type="button" className="secondary" onClick={() => setFitKey((n) => n + 1)} title="F">
            看全部
          </button>
          <button
            type="button"
            className={section.on ? 'on' : 'secondary'}
            disabled={!parts.length}
            onClick={() => setSection((v) => ({ ...v, on: !v.on, pos: v.on ? v.pos : middle(v.axis) }))}
            title="用一個平面把模型切開，看裡面的壁厚、孔的位置"
          >
            剖面
          </button>
          <button
            type="button"
            className={measuring ? 'on' : 'secondary'}
            disabled={!parts.length || picking}
            onClick={() => {
              setMeasuring((v) => !v);
              setMeasurePts([]);
            }}
            title="點模型上的兩個點量距離（靠近角點會吸附）"
          >
            量測
          </button>
          {section.on && (
            <span className="section-bar">
              <select aria-label="剖面方向" value={section.axis} onChange={(e) => { const axis = e.target.value as Section['axis']; setSection((v) => ({ ...v, axis, pos: middle(axis) })); }}>
                <option value="x">X（左右切）</option>
                <option value="y">Y（前後切）</option>
                <option value="z">Z（上下切）</option>
              </select>
              <input
                type="range"
                aria-label="剖面位置"
                min={extent[axisIx][0]}
                max={extent[axisIx][1]}
                step={0.1}
                value={Math.min(extent[axisIx][1], Math.max(extent[axisIx][0], section.pos))}
                onChange={(e) => setSection((v) => ({ ...v, pos: Number(e.target.value) }))}
              />
              <input
                type="number"
                className="section-pos"
                aria-label="剖面位置數值"
                step={0.1}
                value={section.pos}
                onChange={(e) => Number.isFinite(e.target.valueAsNumber) && setSection((v) => ({ ...v, pos: e.target.valueAsNumber }))}
              />
              <span className="unit">mm</span>
              <button type="button" className="secondary" onClick={() => setSection((v) => ({ ...v, flip: !v.flip }))} title="改看另一半">
                換另一半
              </button>
            </span>
          )}
          {measuring && (
            <span className="measure-out" role="status" data-pts={JSON.stringify(measurePts)}>
              {measurePts.length < 2
                ? measurePts.length
                  ? '再點第二個點…'
                  : '點模型上的第一個點…（Esc 清除）'
                : `${measureText(measurePts[0], measurePts[1])}（${measureDetail(measurePts[0], measurePts[1])}）`}
            </span>
          )}
          {busy && <span className="muted">計算中…</span>}
        </div>

        {partial && (
          <div className="banner banner-info banner-step" role="status">
            只預覽到第 {upToIx + 1} 步「{project.bodies[upToIx].name}」，後面 {project.bodies.length - upToIx - 1} 步先不套用（匯出也停用）
            <button type="button" className="link" onClick={() => setUpTo(null)}>
              顯示全部
            </button>
          </div>
        )}
        {error ? (
          <div className="banner banner-error" role="alert">
            {error}（預覽顯示的是上一個有效結果）
          </div>
        ) : notes.length > 0 ? (
          <div className="banner banner-warn" role="status">
            {notes.join('；')}
          </div>
        ) : overBed ? (
          <div className="banner banner-warn" role="status">
            超出 {printer.name} 的成型範圍
          </div>
        ) : null}

        <div className="hud">
          {stats && parts.length ? (
            <dl>
              <div>
                <dt>尺寸</dt>
                <dd>{stats.size.map((v) => v.toFixed(1)).join(' × ')} mm</dd>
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
            <span />
          )}
          <div className="hud-actions">
            <button type="button" className="secondary" onClick={() => downloadBlob(toBinaryStl(parts), `${safeFileName(stamp())}.stl`)} disabled={!parts.length || !!error || partial}>
              匯出 STL
            </button>
            <button type="button" onClick={() => void export3mf()} disabled={!parts.length || !!error || partial}>
              匯出 3MF
            </button>
          </div>
        </div>
      </main>
      {batchOpen && <StudioBatchDialog project={project} bed={printer.bed} printerName={printer.name} onClose={() => setBatchOpen(false)} />}
    </div>
  );
}

/** exprs with one field bound to a formula, or unbound (null). */
function withExpr(exprs: Body['exprs'], key: string, expr: string | null): Body['exprs'] {
  const next = { ...(exprs ?? {}) };
  if (expr === null) delete next[key];
  else next[key] = expr;
  return Object.keys(next).length ? next : undefined;
}

function Inspector({ body, vars, errors, onDrop, onSketch }: { body: Body; vars: Vars; errors: FormulaError[]; onDrop: () => void; onSketch: () => void }) {
  const s = useStudio();
  const id = body.id;
  const shape = body.shape;
  /** Formula support for one section of fields ("shape", "place", …). */
  const fx = (section: string): Formulas => ({
    vars,
    get: (k) => body.exprs?.[`${section}:${k}`],
    set: (k, e) => s.update(id, { exprs: withExpr(body.exprs, `${section}:${k}`, e) }, `fx:${section}:${k}`),
    error: (k) => errors.find((x) => x.bodyId === id && x.key === `${section}:${k}`)?.msg,
  });
  /** A value typed or dragged by hand replaces the field's formula. */
  const manual = (section: string, k: string, patch: Partial<Body>): Partial<Body> =>
    body.exprs?.[`${section}:${k}`] !== undefined ? { ...patch, exprs: withExpr(body.exprs, `${section}:${k}`, null) } : patch;
  const sketchErr = errors.filter((x) => x.bodyId === id && x.key === 'sketch');
  const tpl = shape.kind === 'template' ? getTemplate(shape.templateId) : undefined;

  return (
    <section className="studio-inspector">
      <h2>{SHAPE_LABELS[shape.kind]}</h2>
      <div className="field">
        <label htmlFor="body-name">名稱</label>
        <input id="body-name" type="text" value={body.name} onChange={(e) => s.update(id, { name: e.target.value }, 'name')} />
      </div>
      <div className="field">
        <span className="label">方式</span>
        <div className="segmented" role="group" aria-label="方式">
          {(Object.keys(OP_LABELS) as Op[]).map((op) => (
            <button key={op} type="button" className={body.op === op ? 'on' : 'secondary'} onClick={() => s.update(id, { op })}>
              {op === 'add' ? '加上' : op === 'cut' ? '挖掉' : '只留交集'}
            </button>
          ))}
        </div>
        <small className="help">挖掉、交集只影響時間軸上排在它前面的物件。</small>
      </div>
      {body.op === 'add' && (
        <div className="field field-color">
          <label htmlFor="body-color">顏色</label>
          <input id="body-color" type="color" value={body.color} onChange={(e) => s.update(id, { color: e.target.value }, 'color')} />
        </div>
      )}

      {shape.kind === 'template' ? (
        <>
          <div className="field">
            <label htmlFor="body-tpl">模板</label>
            <select
              id="body-tpl"
              value={shape.templateId}
              onChange={(e) => s.update(id, { shape: { kind: 'template', templateId: e.target.value, values: {} } })}
            >
              {TEMPLATE_CHOICES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          {tpl && (
            <ParamPanel
              idPrefix="tpl-"
              schema={tpl.params}
              values={normalizeValues(tpl.params, shape.values)}
              formulas={fx('tpl')}
              onChange={(k, v) => s.update(id, manual('tpl', k, { shape: { ...shape, values: { ...normalizeValues(tpl.params, shape.values), [k]: v } } }), `tpl:${k}`)}
            />
          )}
        </>
      ) : (
        <>
          {shape.kind === 'sketch' && (
            <div className="field">
              <button type="button" onClick={onSketch}>
                編輯草圖（{shape.loops.length} 個輪廓）
              </button>
              {sketchErr.map((e, i) => (
                <small key={i} className="help error-text">
                  {e.msg}
                </small>
              ))}
            </div>
          )}
          <ParamPanel
            idPrefix="shape-"
            schema={SHAPE_SCHEMAS[shape.kind]}
            values={shapeValues(shape)}
            formulas={fx('shape')}
            onChange={(k, v) => {
              let next = withShapeValue(shape, k, v);
              // Picks are points in the old picture: a new picture starts fresh.
              if (next.kind === 'image' && k === 'src') next = { ...next, regions: [] };
              s.update(id, manual('shape', k, { shape: next }), `shape:${k}`);
            }}
          />
          {shape.kind === 'image' && (
            <RegionPicker shape={shape} color={body.color} onChange={(regions) => s.update(id, { shape: { ...shape, regions } })} />
          )}
        </>
      )}

      <fieldset className="param-group">
        <legend>位置（mm）、角度、縮放</legend>
        <ParamPanel
          idPrefix="place-"
          schema={PLACE_SCHEMA}
          values={placeValues(body)}
          formulas={fx('place')}
          onChange={(k, v) => s.update(id, manual('place', k, withPlaceValue(body, k, Number(v))), `place:${k}`)}
        />
      </fieldset>
      {shape.kind !== 'mesh' && shape.kind !== 'template' && shape.kind !== 'image' && (
        <fieldset className="param-group">
          <legend>抽殼與邊緣</legend>
          <ParamPanel idPrefix="finish-" schema={FINISH_SCHEMA} values={finishValues(body)} formulas={fx('finish')} onChange={(k, v) => s.update(id, manual('finish', k, withFinishValue(body, k, v)), `finish:${k}`)} />
        </fieldset>
      )}
      <ParamPanel idPrefix="copy-" schema={COPY_SCHEMA} values={copyValues(body)} formulas={fx('copy')} onChange={(k, v) => s.update(id, manual('copy', k, withCopyValue(body, k, v)), `copy:${k}`)} />

      <div className="sidebar-actions">
        <button
          type="button"
          className="secondary"
          onClick={onDrop}
          disabled={body.mirror === 'z'}
          title={body.mirror === 'z' ? '對 XY 平面（上下）鏡射時，物件和鏡像以 Z = 0 上下對稱，沒辦法整個放到床上' : '讓最低點（含陣列複製出來的）剛好碰到床面'}
        >
          放到床上
        </button>
        <button type="button" className="secondary" onClick={() => s.duplicate(id)} title="Ctrl+D">
          複製
        </button>
        <button type="button" className="link danger" onClick={() => s.remove(id)} title="Delete">
          刪除
        </button>
      </div>
    </section>
  );
}

/** Rotation (X, Y, Z degrees) putting a sketch's +Z along a face normal, its +Y as close to up as it gets. */
function faceRotation(normal: Vec3): Vec3 {
  const z = new THREE.Vector3(...normal.map((c) => Math.round(c * 1e5) / 1e5)).normalize();
  let x: THREE.Vector3, y: THREE.Vector3;
  if (Math.abs(z.z) > 0.999) {
    x = new THREE.Vector3(1, 0, 0);
    y = z.clone().cross(x).normalize();
  } else {
    const up = new THREE.Vector3(0, 0, 1);
    y = up.sub(z.clone().multiplyScalar(z.z)).normalize();
    x = y.clone().cross(z).normalize();
  }
  const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z), 'ZYX');
  const d = (r: number) => Math.round((r * 180) / Math.PI * 100) / 100 || 0;
  return [d(e.x), d(e.y), d(e.z)];
}

function readJson<T>(key: string): T | null {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(key) : null;
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}
