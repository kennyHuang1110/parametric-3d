'use client';

import { useMemo, useState } from 'react';
import type { ScenePart } from '@/lib/geometry-types';
import type { Project } from '@/lib/studio/types';
import { colorLabel, replaceColor, swapColors, usedColors } from '@/lib/swatches';
import { SwatchRow } from '../ColorField';
import { colorBands, DEFAULT_COLORS, layerFrom, snapZ, suggestHeights, type ColorPlan } from '@/lib/studio/colors';

/** Colour by part or by height, with the layer table for the slicer. */
export default function ColorPanel({
  plan,
  parts,
  onChange,
  project,
  onProject,
}: {
  plan: ColorPlan | undefined;
  parts: ScenePart[];
  onChange: (p: ColorPlan) => void;
  /** With these, the panel lists the colours in use and can replace or swap them (one undo step each). */
  project?: Project;
  onProject?: (p: Project) => void;
}) {
  const p = plan ?? DEFAULT_COLORS;
  const set = (patch: Partial<ColorPlan>) => onChange({ ...p, ...patch });
  const suggested = useMemo(() => (p.mode === 'height' ? suggestHeights(parts, p) : []), [parts, p]);
  const top = useMemo(() => parts.reduce((m, q) => {
    for (let i = 2; i < q.positions.length; i += 3) m = Math.max(m, q.positions[i]);
    return m;
  }, 0), [parts]);
  const bands = colorBands(p);
  const used = new Set(p.changes.map((c) => snapZ(p, c.z)));

  return (
    <section className="color-plan" aria-label="多色">
      <h2>多色</h2>
      <div className="segmented" role="group" aria-label="分色方式">
        <button type="button" className={p.mode === 'parts' ? 'on' : 'secondary'} onClick={() => set({ mode: 'parts' })}>
          依部件分色
        </button>
        <button type="button" className={p.mode === 'height' ? 'on' : 'secondary'} onClick={() => set({ mode: 'height' })}>
          依高度換色
        </button>
      </div>
      {project && onProject && <UsedColors project={project} onProject={onProject} />}
      {p.mode === 'parts' ? (
        <p className="help">每個「加上」的物件（和圖片的另一色）是一個部件，用自己的顏色。匯出 3MF 後在切片軟體幫每個部件指定線材，AMS 會自動換料。</p>
      ) : (
        <>
          <p className="help">整個模型從底部用「底色」，到指定高度換下一個顏色。高度會對齊列印層。匯出 3MF 時按高度切成幾段，每段一個部件，可以直接用 AMS；也可以照下表在切片軟體的圖層滑桿上手動加換色。</p>
          <div className="field field-color">
            <label htmlFor="color-base">底色</label>
            <input id="color-base" type="color" value={p.base} onChange={(e) => set({ base: e.target.value })} />
          </div>
          <ol className="color-changes">
            {p.changes.map((c, i) => (
              <li key={i}>
                <label>
                  <span>Z</span>
                  <input
                    type="number"
                    step={p.layerH}
                    min={p.firstH}
                    aria-label={`第 ${i + 1} 個換色高度`}
                    value={c.z}
                    onChange={(e) => Number.isFinite(e.target.valueAsNumber) && set({ changes: p.changes.map((q, k) => (k === i ? { ...q, z: e.target.valueAsNumber } : q)) })}
                    onBlur={() => set({ changes: p.changes.map((q, k) => (k === i ? { ...q, z: snapZ(p, q.z) } : q)) })}
                  />
                  <span>mm</span>
                </label>
                <input type="color" aria-label={`第 ${i + 1} 個換色顏色`} value={c.color} onChange={(e) => set({ changes: p.changes.map((q, k) => (k === i ? { ...q, color: e.target.value } : q)) })} />
                <button type="button" className="link danger" onClick={() => set({ changes: p.changes.filter((_, k) => k !== i) })}>
                  刪除
                </button>
              </li>
            ))}
          </ol>
          <div className="color-add">
            <button type="button" className="secondary" onClick={() => set({ changes: [...p.changes, { z: snapZ(p, top / 2 || 1), color: '#f2c14e' }] })}>
              ＋ 換色高度
            </button>
            {suggested.filter((z) => !used.has(z)).map((z) => (
              <button key={z} type="button" className="secondary chip" title="模型在這個高度有一層平台" onClick={() => set({ changes: [...p.changes, { z, color: '#f2c14e' }] })}>
                {z} mm
              </button>
            ))}
          </div>
          <div className="color-layers">
            <label>
              首層 <input type="number" step={0.02} min={0.04} max={1} value={p.firstH} aria-label="首層高度" onChange={(e) => Number.isFinite(e.target.valueAsNumber) && set({ firstH: e.target.valueAsNumber })} /> mm
            </label>
            <label>
              層高 <input type="number" step={0.02} min={0.04} max={1} value={p.layerH} aria-label="層高" onChange={(e) => Number.isFinite(e.target.valueAsNumber) && set({ layerH: e.target.valueAsNumber })} /> mm
            </label>
          </div>
          {bands.length > 1 && (
            <table className="layer-table" aria-label="換色層">
              <tbody>
                {bands.map((b, i) => (
                  <tr key={i}>
                    <td>
                      <span className="swatch" style={{ background: b.color }} />
                    </td>
                    <td>{i === 0 ? '第 1 層起' : `第 ${layerFrom(p, b.z0)} 層起`}</td>
                    <td>
                      Z {Number.isFinite(b.z0) ? b.z0.toFixed(2) : '0'}–{Number.isFinite(b.z1) ? b.z1.toFixed(2) : '頂'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}

/** The colours in use: replace one everywhere, or swap the two most used. */
function UsedColors({ project, onProject }: { project: Project; onProject: (p: Project) => void }) {
  const used = useMemo(() => usedColors(project), [project]);
  const [editing, setEditing] = useState<number | null>(null);
  if (!used.length) return null;
  return (
    <div className="used-colors">
      <div className="used-head">
        <h3>目前用到的顏色</h3>
        {used.length >= 2 && (
          <button type="button" className="secondary" title={`${colorLabel(used[0].color)} 和 ${colorLabel(used[1].color)} 對調`} onClick={() => onProject(swapColors(project, used[0].color, used[1].color))}>
            ⇄ 交換主副色
          </button>
        )}
      </div>
      <ul>
        {used.map((u, i) => (
          <li key={u.color} data-used={u.color}>
            <div className="used-row">
              <span className="swatch" style={{ background: u.color }} />
              <span className="used-name">{colorLabel(u.color)}</span>
              <code>{u.color.toUpperCase()}</code>
              <span className="used-where" title={u.where.join('、')}>
                {u.count > 1 ? `${u.count} 處` : u.where[0]}
              </span>
              <button type="button" className="link" aria-expanded={editing === i} aria-label={`替換 ${colorLabel(u.color)} ${u.color.toUpperCase()}`} onClick={() => setEditing(editing === i ? null : i)}>
                替換
              </button>
            </div>
            {editing === i && (
              <div className="used-edit">
                <SwatchRow
                  value={u.color}
                  label={`把 ${colorLabel(u.color)} 換成`}
                  onPick={(c) => {
                    onProject(replaceColor(project, u.color, c));
                    setEditing(null);
                  }}
                />
                <label className="used-custom">
                  自訂色碼
                  <input type="color" aria-label="自訂替換顏色" defaultValue={u.color} onBlur={(e) => { if (e.target.value !== u.color) { onProject(replaceColor(project, u.color, e.target.value)); setEditing(null); } }} />
                </label>
              </div>
            )}
          </li>
        ))}
      </ul>
      <small className="help">替換會改掉所有用到這個顏色的地方，按復原（Ctrl+Z）一次就回來。物件分組和換色高度不會動。</small>
    </div>
  );
}
