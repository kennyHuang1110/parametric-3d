'use client';

import { SWEEP_DEFAULTS } from '@/lib/studio/types';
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
import { newId, normalizeProject, OP_LABELS, SHAPE_LABELS, type Body, type Op, type Project, type ShapeKind, type Vec3 } from '@/lib/studio/types';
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
import { exportGate, gateTitle } from '@/lib/studio/export-gate';
import { DEFAULT_OBJECT, objectName } from '@/lib/studio/objects';
import { FONTS, FONT_EXTENSIONS, MAX_FONT_BYTES, parseFontValue } from '@/lib/fonts';
import { alignMoves, distributeMoves, stackMoves, worldBox, type Axis, type Box3, type Edge } from '@/lib/studio/align';
import { putFont } from '@/lib/mesh-store';
import { getDesign, saveDesign } from '@/lib/studio/designs';
import { canvasThumb } from '@/lib/presets-client';
import ColorField from '../ColorField';
import CheckWalk from '../CheckWalk';
import LayoutNotes from '../LayoutNotes';
import ExportConfirm from '../ExportConfirm';
import type { BodyNote } from '@/lib/notes';
import PhotoPocketDialog from './PhotoPocketDialog';
import VersionsDialog from './VersionsDialog';
import { DEFAULT_SHOWCASE, normalizeShowcase, type ShowcaseSettings } from '@/lib/showcase';
import { downloadPicture, ShowcaseBar } from '../Showcase';
import { issueText, orderIssues, stepIssue } from '@/lib/issues';
import { recordRecent } from '@/lib/library-prefs';
import { estimate } from '@/lib/estimate';
import { checkWarnings, printStatus, shortPrinterName } from '@/lib/print-status';
import { useMedia, useUiPref } from '@/lib/ui-prefs';
import TopBar from '../TopBar';
import MoreMenu from '../MoreMenu';
import { ViewCube, type ViewRequest } from '../ViewTools';
import type { ViewName } from '@/lib/views';
import ActionBar from '../ActionBar';
import PaneTabs, { usePaneScroll, type PaneId } from '../PaneTabs';
import { fastenerSummary } from '@/lib/hardware';
import ParamsPanel from './ParamsPanel';
import { objectSizes } from '@/lib/geometry-types';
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


