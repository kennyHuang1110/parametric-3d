'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  axisEdges,
  circleLoop,
  closestOnSegment,
  dimsAfterDelete,
  dimsAfterInsert,
  dimsAfterLoopDelete,
  edgeLength,
  lLoop,
  loopArea,
  polygonLoop,
  rectLoop,
  roundLoop,
  solveSketch,
  starLoop,
  type Dim,
  type Loop,
  type SketchPt,
} from '@/lib/studio/sketch';

export interface SketchData {
  loops: Loop[];
  dims: Dim[];
}

interface Props {
  name: string;
  sketch: SketchData;
  /** Commit a change (one undo step per key within a second). */
  onChange: (next: SketchData, key?: string) => void;
  /** Outlines of what's already there, where it meets the sketch plane. */
  refs: [number, number][][];
  revolve: boolean;
  onClose: () => void;
}

type View = { cx: number; cy: number; k: number }; // centre in mm, px per mm
type Sel = { loop: number; pt: number } | null;
type Drag =
  | { kind: 'pt'; loop: number; pt: number; moved: boolean; start: Loop[] }
  | { kind: 'pan'; sx: number; sy: number; view: View; moved: boolean }
  | null;
/** The inline number box on the drawing: an edge length or a corner radius. */
type Inline = { kind: 'len'; loop: number; edge: number; x: number; y: number } | { kind: 'r'; loop: number; pt: number; x: number; y: number } | null;

const HIT = 9; // px
const GRIDS = [0.5, 1, 2, 5, 10];
const CONFLICT = 0.02; // mm left over after solving = dimensions fight
const round2 = (v: number) => Math.round(v * 100) / 100;
const fmtLen = (v: number) => String(Math.round(v * 100) / 100);

/**
 * 2D sketch editor: click to add points, drag them, click an edge to insert
 * one, give corners a radius, type an edge's length to lock it. Y points up,
 * like the body's own XY plane.
 */
