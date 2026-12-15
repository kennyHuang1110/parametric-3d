'use client';

import { useMemo } from 'react';
import type { ScenePart } from '@/lib/geometry-types';
import { colorBands, DEFAULT_COLORS, layerFrom, snapZ, suggestHeights, type ColorPlan } from '@/lib/studio/colors';

/** Colour by part or by height, with the layer table for the slicer. */
export default function ColorPanel({ plan, parts, onChange }: { plan: ColorPlan | undefined; parts: ScenePart[]; onChange: (p: ColorPlan) => void }) {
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
