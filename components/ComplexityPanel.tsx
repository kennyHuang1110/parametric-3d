'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { buildOnce } from '@/lib/geometry-client';
import type { MeshPart } from '@/lib/geometry-types';
import type { Note } from '@/lib/notes';
import { compare, describe, MODES, suggest, type Complexity, type OptimizeMode, type TunableValues } from '@/lib/relief/complexity';
import type { ParamSchema, Values } from '@/lib/template';

const statsOf = (notes: Note[]): Complexity | null => (notes.find((n) => n.code === 'relief.complexity')?.data as unknown as Complexity | undefined) ?? null;
const fmt = (v: number) => (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(Math.abs(v) < 10 ? 2 : 1));
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Height of the model seen from above, per pixel (mm), and the colour there: flat upward faces painted bottom up. */
function topView(parts: MeshPart[], w: number, h: number, box: { x0: number; y0: number; sx: number; sy: number }, total: number) {
  const z = new Float32Array(w * h), rgb = new Uint8ClampedArray(w * h * 3);
  const faces: { z: number; part: number; p: number[] }[] = [];
  parts.forEach((part, pi) => {
    const P = part.positions, I = part.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      if (Math.abs(P[a + 2] - P[b + 2]) > 1e-4 || Math.abs(P[a + 2] - P[c + 2]) > 1e-4) continue;
      if ((P[b] - P[a]) * (P[c + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[c] - P[a]) <= 0) continue;
      faces.push({ z: P[a + 2], part: pi, p: [P[a], P[a + 1], P[b], P[b + 1], P[c], P[c + 1]] });
    }
  });
  faces.sort((p, q) => p.z - q.z);
  const colors = parts.map((p) => rgbOf(p.color));
  for (const f of faces) {
    // Scan-fill the triangle at pixel centres (no anti-aliasing: the two versions are compared pixel by pixel).
    const X = [0, 2, 4].map((i) => (f.p[i] - box.x0) * box.sx), Y = [1, 3, 5].map((i) => (box.y0 - f.p[i]) * box.sy);
    const y0 = Math.max(0, Math.ceil(Math.min(...Y) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(...Y) - 0.5));
    const shade = 0.72 + 0.28 * Math.min(1, f.z / total);
    for (let py = y0; py <= y1; py++) {
      const yc = py + 0.5;
      let lo = Infinity, hi = -Infinity;
      for (let e = 0; e < 3; e++) {
        const xa = X[e], ya = Y[e], xb = X[(e + 1) % 3], yb = Y[(e + 1) % 3];
        if (ya === yb || yc < Math.min(ya, yb) || yc > Math.max(ya, yb)) continue;
        const x = xa + ((yc - ya) / (yb - ya)) * (xb - xa);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
      for (let px = Math.max(0, Math.ceil(lo - 0.5)); px <= Math.min(w - 1, Math.floor(hi - 0.5)); px++) {
        const k = py * w + px;
        z[k] = f.z;
        rgb.set(colors[f.part].map((ch) => ch * shade), k * 3);
      }
    }
  }
  return { z, rgb };
}

function paint(canvas: HTMLCanvasElement | null, w: number, h: number, pixel: (k: number) => [number, number, number, number]) {
  if (!canvas) return;
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(w, h);
  for (let k = 0; k < w * h; k++) img.data.set(pixel(k), k * 4);
  g.putImageData(img, 0, 0);
}

/**
 * Print complexity of the relief and the three optimising modes. A mode is
 * tried on a separate build: the current model stays as it is while the two
 * are shown side by side with the differences marked, and nothing changes
 * until 套用. After applying, 還原 puts the previous values back.
 */
export default function ComplexityPanel({
  templateId,
  schema,
  values,
  parts,
  notes,
  onApply,
}: {
  templateId: string;
  schema: ParamSchema;
  values: Values;
  parts: MeshPart[];
  notes: Note[];
  onApply: (patch: Values) => void;
}) {
  const now = statsOf(notes);
  const [trial, setTrial] = useState<{ mode: OptimizeMode; patch: Values; parts: MeshPart[]; stats: Complexity; changed: number } | null>(null);
  const [busy, setBusy] = useState<OptimizeMode | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [undo, setUndo] = useState<Values | null>(null);
  const beforeRef = useRef<HTMLCanvasElement>(null), afterRef = useRef<HTMLCanvasElement>(null), diffRef = useRef<HTMLCanvasElement>(null);
  const run = useRef(0);

  // A trial belongs to the values it was made from: any change to them drops it.
  const signature = JSON.stringify({ ...values, image: typeof values.image === 'string' ? values.image.length : 0 });
  useEffect(() => {
    run.current++;
    setTrial(null);
    setBusy(null);
  }, [signature]);

  const tryMode = async (mode: OptimizeMode) => {
    setMessage(null);
    const patch = suggest(values as unknown as TunableValues, mode) as Values;
    if (!Object.keys(patch).length) {
      setTrial(null);
      setMessage(mode === 'fine' ? '精緻優先：照目前的設定，不做任何簡化。' : '目前的設定已經比這個模式更簡單，沒有可以再調的。');
      return;
    }
    const id = ++run.current;
    setBusy(mode);
    const r = await buildOnce(templateId, { ...values, ...patch });
    if (id !== run.current) return; // cancelled, or the values changed meanwhile
    setBusy(null);
    if (!r.ok) return setMessage(`試算失敗：${r.error}`);
    const stats = statsOf(r.issues);
    if (!stats) return setMessage('試算沒有回傳統計');
    setTrial({ mode, patch, parts: r.parts, stats, changed: 0 });
  };

  // Top views of both versions and where they differ.
  const layerH = Number(values.layer) || 0.2;
  useEffect(() => {
    if (!trial || !parts.length) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, top = 0;
    for (const p of [...parts, ...trial.parts]) for (let i = 0; i < p.positions.length; i += 3) {
      x0 = Math.min(x0, p.positions[i]); x1 = Math.max(x1, p.positions[i]);
      y0 = Math.min(y0, p.positions[i + 1]); y1 = Math.max(y1, p.positions[i + 1]);
      top = Math.max(top, p.positions[i + 2]);
    }
    const w = 280, h = Math.max(8, Math.round((w * (y1 - y0)) / (x1 - x0)));
    const box = { x0, y0: y1, sx: w / (x1 - x0), sy: h / (y1 - y0) };
    const a = topView(parts, w, h, box, top), b = topView(trial.parts, w, h, box, top);
    paint(beforeRef.current, w, h, (k) => [a.rgb[k * 3], a.rgb[k * 3 + 1], a.rgb[k * 3 + 2], 255]);
    paint(afterRef.current, w, h, (k) => [b.rgb[k * 3], b.rgb[k * 3 + 1], b.rgb[k * 3 + 2], 255]);
    let changed = 0;
    paint(diffRef.current, w, h, (k) => {
      const d = b.z[k] - a.z[k];
      if (Math.abs(d) < layerH * 0.5) { const g = 40 + Math.round((a.z[k] / top) * 60); return [g, g, g, 255]; }
      changed++;
      return d > 0 ? [80, 170, 255, 255] : [255, 120, 90, 255];
    });
    const share = Math.round((changed / (w * h)) * 1000) / 10;
    setTrial((t) => (t && t.changed !== share ? { ...t, changed: share } : t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trial?.parts, parts, layerH]);

  const rows = useMemo(() => (now && trial ? compare(now, trial.stats) : null), [now, trial]);
  if (!now) return null;
  const label = (k: string) => schema[k]?.label ?? k;
  return (
    <section className="complexity" aria-label="列印複雜度" data-length={(now.length / 1000).toFixed(2)} data-islands={now.maxIslands} data-thin={now.thin.toFixed(2)}>
      <h2>列印複雜度</h2>
      {!trial && (
        <dl className="complexity-now">
          {describe(now).map((r) => (
            <div key={r.key} data-key={r.key}>
              <dt>{r.label}</dt>
              <dd>
                {fmt(r.value)} {r.unit}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="complexity-modes" role="group" aria-label="最佳化模式">
        {MODES.map((m) => (
          <button key={m.id} type="button" className="secondary" data-mode={m.id} title={m.note} aria-pressed={trial?.mode === m.id} disabled={busy !== null} onClick={() => void tryMode(m.id)}>
            {busy === m.id ? '試算中…' : m.label}
          </button>
        ))}
        {busy && (
          <button type="button" className="link" onClick={() => { run.current++; setBusy(null); }}>
            取消
          </button>
        )}
      </div>
      {message && <p className="help" role="status">{message}</p>}
      {trial && rows && (
        <div className="complexity-trial" data-mode={trial.mode} data-changed={trial.changed}>
          <div className="complexity-views">
            <figure>
              <canvas ref={beforeRef} aria-label="目前的模型（俯視）" />
              <figcaption>目前</figcaption>
            </figure>
            <figure>
              <canvas ref={afterRef} aria-label="最佳化後（俯視）" />
              <figcaption>{MODES.find((m) => m.id === trial.mode)!.label}</figcaption>
            </figure>
            <figure>
              <canvas ref={diffRef} aria-label="差異" />
              <figcaption>差異（{trial.changed}% 的面積；藍色變高、橘色變低）</figcaption>
            </figure>
          </div>
          <table>
            <thead>
              <tr>
                <th scope="col">指標</th>
                <th scope="col">目前</th>
                <th scope="col">之後</th>
                <th scope="col">變化</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} data-key={r.key} data-change={r.change === null ? '' : r.change.toFixed(1)}>
                  <td>{r.label}</td>
                  <td>{fmt(r.before)} {r.unit}</td>
                  <td>{fmt(r.after)} {r.unit}</td>
                  <td>{r.change === null ? (r.after === r.before ? '—' : '新增') : Math.abs(r.change) < 0.05 ? '—' : `${r.change > 0 ? '+' : ''}${r.change.toFixed(0)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="help complexity-patch">
            會改的設定：{Object.entries(trial.patch).map(([k, v]) => `${label(k)} ${fmt(Number(values[k]))} → ${fmt(Number(v))}`).join('、')}
          </p>
          <div className="complexity-actions">
            <button
              type="button"
              onClick={() => {
                setUndo(Object.fromEntries(Object.keys(trial.patch).map((k) => [k, values[k]])));
                onApply(trial.patch);
                setMessage(`已套用「${MODES.find((m) => m.id === trial.mode)!.label}」。原圖沒有被改動，按「還原」可回到套用前的設定。`);
              }}
            >
              套用
            </button>
            <button type="button" className="secondary" onClick={() => setTrial(null)}>
              不套用
            </button>
          </div>
        </div>
      )}
      {undo && !trial && (
        <button
          type="button"
          className="link complexity-undo"
          onClick={() => {
            onApply(undo);
            setUndo(null);
            setMessage('已還原到最佳化前的設定。');
          }}
        >
          還原到最佳化前
        </button>
      )}
      <small className="help">這些是模型輪廓的統計，用來比較同一張圖的兩種做法；不是切片後的路徑，也不能換算成精確的列印時間。</small>
    </section>
  );
}