const ADDABLE: ShapeKind[] = ['box', 'cylinder', 'cone', 'sphere', 'torus', 'text', 'sketch', 'mesh', 'image', 'fastener', 'split'];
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
  const [busyFlag, setBusy] = useState(false);
  // The project the result on screen was built from. Compared during render, so an edit marks the
  // preview stale at once (before the rebuild effect runs) and no export can pick up the old model.
  const requested = useRef<Project | null>(null);
  const [doneFor, setDoneFor] = useState<Project | null>(null);
  const busy = busyFlag || doneFor !== project;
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
  const [savingDesign, setSavingDesign] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  // Layout remarks of template bodies (text too wide, outside the shape…), each bound to its body.
  const [issues, setIssues] = useState<BodyNote[]>([]);
  const [reveal, setReveal] = useState<{ key: string; n: number } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [designName, setDesignName] = useState('');
  /** True for the frames in which the preview is captured: no selection highlight or gizmo in the picture. */
  const [capturing, setCapturing] = useState(false);
  // Workspace: the side tab, open side columns, quick customising vs full editing.
  const [tab, setTab] = useState<PaneId>('props');
  const [expand, setExpand] = useState<'' | 'stage' | 'panel'>('');
  const [leftOpen, setLeftOpen] = useUiPref('studio:left', true);
  const [rightOpen, setRightOpen] = useUiPref('studio:right', true);
  const [addOpen, setAddOpen] = useUiPref('studio:add', true);
  const [editMode, setEditMode] = useState<'full' | 'quick'>('full');
  /** The design as it was opened or last saved: quick customising marks what differs from it. */
  const [designBase, setDesignBase] = useState<Project | null>(null);
  const narrow = useMedia('(max-width: 767px)');
  const panes = usePaneScroll(tab);
  // Camera only: standard views and the view the camera is in.
  const [viewReq, setViewReq] = useState<ViewRequest | null>(null);
  const [activeView, setActiveView] = useState<ViewName | null>(null);
  /** Set before selecting from the check list, so the tab stays on the checks. */
  const keepTab = useRef(false);
  // /studio?design=<id>: open one of "my designs" (a copy; the saved one stays as it was).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('design');
    if (!id) return;
    window.history.replaceState(null, '', window.location.pathname);
    const d = getDesign(id);
    if (!d) return setFileMsg('找不到這個設計（可能已刪除，或是在別的瀏覽器存的）');
    const st = useStudio.getState();
    if (st.project.bodies.length && !confirm(`開啟我的設計「${d.name}」會取代目前的設計（可以按復原找回來）。繼續？`)) return;
    st.load(structuredClone(d.project));
    setDesignName(d.name);
    setDesignBase(structuredClone(d.project));
    setFitKey((n) => n + 1);
    // A design with exposed fields opens for quick customising; without, in full editing with a pointer to where fields are set up.
    if (d.project.params?.length) {
      setEditMode('quick');
      setFileMsg(`已開啟我的設計「${d.name}」：改右邊的欄位就能換出新版本`);
    } else setFileMsg(`已開啟我的設計「${d.name}」（還沒有可調欄位，可以在「物件」裡的可調欄位新增）`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!fileMsg) return;
    const t = setTimeout(() => setFileMsg(null), 6000);
    return () => clearTimeout(t);
  }, [fileMsg]);

  const build = useMemo(
    () =>
      createSceneBuilder((r, more) => {
        // Still busy when a newer project is queued: the parts below are not its result.
        setBusy(more);
        if (!more) setDoneFor(requested.current);
        if (r.ok) {
          setParts(r.parts);
          setTools(r.tools);
          setLocal(r.local);
          setStats(r.stats);
          setNotes(r.notes);
          setSteps(r.steps);
          setIssues(r.issues ?? []);
          setRefOutline(r.ref);
          setBuildId(r.buildId);
          setError(null);
        } else setError(r.error);
      }),
    [],
  );
  useEffect(() => {
    setBusy(true);
    requested.current = project;
    build(partial ? { ...project, bodies: project.bodies.slice(0, upToIx + 1) } : project, sketching);
  }, [project, build, sketching, partial, upToIx]);

  // "繼續上次" on the library page: /studio reopens the autosaved project.
  const hasBodies = project.bodies.length > 0;
  useEffect(() => {
    if (hasBodies) recordRecent({ href: '/studio', title: designName.trim() || '自由設計', kind: 'studio' });
  }, [hasBodies, designName]);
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
  const lastSel = useRef<string | null>(null);
  useEffect(() => {
    if (!selected || selected === lastSel.current) {
      lastSel.current = selected;
      return;
    }
    lastSel.current = selected;
    panes.toTop('props');
    if (keepTab.current) keepTab.current = false;
    else if (editMode === 'full') setTab('props');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  // A problem picked from the print checks (cleared by the next build).
  const [focus, setFocus] = useState<Focus | null>(null);
  // Step-by-step check: the problem being looked at. The selection and camera from before come back on 返回編輯.
  const [walk, setWalk] = useState<number | null>(null);
  const [camRestore, setCamRestore] = useState(0);
  const walkSel = useRef<string | null>(null);
  useEffect(() => {
    setFocus(null);
    setWalk(null);
  }, [buildId]);

  // Showcase: the preview dressed up for a picture. Display only; leaving puts everything back.
  const [show, setShow] = useState(false);
  const [lookPref, setLookPref] = useUiPref<ShowcaseSettings>('showcase', DEFAULT_SHOWCASE);
  const look = useMemo(() => normalizeShowcase(lookPref), [lookPref]);
  const showRef = useRef(false);
  showRef.current = show;

  // Keyboard: W/E/R gizmo, Delete, Ctrl+Z/Y, Ctrl+D, Esc, F.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      // In showcase nothing is selected on screen: editing keys (Delete, Ctrl+D, W/E/R) must not act unseen.
      if (showRef.current) {
        if (e.key === 'Escape' && !el.closest('[role=menu], [role=dialog], .modal, .more-menu')) setShow(false);
        return;
      }
      // Menus and dialogs handle their own keys (Esc closes them; Delete must not delete a body).
      if (el.closest('[role=menu], [role=dialog], .modal, .more-menu') || document.querySelector('.modal')) return;
      if (e.isComposing) return;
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
      // Standard views on the number keys (numpad style): 7 top, 1 front, 3 right, 0 iso.
      else if (k === '7' || k === '1' || k === '3' || k === '0') setViewReq({ kind: ({ '7': 'top', '1': 'front', '3': 'right', '0': 'iso' } as const)[k], key: Date.now() });
      else if (k === 'escape') st.select(null);
      else if ((k === 'delete' || k === 'backspace') && st.selected) st.remove(st.selected);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Each print object is placed on its own in the slicer, so the bed check is per object.
  const oversized = useMemo(
    () =>
      [...objectSizes(parts)]
        .filter(([, sz]) => sz.some((v, i) => v > printer.bed[i] + 1e-6))
        .map(([key]) => parts.find((p) => p.object === key)?.objectName ?? key),
    [parts, printer.bed],
  );
  const overBed = oversized.length > 0;
  const overBedText = `${objectSizes(parts).size > 1 ? oversized.join('、') + ' ' : ''}超出 ${printer.name} 的成型範圍`;
  // Whether the parts on screen may be downloaded (same rule as the batch dialog).
  const gate = useMemo(
    () =>
      exportGate({
        busy,
        error,
        partial,
        partCount: parts.length,
        steps,
        formulaErrors: formulaInfo.errors,
        overBed: overBed ? printer.name : null,
        name: (id) => project.bodies.find((b) => b.id === id)?.name ?? '?',
      }),
    [busy, error, partial, parts.length, steps, formulaInfo, overBed, printer.name, project.bodies],
  );
  const plan = project.colors;
  const bands = useMemo(() => (plan?.mode === 'height' && plan.changes.length ? colorBands(plan) : null), [plan]);
  // Colour by height: what each filament prints is the bands, not the bodies.
  const [bandEstimate, setBandEstimate] = useState<{ name: string; color: string; volume: number; area: number }[] | null>(null);
  useEffect(() => {
    if (!bands || !plan || !parts.length) return setBandEstimate(null);
    let stale = false;
    bandParts(parts, plan)
      .then((out) => !stale && setBandEstimate(out.map((p) => ({ name: p.name, color: p.color, volume: p.volume, area: p.area }))))
      .catch(() => !stale && setBandEstimate(null));
    return () => {
      stale = true;
    };
  }, [bands, plan, parts]);
  const bandLayers = useMemo(() => (bands && plan ? bands.map((b) => (Number.isFinite(b.z0) ? layerFrom(plan, b.z0) : 1)) : []), [bands, plan]);
  // A layout error in a template body asks before exporting (warnings do not).
  const [confirmExport, setConfirmExport] = useState<{ format: string; run: () => void } | null>(null);
  const guarded = (format: string, run: () => void) => (issues.some((n) => n.level === 'error') ? setConfirmExport({ format, run }) : run());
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
      shape: { kind: 'sketch', loops: [rectLoop(20, 20)], dims: [], mode: 'extrude', h: 5, dir: 'up', taper: 100, twist: 0, angle: 360, grow: 0, ...SWEEP_DEFAULTS },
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

  // The action bar's status line and summary (same rules as the export buttons).
  const analysed = !!analysis && analysis.buildId === buildId;
  const listed = useMemo(() => (analysed && analysis ? orderIssues(analysis.issues) : []), [analysed, analysis]);
  const pick = (id: string | null) => {
    const st = useStudio.getState();
    if (st.selected === id) return;
    // Stay on the check list: the preview moves, the tab does not.
    keepTab.current = true;
    st.select(id);
  };
  const goIssue = (i: number) => {
    const it = listed[i];
    if (!it) return;
    if (walk === null) walkSel.current = useStudio.getState().selected;
    setWalk(i);
    setFocus({ center: it.center, min: it.min, max: it.max, key: Date.now() });
    const id = parts[it.part]?.bodyId;
    if (id) pick(id);
  };
  const endWalk = (restore: boolean) => {
    setWalk(null);
    setFocus(null);
    if (!restore) return setTab('props');
    setCamRestore((n) => n + 1);
    pick(walkSel.current);
  };
  const status = printStatus({
    partCount: parts.length,
    busy,
    blocked: gate.blocked,
    analysed,
    warnings: [...gate.warnings, ...(analysed && analysis ? checkWarnings(analysis, print, parts.length) : [])],
  });
  const grams = parts.length ? parts.reduce((n, p) => n + estimate(p.volume, p.area, print).grams, 0) : null;
  const quick = editMode === 'quick';
  const others = s.multi.map((id) => project.bodies.find((b) => b.id === id)).filter((b): b is Body => !!b);
  const goCheck = () => {
    setTab('check');
    if (!rightOpen) setRightOpen(true);
  };

  return (
    <div
      className={`ws editor studio${quick ? ' quick' : ' has-left'}${sketchBody ? ' sketching' : ''}`}
      data-tab={quick && tab === 'objects' ? 'props' : tab}
      data-left={leftOpen ? undefined : 'closed'}
      data-right={rightOpen ? undefined : 'closed'}
      data-expand={expand || undefined}
      data-mode={editMode}
      data-show={show || undefined}
    >
      <TopBar
        title={designName || '自由設計'}
        fullTitle={designName ? `自由設計・${designName}` : '自由設計'}
        printer={shortPrinterName(printer.name)}
        menuLabel="專案"
        menuClassName="studio-top-actions"
        actions={
          <>
            {(project.params?.length ?? 0) > 0 && (
              <div className="segmented mode-switch" role="group" aria-label="編輯模式">
                <button type="button" className={quick ? 'on' : 'secondary'} aria-pressed={quick} onClick={() => setEditMode('quick')}>
                  快速客製
                </button>
                <button type="button" className={quick ? 'secondary' : 'on'} aria-pressed={!quick} onClick={() => setEditMode('full')}>
                  完整編輯
                </button>
              </div>
            )}
            <button type="button" className="secondary" onClick={s.undo} disabled={!s.past.length} title="Ctrl+Z">
              復原
            </button>
            <button type="button" className="secondary" onClick={s.redo} disabled={!s.future.length} title="Ctrl+Y">
              重做
            </button>
          </>
        }
        menu={
          <>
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
            <div className="menu-sep" role="separator" />
            <button type="button" role="menuitem" className="narrow-only" onClick={s.undo} disabled={!s.past.length}>
              復原
            </button>
            <button type="button" role="menuitem" className="narrow-only" onClick={s.redo} disabled={!s.future.length}>
              重做
            </button>
            {(project.params?.length ?? 0) > 0 && (
              <button type="button" role="menuitem" className="narrow-only" onClick={() => setEditMode(quick ? 'full' : 'quick')}>
                {quick ? '切到完整編輯' : '切到快速客製'}
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (!project.bodies.length || confirm('清空目前的設計？（可以按復原找回來）')) {
                  s.load({ version: 1, bodies: [] });
                  setDesignName('');
                  setDesignBase(null);
                  setEditMode('full');
                }
              }}
            >
              新設計
            </button>
            <button type="button" role="menuitem" onClick={() => fileRef.current?.click()}>
              開啟專案檔…
            </button>
            <div className="menu-sep" role="separator" />
            <p className="menu-note">存到這個瀏覽器：之後從模板庫的「我的設計」開啟。下載專案檔：帶到別台電腦或備份（模型檔、字型一起打包）。</p>
            <button type="button" role="menuitem" onClick={() => setSavingDesign(true)} disabled={!project.bodies.length}>
              存到這個瀏覽器（我的設計）…
            </button>
            <button type="button" role="menuitem" onClick={() => void exportProject()} disabled={!project.bodies.length}>
              下載專案檔（.p3d.json）
            </button>
            <div className="menu-sep" role="separator" />
            <button type="button" role="menuitem" onClick={() => setBatchOpen(true)} disabled={!project.bodies.length}>
              批次客製…
            </button>
            <button type="button" role="menuitem" onClick={() => setVersionsOpen(true)}>
              版本…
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
          </>
        }
      />

      <div className="side">
        <PaneTabs
          tabs={
            quick
              ? [
                  { id: 'props', label: '客製' },
                  { id: 'check', label: '檢查', badge: status.level === 'warn' ? String(status.items.length) : undefined },
                ]
              : [
                  { id: 'objects', label: '物件' },
                  { id: 'props', label: '屬性' },
                  { id: 'check', label: '檢查', badge: status.level === 'warn' ? String(status.items.length) : undefined },
                ]
          }
          active={quick && tab === 'objects' ? 'props' : tab}
          onChange={setTab}
          extra={
            narrow ? (
              <button type="button" className="link pane-extra stage-size" onClick={() => setExpand(expand === 'stage' ? '' : 'stage')}>
                {expand === 'stage' ? '縮小預覽' : '放大預覽'}
              </button>
            ) : undefined
          }
        />

        {!quick && (
          <aside className="pane pane-objects sidebar" aria-label="物件" {...panes.register('objects')}>
            <details className="studio-add" open={addOpen} onToggle={(e) => setAddOpen((e.currentTarget as HTMLDetailsElement).open)}>
              <summary>
                <h2>新增</h2>
              </summary>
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
              <button type="button" className="secondary photo-open" onClick={() => setPhotoOpen(true)} title="拍工具的照片，做成剛好放得下它的 Gridfinity 收納槽">
                照片收納槽…
              </button>
            </details>

            <section className="studio-tree">
              <h2>時間軸（由上往下套用）</h2>
              {project.bodies.length === 0 && <p className="muted">還沒有東西。從上面新增一個形狀開始。</p>}
              <ol>
                {project.bodies.map((b, i) => {
                  const bad = stepNotes.get(b.id) ?? [];
                  const level = bad.some((n) => n.level === 'error') ? 'error' : bad.length ? 'warn' : '';
                  const after = partial && i > upToIx;
                  return (
                    <li key={b.id} className={`${b.id === selected ? 'active' : ''}${s.multi.includes(b.id) ? ' multi' : ''}${b.hidden ? ' hidden-body' : ''}${after ? ' after-step' : ''}`} data-status={level || 'ok'}>
                      <button type="button" className="tree-main" aria-current={b.id === selected ? 'true' : undefined} title="點選；Ctrl+點 加入多選" onClick={(e) => (e.ctrlKey || e.metaKey ? s.toggleMulti(b.id) : s.select(b.id))}>
                        <span className={`op op-${b.op}`}>{OP_LABELS[b.op]}</span>
                        <span className="swatch" style={{ background: b.op === 'add' ? b.color : 'transparent' }} />
                        <span className="tree-name">{b.name}</span>
                        {b.object && b.op === 'add' && <span className="obj-tag" title="列印物件（3MF 裡的一件）">{objectName(project, b.object)}</span>}
                        {b.op !== 'add' && b.targets && <span className="obj-tag target-tag" title="作用對象">{targetLabel(project, b)}</span>}
                        {b.group && <span className="obj-tag group-tag" title="編輯群組：在預覽拖曳時一起移動">編輯群組 {groupNo(project, b.group)}</span>}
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
                      <MoreMenu label="⋯" ariaLabel={`「${b.name}」的更多操作`} title="隱藏、往前、往後" className="row-menu">
                        <button type="button" role="menuitem" onClick={() => s.update(b.id, { hidden: !b.hidden })}>
                          {b.hidden ? '顯示' : '隱藏（暫時不套用）'}
                        </button>
                        <button type="button" role="menuitem" aria-label={`「${b.name}」往前`} disabled={i === 0} onClick={() => s.reorder(b.id, -1)}>
                          往前
                        </button>
                        <button type="button" role="menuitem" aria-label={`「${b.name}」往後`} disabled={i === project.bodies.length - 1} onClick={() => s.reorder(b.id, 1)}>
                          往後
                        </button>
                      </MoreMenu>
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

            <ParamsPanel />
            <VarsPanel vars={formulaInfo.vars} errors={varErrors} />
          </aside>
        )}

        <aside className="pane pane-props" aria-label={quick ? '快速客製' : '屬性'} {...panes.register('props')}>
          {quick ? (
            <>
              <ParamsPanel quick baseline={designBase} />
              <p className="help">只改這幾個欄位就能換出一個版本。要改形狀、位置或新增物件，按上方「完整編輯」。這裡的修改不會改到存好的設計，除非再「存到這個瀏覽器」。</p>
              <button type="button" className="secondary" onClick={() => setEditMode('full')}>
                完整編輯
              </button>
            </>
          ) : body ? (
            <>
              {others.length > 0 && <AlignPanel anchor={body} others={others} local={local} />}
              <Inspector key={body.id} body={body} vars={formulaInfo.vars} errors={formulaInfo.errors} onDrop={() => dropToBed(body)} onSketch={() => setSketching(body.id)} reveal={reveal} />
            </>
          ) : (
            <div className="pane-empty">
              <p>點預覽或時間軸裡的物件，在這裡改它的屬性。</p>
              <p>
                {project.bodies.length} 個物件
                {parts.length ? `・${objectSizes(parts).size} 件成品・${parts.length} 個部件` : ''}
              </p>
              <button type="button" className="secondary" onClick={() => setTab('objects')}>
                新增物件
              </button>
            </div>
          )}
        </aside>

        <aside className="pane pane-check" aria-label="檢查" {...panes.register('check')}>
          {parts.length > 0 && <ColorPanel plan={plan} parts={parts} onChange={(c) => s.commit({ ...useStudio.getState().project, colors: c }, 'colors')} project={project} onProject={(next) => s.commit(next)} />}
          <LayoutNotes
            notes={issues.map((n) => {
              const b = project.bodies.find((x) => x.id === n.bodyId);
              const t = b?.shape.kind === 'template' ? getTemplate(b.shape.templateId) : undefined;
              return { ...n, owner: b?.name, label: n.field ? t?.params[n.field]?.label : undefined };
            })}
            labels={{}}
            onGo={(n) => {
              const id = (n as BodyNote).bodyId;
              if (!id) return;
              // Select the body, show its fields with this one in view, and look from above.
              s.select(id);
              setTab('props');
              if (n.field) setReveal({ key: n.field, n: Date.now() });
              setViewReq({ kind: 'top', key: Date.now() });
            }}
          />
          <PrintPanel
            parts={parts}
            analysis={analysed ? analysis : null}
            settings={print}
            onSettingsChange={(p) => {
              setPrint(p);
              writeJson('p3d:print', p);
            }}
            overBed={overBed}
            printerName={printer.name}
            showMarks={showMarks}
            onShowMarksChange={setShowMarks}
            onFocus={(_, i) => goIssue(i)}
            walk={walk}
            estimateParts={bandEstimate}
          />
          {!parts.length && <p className="pane-empty">模型生成後會在這裡列出檢查結果與多色設定。</p>}
        </aside>
      </div>

      <main className="stage">
        <div className="studio-view">
          <StudioViewer
            parts={parts}
            tools={tools}
            local={local}
            bodies={project.bodies}
            selected={capturing || show ? null : selected}
            onSelect={show ? () => {} : s.select}
            onPlace={(id, place) => {
              const st = useStudio.getState();
              const b = st.project.bodies.find((x) => x.id === id);
              if (!b) return;
              // A body in an editing group carries the rest of its group along (position only).
              const delta = b.group ? (place.pos.map((v, k) => v - b.pos[k]) as Vec3) : null;
              if (delta && delta.some((v) => Math.abs(v) > 1e-9)) {
                const bodies = st.project.bodies.map((x) => {
                  if (x.id === id) return { ...x, ...place, exprs: unbindMoved(x, place) };
                  if (x.group !== b.group) return x;
                  const pos = x.pos.map((v, k) => Math.round((v + delta[k]) * 1000) / 1000) as Vec3;
                  return { ...x, pos, exprs: unbindMoved(x, { pos }) };
                });
                st.commit({ ...st.project, bodies });
              } else s.update(id, { ...place, exprs: unbindMoved(b, place) });
            }}
            mode={s.mode}
            snap={s.snap}
            bed={printer.bed}
            overBed={overBed}
            fitKey={fitKey}
            marks={(showMarks || walk !== null) && !show && analysed && analysis ? analysis.parts : null}
            camHold={walk !== null}
            camRestore={camRestore}
            picking={picking}
            onPickFace={sketchOnFace}
            onPickCancel={() => setPicking(false)}
            section={section}
            measuring={measuring && !show}
            measurePts={show ? [] : measurePts}
            onMeasurePt={(p) => setMeasurePts((old) => (old.length >= 2 ? [p] : [...old, p]))}
            focus={show ? null : focus}
            show={show ? look : null}
            bands={bands}
            bandLayers={bandLayers}
            view={viewReq}
            onView={setActiveView}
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

        <div className="stage-top">
          {show && (
            <ShowcaseBar
              settings={look}
              onChange={setLookPref}
              onExit={() => setShow(false)}
              onPicture={() => {
                const canvas = document.querySelector<HTMLCanvasElement>('.studio-view canvas');
                if (canvas) void downloadPicture(canvas, designName.trim() || '自由設計').catch((e) => setError((e as Error).message));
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
              onBack={() => endWalk(true)}
              onEdit={editMode === 'full' ? () => endWalk(false) : undefined}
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
              <button key={m} type="button" className={s.mode === m ? 'on' : 'secondary'} aria-pressed={s.mode === m} onClick={() => s.setMode(m)} title={key}>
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
              {overBedText}
            </div>
          ) : null}
          {fileMsg && (
            <div className="banner banner-info file-msg" role="status">
              {fileMsg}
            </div>
          )}
          {savingDesign && (
            <form
              className="banner banner-info save-design"
              onSubmit={async (e) => {
                e.preventDefault();
                setCapturing(true);
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const canvas = document.querySelector<HTMLCanvasElement>('.studio-view canvas');
                const thumb = canvas ? canvasThumb(canvas) : undefined;
                setCapturing(false);
                const r = saveDesign(designName, project, undefined, thumb);
                if (!r.ok) return setError(r.error);
                setSavingDesign(false);
                setDesignBase(structuredClone(project));
                setFileMsg(`已存為我的設計「${designName.trim()}」（在模板庫可以再開）`);
              }}
            >
              <span>存到這個瀏覽器，名稱：</span>
              <input aria-label="設計名稱" value={designName} autoFocus maxLength={60} placeholder="設計名稱" onChange={(e) => setDesignName(e.target.value)} />
              <button type="submit" className="secondary" disabled={!designName.trim()}>
                存
              </button>
              <button type="button" className="link" onClick={() => setSavingDesign(false)}>
                取消
              </button>
            </form>
          )}
        </div>

        {!sketchBody && <ViewCube active={activeView} onView={(v) => setViewReq({ kind: v, key: Date.now() })} onHome={() => setFitKey((n) => n + 1)} onShow={show ? undefined : () => { setWalk(null); setFocus(null); setPicking(false); setShow(true); }} />}
        {!quick && (
          <button type="button" className="pane-toggle left" onClick={() => setLeftOpen(!leftOpen)} aria-label={leftOpen ? '收起物件欄' : '展開物件欄'} title={leftOpen ? '收起物件欄' : '展開物件欄'}>
            {leftOpen ? '‹' : '›'}
          </button>
        )}
        <button type="button" className="pane-toggle right" onClick={() => setRightOpen(!rightOpen)} aria-label={rightOpen ? '收起屬性欄' : '展開屬性欄'} title={rightOpen ? '收起屬性欄' : '展開屬性欄'}>
          {rightOpen ? '›' : '‹'}
        </button>
      </main>

      <ActionBar
        status={status}
        onStatus={() => {
          if (status.level === 'blocked' && gate.focus) {
            s.select(gate.focus);
            setEditMode('full');
            setTab('props');
            if (!rightOpen) setRightOpen(true);
          } else if (status.level === 'blocked' && partial) setUpTo(null);
          else goCheck();
        }}
        onCheck={goCheck}
        stats={stats && parts.length ? stats : null}
        grams={grams}
        objects={objectSizes(parts).size}
        parts={parts.length}
        blockedTitle={gateTitle(gate)}
        blockedWhy={gate.blocked.length ? `${gate.blocked[0]}${gate.blocked.length > 1 ? `（還有 ${gate.blocked.length - 1} 項）` : ''}` : null}
        exportDisabled={gate.blocked.length > 0}
        onStl={() => guarded('STL', () => downloadBlob(toBinaryStl(parts), `${safeFileName(stamp())}.stl`))}
        on3mf={() => guarded('3MF', () => void export3mf())}
      />
      {confirmExport && (
        <ExportConfirm
          format={confirmExport.format}
          reasons={issues.filter((n) => n.level === 'error').map((n) => `「${project.bodies.find((b) => b.id === n.bodyId)?.name ?? '?'}」：${n.text}`)}
          onBack={() => setConfirmExport(null)}
          onExport={() => {
            const run = confirmExport.run;
            setConfirmExport(null);
            run();
          }}
        />
      )}
      {versionsOpen && (
        <VersionsDialog
          project={project}
          busy={busy}
          stats={!busy && stats && parts.length ? { size: stats.size, volume: stats.volume, grams, parts: parts.length } : null}
          onClose={() => setVersionsOpen(false)}
          onOpen={(v) => {
            // A commit, not a load: opening an old version is one undo step away from where you were.
            useStudio.getState().commit(structuredClone(v.project));
            useStudio.getState().select(null);
            setVersionsOpen(false);
            setFileMsg(`已開啟版本「${v.name}」（按復原回到剛才的設計）`);
            setFitKey((n) => n + 1);
          }}
        />
      )}
      {photoOpen && (
        <PhotoPocketDialog
          existing={project.bodies}
          onClose={() => setPhotoOpen(false)}
          onAdd={(bodies, note) => {
            const st = useStudio.getState();
            // One step: the bin, the pocket and the notch come and go together on undo.
            st.commit({ ...st.project, bodies: [...st.project.bodies, ...bodies] });
            st.select(bodies[1]?.id ?? bodies[0].id);
            setPhotoOpen(false);
            setFileMsg(note);
            setFitKey((n) => n + 1);
          }}
        />
      )}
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

function Inspector({ body, vars, errors, onDrop, onSketch, reveal }: { body: Body; vars: Vars; errors: FormulaError[]; onDrop: () => void; onSketch: () => void; /** A template field to bring into view (clicked in the check list). */ reveal?: { key: string; n: number } | null }) {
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
      {body.group && (
        <p className="help group-note">
          在編輯群組 {groupNo(s.project, body.group)} 裡（{s.project.bodies.filter((b) => b.group === body.group).length} 個）：在預覽拖曳時整組一起移動。
          <button type="button" className="link" onClick={() => s.setGroup([id], null)}>
            退出編輯群組
          </button>
        </p>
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
              reveal={reveal}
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
          {shape.kind === 'text' && (
            <FontPicker
              value={shape.font}
              project={s.project}
              onChange={(font) => s.update(id, { shape: { ...shape, font } }, 'shape:font')}
            />
          )}
          <ParamPanel
            idPrefix="shape-"
            schema={SHAPE_SCHEMAS[shape.kind]}
            values={shapeValues(shape)}
            formulas={fx('shape')}
            onChange={(k, v) => {
              let next = withShapeValue(shape, k, v);
              // Picks are points in the old picture: a new picture starts fresh.
              if (next.kind === 'image' && k === 'src') next = { ...next, regions: [], layers: {} };
              s.update(id, manual('shape', k, { shape: next }), `shape:${k}`);
            }}
          />
          {shape.kind === 'fastener' && <p className="help">{fastenerSummary(shape)}</p>}
          {shape.kind === 'split' && <p className="help">把前面（或指定）的物件沿著通過這個位置的面切成兩半；上半（或右／後半）變成另一個列印物件，可以分開排盤。定位柱長在下半、孔在上半，位置依切面自動算，改尺寸會跟著。</p>}
          {shape.kind === 'image' && (
            <RegionPicker
              shape={shape}
              color={body.color}
              onChange={(regions) => s.update(id, { shape: { ...shape, regions } })}
              onLayers={(layers) => s.update(id, { shape: { ...shape, layers } }, 'shape:layers')}
            />
          )}
        </>
      )}

      {body.op !== 'add' && (
        <Section id="targets" className="targets" title="作用對象">
          <label className="printer">
            <span>{body.op === 'cut' ? '挖' : '交集'}</span>
            <select
              aria-label="作用對象"
              value={body.targets?.kind ?? 'all'}
              onChange={(e) => {
                const k = e.target.value;
                s.update(id, { targets: k === 'bodies' ? { kind: 'bodies', ids: [] } : k === 'object' ? { kind: 'object', id: s.project.objects?.[0]?.id ?? '' } : undefined });
              }}
            >
              <option value="all">前面全部的物件</option>
              <option value="bodies">指定的物件</option>
              {(s.project.objects?.length ?? 0) > 0 && <option value="object">整個列印物件</option>}
            </select>
          </label>
          {body.targets?.kind === 'bodies' && (
            <ul className="target-list">
              {s.project.bodies.slice(0, s.project.bodies.findIndex((x) => x.id === id)).filter((x) => x.op === 'add').map((x) => (
                <li key={x.id}>
                  <label className="field-check">
                    <input
                      type="checkbox"
                      checked={body.targets?.kind === 'bodies' && body.targets.ids.includes(x.id)}
                      onChange={(e) => {
                        const ids = body.targets?.kind === 'bodies' ? body.targets.ids : [];
                        s.update(id, { targets: { kind: 'bodies', ids: e.target.checked ? [...ids, x.id] : ids.filter((v) => v !== x.id) } });
                      }}
                    />
                    <span>{x.name}</span>
                  </label>
                </li>
              ))}
              {!s.project.bodies.slice(0, s.project.bodies.findIndex((x) => x.id === id)).some((x) => x.op === 'add') && <li className="muted">前面沒有「加上」的物件</li>}
            </ul>
          )}
          {body.targets?.kind === 'object' && (
            <label className="printer">
              <span>件</span>
              <select aria-label="作用的列印物件" value={body.targets.id} onChange={(e) => s.update(id, { targets: { kind: 'object', id: e.target.value } })}>
                {(s.project.objects ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="help">只影響指定的物件，其他的不動。指定的物件被刪掉或移到它後面時，這一步會停下並標錯。</p>
        </Section>
      )}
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
        <ColorField id="body-color" label="顏色" value={body.color} onChange={(c) => s.update(id, { color: c }, 'color')} onPick={(c) => s.update(id, { color: c })} />
      )}

      <Section id="place" title="位置（mm）、角度、縮放">
        <ParamPanel
          idPrefix="place-"
          schema={PLACE_SCHEMA}
          values={placeValues(body)}
          formulas={fx('place')}
          onChange={(k, v) => s.update(id, manual('place', k, withPlaceValue(body, k, Number(v))), `place:${k}`)}
        />
      </Section>
      {body.op === 'add' && (
        <Section id="object" className="print-object" title="列印物件（3MF 裡的哪一件）">
          <label className="printer">
            <span>屬於</span>
            <select aria-label="列印物件" value={body.object ?? ''} onChange={(e) => s.setObject(id, e.target.value === '__new' ? 'new' : e.target.value || null)}>
              <option value="">{DEFAULT_OBJECT}（沒指定的都在這一件）</option>
              {(s.project.objects ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
              <option value="__new">＋ 新的列印物件…</option>
            </select>
          </label>
          {body.object && (
            <label className="printer">
              <span>名稱</span>
              <input aria-label="列印物件名稱" value={objectName(s.project, body.object)} maxLength={40} onChange={(e) => s.renameObject(body.object!, e.target.value)} />
            </label>
          )}
          <p className="help">同一件的部件在 3MF 裡是一個物件：切片軟體裡一起移動、各自指定線材。不同件可以分開排盤，成型範圍也分開算。</p>
        </Section>
      )}
      {shape.kind !== 'mesh' && shape.kind !== 'template' && shape.kind !== 'image' && (
        <Section id="finish" title="抽殼與邊緣">
          <ParamPanel idPrefix="finish-" schema={FINISH_SCHEMA} values={finishValues(body)} formulas={fx('finish')} onChange={(k, v) => s.update(id, manual('finish', k, withFinishValue(body, k, v)), `finish:${k}`)} />
        </Section>
      )}
      <Section id="copy" title="鏡像與陣列">
        <ParamPanel idPrefix="copy-" schema={COPY_SCHEMA} values={copyValues(body)} formulas={fx('copy')} onChange={(k, v) => s.update(id, manual('copy', k, withCopyValue(body, k, v)), `copy:${k}`)} />
      </Section>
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

/**
 * Font for a text body: the built-in fonts, any font file already imported
 * into this project, or a new .ttf/.otf (kept in this browser like model files
 * and packed into the project file).
 */
function FontPicker({ value, project, onChange }: { value: string; project: Project; onChange: (font: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Imported fonts in use anywhere in the project (plus this body's, even if nothing else uses it).
  const imported = new Map<string, string>();
  for (const b of project.bodies) if (b.shape.kind === 'text') { const r = parseFontValue(b.shape.font); if (r) imported.set(b.shape.font, r.name); }
  { const r = parseFontValue(value); if (r) imported.set(value, r.name); }
  const load = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));
    if (!FONT_EXTENSIONS.includes(ext)) return setError('請選擇 TTF 或 OTF 字型檔');
    if (file.size > MAX_FONT_BYTES) return setError(`檔案太大（上限 ${MAX_FONT_BYTES / 1024 / 1024} MB）`);
    setBusy(true);
    try {
      onChange(await putFont(file.name, await file.arrayBuffer()));
    } catch (e) {
      setError(e instanceof Error && e.message ? `無法儲存字型：${e.message}` : '無法儲存字型');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="field font-picker">
      <label htmlFor="text-font">字型</label>
      <div className="font-row">
        <select
          id="text-font"
          value={value}
          onChange={(e) => (e.target.value === '__import' ? fileRef.current?.click() : onChange(e.target.value))}
          disabled={busy}
        >
          {FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
          {[...imported].map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
          <option value="__import">匯入字型檔（TTF／OTF）…</option>
        </select>
        <input ref={fileRef} type="file" accept={FONT_EXTENSIONS.join(',')} hidden onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} aria-label="字型檔" />
      </div>
      {error && <small className="help error-text">{error}</small>}
      {parseFontValue(value) && <small className="help">匯入的字型只存在這個瀏覽器，存成專案檔時會一起打包。分享專案檔前請確認字型授權允許散布。</small>}
    </div>
  );
}

/** 1-based number of a group, in order of first appearance in the timeline. */
function groupNo(project: Project, group: string): number {
  const seen: string[] = [];
  for (const b of project.bodies) if (b.group && !seen.includes(b.group)) seen.push(b.group);
  return seen.indexOf(group) + 1;
}

/**
 * Several bodies picked (Ctrl+click in the timeline): line them up with the
 * first one, spread them out, put them side by side, or group them so they
 * move together.
 */
function AlignPanel({ anchor, others, local }: { anchor: Body; others: Body[]; local: SceneMesh[] }) {
  const s = useStudio();
  const [gap, setGap] = useState(2);
  const all = [anchor, ...others];
  const boxes = useMemo(() => {
    const m = new Map<string, Box3>();
    for (const b of all) {
      const box = worldBox(b, local.find((l) => l.bodyId === b.id)?.positions);
      if (box) m.set(b.id, box);
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local, anchor, others]);
  const apply = (moves: Map<string, Vec3>) => {
    if (!moves.size) return;
    const p = useStudio.getState().project;
    s.commit({ ...p, bodies: p.bodies.map((b) => (moves.has(b.id) ? { ...b, pos: moves.get(b.id)!, exprs: unbindMoved(b, { pos: moves.get(b.id)! }) } : b)) });
  };
  const AX = [
    { axis: 0 as Axis, name: 'X', edges: ['左', '中', '右'] },
    { axis: 1 as Axis, name: 'Y', edges: ['前', '中', '後'] },
    { axis: 2 as Axis, name: 'Z', edges: ['底', '中', '頂'] },
  ];
  const E: Edge[] = ['min', 'center', 'max'];
  const sameGroup = anchor.group && all.every((b) => b.group === anchor.group);
  return (
    <section className="align-panel">
      <h2>多選 {all.length} 個（以「{anchor.name}」為基準）</h2>
      <div className="align-grid">
        {AX.map((a) => (
          <div key={a.name} className="align-row">
            <span className="muted">{a.name}</span>
            {a.edges.map((label, i) => (
              <button key={label} type="button" className="secondary" aria-label={`${a.name} 對齊${label}`} onClick={() => apply(alignMoves(anchor, others, boxes, a.axis, E[i]))}>
                {label}
              </button>
            ))}
            <button type="button" className="secondary" aria-label={`${a.name} 等距分布`} disabled={all.length < 3} title="最外側兩個不動，中間的平均分布" onClick={() => apply(distributeMoves(all, boxes, a.axis))}>
              分布
            </button>
            <button type="button" className="secondary" aria-label={`${a.name} 排成一列`} title="最前面的不動，其他依序貼上去、留間距" onClick={() => apply(stackMoves(all, boxes, a.axis, gap))}>
              排列
            </button>
          </div>
        ))}
      </div>
      <div className="align-row">
        <label className="printer">
          <span>排列間距</span>
          <input type="number" aria-label="排列間距" value={gap} min={0} max={100} step={0.5} onChange={(e) => setGap(Number(e.target.value) || 0)} />
          <span className="muted">mm</span>
        </label>
        <span className="spacer" />
        {sameGroup ? (
          <button type="button" className="secondary" onClick={() => s.setGroup(all.map((b) => b.id), null)}>
            解散編輯群組
          </button>
        ) : (
          <button type="button" className="secondary" title="拖曳其中一個，整組一起移動（和 3MF 的「列印物件」無關）" onClick={() => s.setGroup(all.map((b) => b.id), newId())}>
            編輯群組
          </button>
        )}
      </div>
      <p className="help">對齊以基準物件的外框為準；Ctrl+點時間軸可增減選取。每次操作可以復原一步。</p>
    </section>
  );
}

/** A collapsible inspector section; open by default, its state remembered per section (not part of the model). */
function Section({ id, title, className, children }: { id: string; title: string; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useUiPref<boolean>(`inspector:${id}`, true);
  return (
    <details className={`param-group section${className ? ` ${className}` : ''}`} open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

/** Short tag for what a cut / intersect acts on. */
function targetLabel(project: Project, b: Body): string {
  const t = b.targets;
  if (!t) return '';
  if (t.kind === 'object') return `→ 整件 ${objectName(project, t.id)}`;
  const names = t.ids.map((id) => project.bodies.find((x) => x.id === id)?.name ?? '？');
  return names.length ? `→ ${names.slice(0, 2).join('、')}${names.length > 2 ? ` 等 ${names.length} 個` : ''}` : '→ （未指定）';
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
