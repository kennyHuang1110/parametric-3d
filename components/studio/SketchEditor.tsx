'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  circleLoop,
  closestOnSegment,
  lLoop,
  polygonLoop,
  rectLoop,
  roundLoop,
  starLoop,
  type Loop,
  type SketchPt,
} from '@/lib/studio/sketch';

interface Props {
  name: string;
  loops: Loop[];
  /** Commit a change (one undo step per key within a second). */
  onChange: (loops: Loop[], key?: string) => void;
  /** Outlines of what's already there, where it meets the sketch plane. */
  refs: [number, number][][];
  revolve: boolean;
  onClose: () => void;
}

type View = { cx: number; cy: number; k: number }; // centre in mm, px per mm
type Sel = { loop: number; pt: number } | null;
type Drag =
  | { kind: 'pt'; loop: number; pt: number; moved: boolean }
  | { kind: 'pan'; sx: number; sy: number; view: View; moved: boolean }
  | null;

const HIT = 9; // px
const GRIDS = [0.5, 1, 2, 5, 10];
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * 2D sketch editor: click to add points, drag them, click an edge to insert
 * one, give corners a radius. Y points up, like the body's own XY plane.
 */
export default function SketchEditor({ name, loops, onChange, refs, revolve, onClose }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 600, h: 500, measured: false });
  const [view, setView] = useState<View>({ cx: 0, cy: 0, k: 6 });
  const [draft, setDraft] = useState<Loop[]>(loops);
  const [active, setActive] = useState(0);
  const [sel, setSel] = useState<Sel>(null);
  const [grid, setGrid] = useState(1);
  const [snap, setSnap] = useState(true);
  const drag = useRef<Drag>(null);
  const [dragging, setDragging] = useState(false);

  // Follow outside changes (undo, numeric edits) unless a drag is in progress.
  useEffect(() => {
    if (!drag.current) setDraft(loops);
  }, [loops]);
  const loopCount = draft.length;
  useEffect(() => {
    if (active >= loopCount) setActive(Math.max(0, loopCount - 1));
  }, [active, loopCount]);

  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth || 600, h: el.clientHeight || 500, measured: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  const toPx = useCallback((x: number, y: number): [number, number] => [size.w / 2 + (x - view.cx) * view.k, size.h / 2 - (y - view.cy) * view.k], [size, view]);
  const toMm = useCallback((px: number, py: number): [number, number] => [view.cx + (px - size.w / 2) / view.k, view.cy - (py - size.h / 2) / view.k], [size, view]);

  const fit = useCallback(() => {
    const pts = [...draft.flat().map(([x, y]) => [x, y]), ...refs.flat()];
    if (!pts.length) return setView({ cx: 0, cy: 0, k: 6 });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const w = Math.max(10, x1 - x0), h = Math.max(10, y1 - y0);
    setView({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k: Math.min((size.w * 0.75) / w, (size.h * 0.75) / h, 60) });
  }, [draft, refs, size]);
  // Frame the sketch once the editor knows its size, and again when the
  // outline of the face underneath arrives, unless the user moved the view.
  const fitted = useRef(0);
  const userMoved = useRef(false);
  useEffect(() => {
    if (!size.measured || userMoved.current) return;
    const stage = refs.length ? 2 : 1;
    if (fitted.current >= stage) return;
    fitted.current = stage;
    fit();
  }, [size, refs, fit]);

  const commit = (next: Loop[], key?: string) => {
    setDraft(next);
    onChange(next, key);
  };
  const setPt = (loops: Loop[], l: number, i: number, p: SketchPt) => loops.map((lp, li) => (li === l ? lp.map((q, qi) => (qi === i ? p : q)) : lp));

  /** Snap a point (mm): nearby vertices first, then lining up with neighbours, then the grid. */
  const snapPt = (x: number, y: number, skip?: { loop: number; pt: number }): [number, number] => {
    const tol = HIT / view.k;
    let best: [number, number] | null = null, bd = tol;
    const consider = (px: number, py: number) => {
      const d = Math.hypot(px - x, py - y);
      if (d < bd) { bd = d; best = [px, py]; }
    };
    for (const r of refs) for (const [px, py] of r) consider(px, py);
    draft.forEach((lp, li) => lp.forEach(([px, py], pi) => (skip && li === skip.loop && pi === skip.pt ? null : consider(px, py))));
    consider(0, 0);
    if (best) return best;
    let sx = snap ? Math.round(x / grid) * grid : x;
    let sy = snap ? Math.round(y / grid) * grid : y;
    if (skip) {
      const lp = draft[skip.loop];
      for (const q of [lp[(skip.pt + lp.length - 1) % lp.length], lp[(skip.pt + 1) % lp.length]]) {
        if (!q || lp.length < 2) continue;
        if (Math.abs(q[0] - x) < tol * 0.7) sx = q[0];
        if (Math.abs(q[1] - y) < tol * 0.7) sy = q[1];
      }
    }
    return [round2(sx), round2(sy)];
  };

  const eventMm = (e: React.PointerEvent | React.WheelEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };

  const hitPoint = (px: number, py: number): Sel => {
    // Active loop first, so overlapping points pick the one being edited.
    const order = [active, ...draft.map((_, i) => i).filter((i) => i !== active)];
    for (const l of order) {
      const lp = draft[l];
      if (!lp) continue;
      for (let i = lp.length - 1; i >= 0; i--) {
        const [qx, qy] = toPx(lp[i][0], lp[i][1]);
        if (Math.hypot(qx - px, qy - py) <= HIT) return { loop: l, pt: i };
      }
    }
    return null;
  };

  const hitEdge = (px: number, py: number) => {
    const lp = draft[active];
    if (!lp || lp.length < 2) return null;
    let best: { i: number; q: [number, number] } | null = null, bd = HIT;
    for (let i = 0; i < lp.length; i++) {
      const a = toPx(lp[i][0], lp[i][1]), b = toPx(lp[(i + 1) % lp.length][0], lp[(i + 1) % lp.length][1]);
      const c = closestOnSegment([px, py], a, b);
      if (c.dist < bd && c.t > 0.05 && c.t < 0.95) {
        bd = c.dist;
        best = { i, q: c.q };
      }
    }
    return best;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const { px, py } = eventMm(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (e.button === 0 && !e.shiftKey) {
      const h = hitPoint(px, py);
      if (h) {
        setActive(h.loop);
        setSel(h);
        drag.current = { kind: 'pt', loop: h.loop, pt: h.pt, moved: false };
        setDragging(true);
        return;
      }
    }
    drag.current = { kind: 'pan', sx: px, sy: py, view, moved: false };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const { px, py } = eventMm(e);
    if (d.kind === 'pan') {
      if (!d.moved && Math.hypot(px - d.sx, py - d.sy) < 4) return;
      d.moved = true;
      userMoved.current = true;
      setView({ ...d.view, cx: d.view.cx - (px - d.sx) / d.view.k, cy: d.view.cy + (py - d.sy) / d.view.k });
    } else {
      d.moved = true;
      const [x, y] = snapPt(...toMm(px, py), { loop: d.loop, pt: d.pt });
      setDraft((cur) => setPt(cur, d.loop, d.pt, [x, y, cur[d.loop][d.pt][2]]));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d) return;
    if (d.kind === 'pt') {
      if (d.moved) commit(draft);
      return;
    }
    if (d.moved || e.button !== 0) return;
    // A click on empty paper: insert on an edge, or add a point.
    const { px, py } = eventMm(e);
    const edge = hitEdge(px, py);
    if (edge) {
      const [x, y] = snapPt(...toMm(...edge.q));
      const lp = [...draft[active]];
      lp.splice(edge.i + 1, 0, [x, y, 0]);
      commit(draft.map((l, i) => (i === active ? lp : l)));
      setSel({ loop: active, pt: edge.i + 1 });
      return;
    }
    const [x, y] = snapPt(...toMm(px, py));
    if (!draft.length) {
      commit([[[x, y, 0]]]);
      setActive(0);
      setSel({ loop: 0, pt: 0 });
      return;
    }
    const lp = [...(draft[active] ?? [])];
    const at = sel && sel.loop === active ? sel.pt + 1 : lp.length;
    lp.splice(at, 0, [x, y, 0]);
    commit(draft.map((l, i) => (i === active ? lp : l)));
    setSel({ loop: active, pt: at });
  };

  const onWheel = (e: React.WheelEvent) => {
    const { px, py } = eventMm(e);
    const [mx, my] = toMm(px, py);
    userMoved.current = true;
    const k = Math.max(0.3, Math.min(200, view.k * Math.exp(-e.deltaY * 0.0015)));
    // Keep the point under the cursor where it is.
    setView({ k, cx: mx - (px - size.w / 2) / k, cy: my + (py - size.h / 2) / k });
  };

  const deletePoint = useCallback(() => {
    if (!sel) return;
    const lp = draft[sel.loop].filter((_, i) => i !== sel.pt);
    const next = lp.length ? draft.map((l, i) => (i === sel.loop ? lp : l)) : draft.filter((_, i) => i !== sel.loop);
    commit(next);
    setSel(lp.length ? { loop: sel.loop, pt: Math.max(0, sel.pt - 1) } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, draft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deletePoint();
      } else if (e.key === 'Escape') {
        if (sel) setSel(null);
        else onClose();
      } else if (e.key === 'Enter') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deletePoint, sel, onClose]);

  /* ---------- Drawing ---------- */

  const gridLines = useMemo(() => {
    let step = grid;
    while (step * view.k < 8) step *= step < 1 ? 2 : 5;
    const major = step * 10;
    const [x0, y1] = toMm(0, 0), [x1, y0] = toMm(size.w, size.h);
    const minor: string[] = [], majorL: string[] = [];
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
      const [px] = toPx(x, 0);
      (Math.abs(x / major - Math.round(x / major)) < 1e-6 ? majorL : minor).push(`M${px} 0V${size.h}`);
    }
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
      const [, py] = toPx(0, y);
      (Math.abs(y / major - Math.round(y / major)) < 1e-6 ? majorL : minor).push(`M0 ${py}H${size.w}`);
    }
    return { minor: minor.join(''), major: majorL.join(''), step };
  }, [grid, view, size, toMm, toPx]);

  const path = (poly: [number, number][]) => (poly.length ? 'M' + poly.map(([x, y]) => toPx(x, y).map((v) => v.toFixed(1)).join(' ')).join('L') + 'Z' : '');
  const shapePath = draft.filter((l) => l.length >= 3).map((l) => path(roundLoop(l))).join('');
  const [ox, oy] = toPx(0, 0);
  const selPt = sel ? draft[sel.loop]?.[sel.pt] : undefined;

  const addLoop = (l: Loop) => {
    const [cx, cy] = [round2(Math.round(view.cx / grid) * grid), round2(Math.round(view.cy / grid) * grid)];
    const moved = l.map(([x, y, r]) => [round2(x + cx), round2(y + cy), r] as SketchPt);
    const next = [...draft, moved];
    commit(next);
    setActive(next.length - 1);
    setSel(null);
  };

  const editSel = (i: 0 | 1 | 2, v: number) => {
    if (!sel || !selPt || !Number.isFinite(v)) return;
    const p = [...selPt] as SketchPt;
    p[i] = i === 2 ? Math.max(0, v) : v;
    commit(setPt(draft, sel.loop, sel.pt, p), `pt:${sel.loop}:${sel.pt}:${i}`);
  };

  return (
    <div className="sketch-editor" role="dialog" aria-label={`編輯草圖：${name}`}>
      <div className="sketch-paper">
        <svg
          ref={svgRef}
          className={dragging ? 'dragging' : ''}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onWheel={onWheel}
          onContextMenu={(e) => e.preventDefault()}
        >
          <path d={gridLines.minor} className="sk-grid" />
          <path d={gridLines.major} className="sk-grid-major" />
          {revolve && <rect x={0} y={0} width={Math.max(0, ox)} height={size.h} className="sk-dead" />}
          <path d={`M0 ${oy}H${size.w}`} className="sk-axis-x" />
          <path d={`M${ox} 0V${size.h}`} className={revolve ? 'sk-axis-rev' : 'sk-axis-y'} />
          {revolve && (
            <text x={ox + 6} y={16} className="sk-label">
              旋轉軸
            </text>
          )}
          {refs.map((r, i) => (
            <path key={`ref${i}`} d={path(r)} className="sk-ref" />
          ))}
          <path d={shapePath} className="sk-fill" fillRule="evenodd" />
          {draft.map((lp, li) => (
            <g key={li} className={li === active ? 'sk-loop active' : 'sk-loop'}>
              {lp.length >= 2 && <path d={path(lp.map(([x, y]) => [x, y]))} className="sk-poly" />}
              {li === active &&
                lp.length >= 2 &&
                lp.map((p, i) => {
                  const q = lp[(i + 1) % lp.length];
                  if (lp.length === 2 && i === 1) return null;
                  const [ax, ay] = toPx(p[0], p[1]), [bx, by] = toPx(q[0], q[1]);
                  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
                  if (Math.hypot(bx - ax, by - ay) < 40) return null;
                  return (
                    <text key={`len${i}`} x={(ax + bx) / 2} y={(ay + by) / 2 - 5} className="sk-len">
                      {len.toFixed(len < 10 ? 1 : 0)}
                    </text>
                  );
                })}
              {lp.map((p, i) => {
                const [x, y] = toPx(p[0], p[1]);
                const on = sel?.loop === li && sel.pt === i;
                return (
                  <g key={i}>
                    <circle cx={x} cy={y} r={on ? 6 : 4.5} className={on ? 'sk-pt on' : 'sk-pt'} />
                    {p[2] > 0 && li === active && (
                      <text x={x + 8} y={y + 14} className="sk-r">
                        R{p[2]}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        <p className="sketch-hint">
          點空白處加點（接在選取的點後面）・拖曳點移動・點線段插點・Delete 刪點・拖曳空白處平移・滾輪縮放
          {refs.length > 0 && '・虛線是這個平面上已有的形狀，可以吸附'}
        </p>
      </div>

      <div className="sketch-side">
        <h2>草圖：{name}</h2>
        <div className="field">
          <span className="label">輪廓（內圈會變成洞）</span>
          <ol className="sketch-loops">
            {draft.map((lp, i) => (
              <li key={i} className={i === active ? 'active' : ''}>
                <button type="button" className="tree-main" onClick={() => { setActive(i); setSel(null); }}>
                  輪廓 {i + 1}（{lp.length} 點）
                </button>
                <button type="button" className="link danger" onClick={() => { commit(draft.filter((_, j) => j !== i)); setSel(null); }}>
                  刪
                </button>
              </li>
            ))}
          </ol>
          <div className="sketch-presets">
            <button type="button" className="secondary" onClick={() => addLoop(rectLoop(30, 20))}>矩形</button>
            <button type="button" className="secondary" onClick={() => addLoop(circleLoop(20))}>圓</button>
            <button type="button" className="secondary" onClick={() => addLoop(polygonLoop(6, 24))}>六角形</button>
            <button type="button" className="secondary" onClick={() => addLoop(starLoop(5, 30))}>星形</button>
            <button type="button" className="secondary" onClick={() => addLoop(lLoop(30, 20, 6))}>L 形</button>
            <button type="button" className="secondary" onClick={() => { commit([...draft, []]); setActive(draft.length); setSel(null); }}>空白</button>
          </div>
        </div>

        {selPt ? (
          <fieldset className="param-group">
            <legend>選取的點</legend>
            <div className="sketch-xyr">
              {(['X', 'Y', '圓角 R'] as const).map((label, i) => (
                <label key={label}>
                  <span>{label}</span>
                  <input type="number" step={i === 2 ? 0.5 : grid} value={selPt[i]} onChange={(e) => editSel(i as 0 | 1 | 2, parseFloat(e.target.value))} />
                </label>
              ))}
            </div>
            <div className="sidebar-actions">
              <button type="button" className="link danger" onClick={deletePoint}>刪除這個點</button>
            </div>
          </fieldset>
        ) : (
          <p className="muted">點一個點可以改座標和圓角。</p>
        )}

        <div className="field">
          <span className="label">格線</span>
          <div className="segmented">
            {GRIDS.map((g) => (
              <button key={g} type="button" className={g === grid ? 'on' : 'secondary'} onClick={() => setGrid(g)}>
                {g}
              </button>
            ))}
          </div>
          <label className="field-check">
            <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
            <span>對齊格線（{grid} mm）</span>
          </label>
        </div>
        <div className="sidebar-actions">
          <button type="button" className="secondary" onClick={fit}>看全部</button>
          <button type="button" onClick={onClose}>完成</button>
        </div>
      </div>
    </div>
  );
}