export default function SketchEditor({ name, sketch, onChange, refs, revolve, onClose }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 600, h: 500, measured: false });
  const [view, setView] = useState<View>({ cx: 0, cy: 0, k: 6 });
  const [draft, setDraft] = useState<Loop[]>(sketch.loops);
  const [dims, setDims] = useState<Dim[]>(sketch.dims);
  const [active, setActive] = useState(0);
  const [sel, setSel] = useState<Sel>(null);
  const [grid, setGrid] = useState(1);
  const [snap, setSnap] = useState(true);
  const [inline, setInlineState] = useState<Inline>(null);
  // The open inline box, read synchronously so Enter-then-blur applies once.
  const inlineRef = useRef<Inline>(null);
  const setInline = (v: Inline) => {
    inlineRef.current = v;
    setInlineState(v);
  };
  const [warn, setWarn] = useState<string | null>(null);
  const drag = useRef<Drag>(null);
  const [dragging, setDragging] = useState(false);

  // Follow outside changes (undo, numeric edits) unless a drag is in progress.
  useEffect(() => {
    if (drag.current) return;
    setDraft(sketch.loops);
    setDims(sketch.dims);
  }, [sketch]);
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

  const fit = useCallback((loops?: Loop[]) => {
    const pts = [...(loops ?? draft).flat().map(([x, y]) => [x, y]), ...refs.flat()];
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

  const commit = (loops: Loop[], nextDims: Dim[] = dims, key?: string) => {
    setDraft(loops);
    setDims(nextDims);
    setWarn(null);
    onChange({ loops, dims: nextDims }, key);
  };
  const setPt = (loops: Loop[], l: number, i: number, p: SketchPt) => loops.map((lp, li) => (li === l ? lp.map((q, qi) => (qi === i ? p : q)) : lp));
  const loopHasDims = (l: number) => dims.some((d) => d.loop === l);

  /**
   * Re-fit the other points around a moved point so locked lengths hold and
   * straight (horizontal / vertical) edges stay straight. null = impossible.
   */
  const settle = (loops: Loop[], dimsNow: Dim[], pinned: { loop: number; pt: number }, axisFrom: Loop[]) => {
    if (!dimsNow.some((d) => d.loop === pinned.loop)) return loops;
    const r = solveSketch(loops, dimsNow, [pinned], axisEdges(axisFrom).filter((e) => e.loop === pinned.loop));
    return r.err > CONFLICT ? null : r.loops;
  };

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

  const eventPx = (e: React.PointerEvent | React.WheelEvent) => {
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
    if (inline) return;
    const { px, py } = eventPx(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (e.button === 0 && !e.shiftKey) {
      const h = hitPoint(px, py);
      if (h) {
        setActive(h.loop);
        setSel(h);
        drag.current = { kind: 'pt', loop: h.loop, pt: h.pt, moved: false, start: draft };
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
    const { px, py } = eventPx(e);
    if (d.kind === 'pan') {
      if (!d.moved && Math.hypot(px - d.sx, py - d.sy) < 4) return;
      d.moved = true;
      userMoved.current = true;
      setView({ ...d.view, cx: d.view.cx - (px - d.sx) / d.view.k, cy: d.view.cy + (py - d.sy) / d.view.k });
    } else {
      d.moved = true;
      const [x, y] = snapPt(...toMm(px, py), { loop: d.loop, pt: d.pt });
      setDraft((cur) => {
        const moved = setPt(cur, d.loop, d.pt, [x, y, cur[d.loop][d.pt][2]]);
        // Alt drags freely; otherwise locked lengths and straight edges follow.
        if (e.altKey) return moved;
        return settle(moved, dims, { loop: d.loop, pt: d.pt }, d.start) ?? cur;
      });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d) return;
    if (d.kind === 'pt') {
      if (!d.moved) return;
      // Free (Alt) drags can break locked lengths: drop the ones that no longer hold.
      const kept = dims.filter((dm) => Math.abs(edgeLength(draft[dm.loop] ?? [], dm.edge) - dm.len) < CONFLICT);
      commit(draft, kept);
      if (kept.length < dims.length) setWarn('自由拖曳改變了已鎖定的長度，那些尺寸已解除');
      return;
    }
    if (d.moved || e.button !== 0) return;
    // A click on empty paper: insert on an edge, or add a point.
    const { px, py } = eventPx(e);
    const edge = hitEdge(px, py);
    if (edge) {
      const [x, y] = snapPt(...toMm(...edge.q));
      const lp = [...draft[active]];
      lp.splice(edge.i + 1, 0, [x, y, 0]);
      commit(draft.map((l, i) => (i === active ? lp : l)), dimsAfterInsert(dims, active, edge.i + 1, draft[active].length));
      setSel({ loop: active, pt: edge.i + 1 });
      return;
    }
    const [x, y] = snapPt(...toMm(px, py));
    if (!draft.length) {
      commit([[[x, y, 0]]], []);
      setActive(0);
      setSel({ loop: 0, pt: 0 });
      return;
    }
    const lp = [...(draft[active] ?? [])];
    const at = sel && sel.loop === active ? sel.pt + 1 : lp.length;
    lp.splice(at, 0, [x, y, 0]);
    commit(draft.map((l, i) => (i === active ? lp : l)), dimsAfterInsert(dims, active, at, lp.length - 1));
    setSel({ loop: active, pt: at });
  };

  const onWheel = (e: React.WheelEvent) => {
    const { px, py } = eventPx(e);
    const [mx, my] = toMm(px, py);
    userMoved.current = true;
    const k = Math.max(0.3, Math.min(200, view.k * Math.exp(-e.deltaY * 0.0015)));
    // Keep the point under the cursor where it is.
    setView({ k, cx: mx - (px - size.w / 2) / k, cy: my + (py - size.h / 2) / k });
  };

  const deletePoint = useCallback(() => {
    if (!sel) return;
    const old = draft[sel.loop];
    const lp = old.filter((_, i) => i !== sel.pt);
    if (lp.length) commit(draft.map((l, i) => (i === sel.loop ? lp : l)), dimsAfterDelete(dims, sel.loop, sel.pt, old.length));
    else commit(draft.filter((_, i) => i !== sel.loop), dimsAfterLoopDelete(dims, sel.loop));
    setSel(lp.length ? { loop: sel.loop, pt: Math.max(0, sel.pt - 1) } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, draft, dims]);

  const deleteLoop = (l: number) => {
    commit(draft.filter((_, j) => j !== l), dimsAfterLoopDelete(dims, l));
    setSel(null);
  };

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

  /* ---------- Dimensions ---------- */

  /** Lock edge `edge` of loop `l` at `len` mm, moving the rest to fit (its start point stays). */
  const setLength = (l: number, edge: number, len: number) => {
    if (!(len > 0) || !draft[l]) return;
    const nextDims = [...dims.filter((d) => !(d.loop === l && d.edge === edge)), { loop: l, edge, len: round2(len) }];
    const r = solveSketch(draft, nextDims, [{ loop: l, pt: edge }], axisEdges(draft).filter((e) => e.loop === l));
    if (r.err > CONFLICT) {
      setWarn(`${fmtLen(len)} mm 跟其他鎖定的尺寸（或水平／垂直的邊）衝突，沒有套用。先解除其中一個尺寸再試。`);
      return;
    }
    commit(r.loops, nextDims, `len:${l}:${edge}`);
    // A bigger size can push points off the paper: frame them again.
    const off = r.loops.flat().some(([x, y]) => {
      const [px, py] = toPx(x, y);
      return px < 10 || py < 10 || px > size.w - 10 || py > size.h - 10;
    });
    if (off) fit(r.loops);
  };
  const unlock = (l: number, edge: number) => commit(draft, dims.filter((d) => !(d.loop === l && d.edge === edge)));

  const setRadius = (l: number, pt: number, r: number) => {
    const p = draft[l]?.[pt];
    if (!p || !Number.isFinite(r)) return;
    commit(setPt(draft, l, pt, [p[0], p[1], Math.max(0, round2(r))]), dims, `r:${l}:${pt}`);
  };

  const applyInline = (raw: string) => {
    const v = parseFloat(raw);
    const it = inlineRef.current;
    setInline(null);
    if (!it || !Number.isFinite(v)) return;
    if (it.kind === 'len') setLength(it.loop, it.edge, v);
    else setRadius(it.loop, it.pt, v);
  };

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
  const activeDims = dims.filter((d) => d.loop === active).sort((a, b) => a.edge - b.edge);
  const stop = (e: React.PointerEvent) => e.stopPropagation();

  const addLoop = (l: Loop) => {
    const [cx, cy] = [round2(Math.round(view.cx / grid) * grid), round2(Math.round(view.cy / grid) * grid)];
    const moved = l.map(([x, y, r]) => [round2(x + cx), round2(y + cy), r] as SketchPt);
    const next = [...draft, moved];
    commit(next, dims);
    setActive(next.length - 1);
    setSel(null);
  };

  /** Typing a point's X / Y moves it like a drag (locked lengths follow). */
  const editSel = (i: 0 | 1 | 2, v: number) => {
    if (!sel || !selPt || !Number.isFinite(v)) return;
    if (i === 2) return setRadius(sel.loop, sel.pt, v);
    const p = [...selPt] as SketchPt;
    p[i] = v;
    const moved = setPt(draft, sel.loop, sel.pt, p);
    const settled = settle(moved, dims, sel, draft);
    if (!settled) {
      setWarn('這個位置跟鎖定的尺寸衝突，沒有套用。');
      return;
    }
    commit(settled, dims, `pt:${sel.loop}:${sel.pt}:${i}`);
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
                  if (lp.length === 2 && i === 1) return null;
                  const q = lp[(i + 1) % lp.length];
                  const [ax, ay] = toPx(p[0], p[1]), [bx, by] = toPx(q[0], q[1]);
                  const locked = dims.find((d) => d.loop === li && d.edge === i);
                  if (!locked && Math.hypot(bx - ax, by - ay) < 40) return null;
                  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
                  // Label just outside the edge's midpoint (counter-clockwise loops have the outside on the right).
                  const ex = bx - ax, ey = by - ay, el = Math.hypot(ex, ey) || 1;
                  const side = loopArea(lp) > 0 ? -1 : 1;
                  const lx = (ax + bx) / 2 + (side * ey / el) * 12, ly = (ay + by) / 2 - (side * ex / el) * 12 + 4;
                  return (
                    <text
                      key={`len${i}`}
                      x={lx}
                      y={ly}
                      className={locked ? 'sk-len locked' : 'sk-len'}
                      onPointerDown={stop}
                      onClick={() => setInline({ kind: 'len', loop: li, edge: i, x: lx, y: ly })}
                    >
                      {locked ? `🔒${fmtLen(locked.len)}` : len.toFixed(len < 10 ? 1 : 0)}
                    </text>
                  );
                })}
              {lp.map((p, i) => {
                const [x, y] = toPx(p[0], p[1]);
                const on = sel?.loop === li && sel.pt === i;
                return (
                  <g key={i}>
                    <circle cx={x} cy={y} r={on ? 6 : 4.5} className={on ? 'sk-pt on' : 'sk-pt'} />
                    {li === active && (p[2] > 0 || on) && (
                      <text x={x + 8} y={y + 16} className="sk-r" onPointerDown={stop} onClick={() => setInline({ kind: 'r', loop: li, pt: i, x: x + 8, y: y + 16 })}>
                        {p[2] > 0 ? `R${p[2]}` : 'R…'}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        {inline && (
          <input
            className="sk-inline"
            style={{ left: inline.x - 36, top: inline.y - 16 }}
            type="number"
            step={inline.kind === 'r' ? 0.5 : grid}
            min={0}
            autoFocus
            aria-label={inline.kind === 'len' ? '邊長（mm）' : '圓角半徑（mm）'}
            defaultValue={
              inline.kind === 'len'
                ? fmtLen(dims.find((d) => d.loop === inline.loop && d.edge === inline.edge)?.len ?? edgeLength(draft[inline.loop] ?? [], inline.edge))
                : String(draft[inline.loop]?.[inline.pt]?.[2] ?? 0)
            }
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyInline(e.currentTarget.value);
              else if (e.key === 'Escape') setInline(null);
            }}
            onBlur={(e) => applyInline(e.currentTarget.value)}
          />
        )}
        <p className="sketch-hint">
          點空白處加點（接在選取的點後面）・拖曳點移動（按住 Alt 不受尺寸限制）・點線段插點・點邊長數字輸入尺寸並鎖定・Delete 刪點・拖曳空白處平移・滾輪縮放
          {refs.length > 0 && '・虛線是這個平面上已有的形狀，可以吸附'}
        </p>
      </div>

      <div className="sketch-side">
        <h2>草圖：{name}</h2>
        {warn && (
          <p className="sketch-warn" role="status">
            {warn}
          </p>
        )}
        <div className="field">
          <span className="label">輪廓（內圈會變成洞）</span>
          <ol className="sketch-loops">
            {draft.map((lp, i) => (
              <li key={i} className={i === active ? 'active' : ''}>
                <button type="button" className="tree-main" onClick={() => { setActive(i); setSel(null); }}>
                  輪廓 {i + 1}（{lp.length} 點）
                </button>
                <button type="button" className="link danger" onClick={() => deleteLoop(i)}>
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
            <button type="button" className="secondary" onClick={() => { commit([...draft, []], dims); setActive(draft.length); setSel(null); }}>空白</button>
          </div>
        </div>

        <fieldset className="param-group">
          <legend>尺寸（鎖定的邊長）</legend>
          {activeDims.length ? (
            <ul className="sketch-dims">
              {activeDims.map((d) => {
                const n = draft[d.loop]?.length ?? 0;
                return (
                  <li key={d.edge}>
                    <span>
                      邊 {d.edge + 1}–{((d.edge + 1) % n) + 1}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={grid}
                      aria-label={`邊 ${d.edge + 1} 的長度`}
                      defaultValue={d.len}
                      key={d.len}
                      onKeyDown={(e) => e.key === 'Enter' && setLength(d.loop, d.edge, parseFloat(e.currentTarget.value))}
                      onBlur={(e) => parseFloat(e.currentTarget.value) !== d.len && setLength(d.loop, d.edge, parseFloat(e.currentTarget.value))}
                    />
                    <span className="unit">mm</span>
                    <button type="button" className="link" onClick={() => unlock(d.loop, d.edge)} title="解除鎖定">
                      解除
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted">點圖上邊長的數字，輸入長度就會鎖定。鎖定後拖曳其他點，這些長度和水平／垂直的邊都會保持。</p>
          )}
        </fieldset>

        {selPt ? (
          <fieldset className="param-group">
            <legend>選取的點（第 {sel!.pt + 1} 點）</legend>
            <div className="sketch-xyr">
              {(['X', 'Y', '圓角 R'] as const).map((label, i) => (
                <label key={label}>
                  <span>{label}</span>
                  <input
                    type="number"
                    step={i === 2 ? 0.5 : grid}
                    defaultValue={selPt[i]}
                    key={`${sel!.loop}:${sel!.pt}:${selPt[i]}`}
                    onKeyDown={(e) => e.key === 'Enter' && editSel(i as 0 | 1 | 2, parseFloat(e.currentTarget.value))}
                    onBlur={(e) => parseFloat(e.currentTarget.value) !== selPt[i] && editSel(i as 0 | 1 | 2, parseFloat(e.currentTarget.value))}
                  />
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
          <button type="button" className="secondary" onClick={() => fit()}>看全部</button>
          <button type="button" onClick={onClose}>完成</button>
        </div>
      </div>
    </div>
  );
}
