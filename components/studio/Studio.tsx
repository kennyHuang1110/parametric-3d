'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import * as THREE from 'three';
import { templates, getTemplate } from '@/templates';
import { normalizeValues } from '@/lib/template';
import { analyzeBuild, createSceneBuilder } from '@/lib/geometry-client';
import type { AnalysisResult, BuildStats, SceneMesh, ScenePart } from '@/lib/geometry-types';
import { normalizePrint, type PrintSettings } from '@/lib/estimate';
import { safeFileName } from '@/lib/names';
import { downloadBlob, toBinaryStl } from '@/lib/export/stl';
import { to3mf } from '@/lib/export/threemf';
import { useStudio } from '@/lib/studio/store';
import { normalizeProject, OP_LABELS, SHAPE_LABELS, type Body, type Op, type ShapeKind } from '@/lib/studio/types';
import {
  COPY_SCHEMA,
  copyValues,
  PLACE_SCHEMA,
  placeValues,
  SHAPE_SCHEMAS,
  shapeValues,
  withCopyValue,
  withPlaceValue,
  withShapeValue,
} from '@/lib/studio/schemas';
import printers from '@/config/printers.json';
import ParamPanel from '../ParamPanel';
import PrintPanel from '../PrintPanel';

const StudioViewer = dynamic(() => import('./StudioViewer'), {
  ssr: false,
  loading: () => <div className="viewer-loading">載入 3D 預覽…</div>,
});

type Printer = { id: string; name: string; bed: [number, number, number] };
const PRINTER = (printers as Printer[])[0];

const ADDABLE: ShapeKind[] = ['box', 'cylinder', 'cone', 'sphere', 'torus', 'text', 'mesh'];
// Templates that make sense as a building block (mesh-prep has its own file field).
const TEMPLATE_CHOICES = templates.filter((t) => t.id !== 'mesh-prep');

export default function Studio() {
  const s = useStudio();
  const { project, selected } = s;
  const body = project.bodies.find((b) => b.id === selected) ?? null;

  const [parts, setParts] = useState<ScenePart[]>([]);
  const [tools, setTools] = useState<SceneMesh[]>([]);
  const [local, setLocal] = useState<SceneMesh[]>([]);
  const [stats, setStats] = useState<BuildStats | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [buildId, setBuildId] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [showMarks, setShowMarks] = useState(true);
  const [print, setPrint] = useState<PrintSettings>(() => normalizePrint(readJson('p3d:print') ?? {}));
  const fileRef = useRef<HTMLInputElement>(null);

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
          setBuildId(r.buildId);
          setError(null);
        } else setError(r.error);
      }),
    [],
  );
  useEffect(() => {
    setBusy(true);
    build(project);
  }, [project, build]);

  useEffect(() => {
    if (!buildId || !parts.length) return;
    let stale = false;
    const t = setTimeout(() => {
      analyzeBuild(buildId, { overhangDeg: print.overhangDeg, minWall: print.minWall })
        .then((a) => !stale && a && setAnalysis(a))
        .catch(() => {});
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [buildId, parts.length, print.overhangDeg, print.minWall]);

  // Keyboard: W/E/R gizmo, Delete, Ctrl+Z/Y, Ctrl+D, Esc, F.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      const st = useStudio.getState();
      const k = e.key.toLowerCase();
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

  const overBed = !!stats && stats.size.some((v, i) => v > PRINTER.bed[i] + 1e-6);
  const stamp = () => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `自由設計-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  };

  /** Drop the body so its lowest point touches the bed. */
  const dropToBed = (b: Body) => {
    const shape = local.find((l) => l.bodyId === b.id);
    if (!shape) return;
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
    if (Number.isFinite(minZ)) s.update(b.id, { pos: [b.pos[0], b.pos[1], Math.round((b.pos[2] - minZ) * 1000) / 1000] });
  };

  const exportProject = () =>
    downloadBlob(new Blob([JSON.stringify(project, null, 1)], { type: 'application/json' }), `${stamp()}.p3d.json`);
  const importProject = async (file: File | undefined) => {
    if (!file) return;
    try {
      const p = normalizeProject(JSON.parse(await file.text()));
      if (!p) throw new Error();
      s.load(p);
      setFitKey((n) => n + 1);
    } catch {
      setError('看不懂這個專案檔');
    }
  };

  return (
    <div className="editor studio">
      <header className="topbar">
        <Link href="/" className="back">
          ← 模板庫
        </Link>
        <h1>自由設計</h1>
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
          <button type="button" className="secondary" onClick={exportProject} disabled={!project.bodies.length}>
            存成專案檔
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
              <button key={k} type="button" className="secondary" onClick={() => s.add(k)}>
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

        <section className="studio-tree">
          <h2>時間軸（由上往下套用）</h2>
          {project.bodies.length === 0 && <p className="muted">還沒有東西。從上面新增一個形狀開始。</p>}
          <ol>
            {project.bodies.map((b, i) => (
              <li key={b.id} className={`${b.id === selected ? 'active' : ''}${b.hidden ? ' hidden-body' : ''}`}>
                <button type="button" className="tree-main" onClick={() => s.select(b.id)}>
                  <span className={`op op-${b.op}`}>{OP_LABELS[b.op]}</span>
                  <span className="swatch" style={{ background: b.op === 'add' ? b.color : 'transparent' }} />
                  <span className="tree-name">{b.name}</span>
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
              </li>
            ))}
          </ol>
        </section>

        {body && <Inspector key={body.id} body={body} onDrop={() => dropToBed(body)} />}

        <PrintPanel
          parts={parts}
          analysis={analysis?.buildId === buildId ? analysis : null}
          settings={print}
          onSettingsChange={(p) => {
            setPrint(p);
            writeJson('p3d:print', p);
          }}
          overBed={overBed}
          printerName={PRINTER.name}
          showMarks={showMarks}
          onShowMarksChange={setShowMarks}
        />
      </aside>

      <main className="stage">
        <StudioViewer
          parts={parts}
          tools={tools}
          local={local}
          bodies={project.bodies}
          selected={selected}
          onSelect={s.select}
          onPlace={(id, place) => s.update(id, place)}
          mode={s.mode}
          snap={s.snap}
          bed={PRINTER.bed}
          overBed={overBed}
          fitKey={fitKey}
          marks={showMarks && analysis?.buildId === buildId ? analysis.parts : null}
        />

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
          <button type="button" className="secondary" onClick={() => setFitKey((n) => n + 1)} title="F">
            看全部
          </button>
          {busy && <span className="muted">計算中…</span>}
        </div>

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
            超出 {PRINTER.name} 的成型範圍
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
            <button type="button" className="secondary" onClick={() => downloadBlob(toBinaryStl(parts), `${safeFileName(stamp())}.stl`)} disabled={!parts.length || !!error}>
              匯出 STL
            </button>
            <button type="button" onClick={() => downloadBlob(to3mf(parts), `${safeFileName(stamp())}.3mf`)} disabled={!parts.length || !!error}>
              匯出 3MF
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

function Inspector({ body, onDrop }: { body: Body; onDrop: () => void }) {
  const s = useStudio();
  const id = body.id;
  const shape = body.shape;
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
              onChange={(k, v) => s.update(id, { shape: { ...shape, values: { ...normalizeValues(tpl.params, shape.values), [k]: v } } }, `tpl:${k}`)}
            />
          )}
        </>
      ) : (
        <ParamPanel
          idPrefix="shape-"
          schema={SHAPE_SCHEMAS[shape.kind]}
          values={shapeValues(shape)}
          onChange={(k, v) => s.update(id, { shape: withShapeValue(shape, k, v) }, `shape:${k}`)}
        />
      )}

      <fieldset className="param-group">
        <legend>位置（mm）、角度、縮放</legend>
        <ParamPanel
          idPrefix="place-"
          schema={PLACE_SCHEMA}
          values={placeValues(body)}
          onChange={(k, v) => s.update(id, withPlaceValue(body, k, Number(v)), `place:${k}`)}
        />
      </fieldset>
      <ParamPanel idPrefix="copy-" schema={COPY_SCHEMA} values={copyValues(body)} onChange={(k, v) => s.update(id, withCopyValue(body, k, v), `copy:${k}`)} />

      <div className="sidebar-actions">
        <button type="button" className="secondary" onClick={onDrop}>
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
