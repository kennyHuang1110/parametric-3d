'use client';

import { importVector } from '@/lib/studio/vector-import';
import { evaluate, isPlainNumber, type Vars } from '@/lib/expr';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  dimValue as shownValue,
  dimWithValue as withValue,
  arcInfo,
  arcPoints,
  axisEdges,
  bulgeOf,
  freedom,
  mirrorJoin,
  mirrorLoop,
  movePt,
  splitArc,
  type Mirror,
  circleLoop,
  closestOnSegment,
  CENTER,
  circleRadius,
  CONFLICT,
  dimKey,
  dimKind,
  dimLoops,
  dimMeasure,
  dimPts,
  dimsAfterDelete,
  dimsAfterInsert,
  dimsAfterLoopDelete,
  dimValid,
  edgeCount,
  edgeLength,
  isCircle,
  keepSatisfied,
  lLoop,
  linkedLoops,
  loopArea,
  polygonLoop,
  rectLoop,
  refAt,
  roundLoop,
  solveSketch,
  starLoop,
  type Dim,
  type DimKind,
  type EdgeRef,
  type Loop,
  type Pin,
  type PtRef,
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
  /** The project's variables, for formulas typed into dimensions. */
  vars?: Vars;
}

type View = { cx: number; cy: number; k: number }; // centre in mm, px per mm
type Sel = { loop: number; pt: number } | null;
type Drag =
  | { kind: 'pt'; loop: number; pt: number; moved: boolean; start: Loop[] }
  /** Dragging an arc edge's middle handle: the arc through both ends and the pointer. */
  | { kind: 'bulge'; loop: number; edge: number; moved: boolean }
  | { kind: 'pan'; sx: number; sy: number; view: View; moved: boolean }
  | null;
/** The inline number box on the drawing: a constraint's value or a corner radius. */
type Inline =
  | { kind: 'dim'; dim: Dim; replace?: number; x: number; y: number }
  | { kind: 'r'; loop: number; pt: number; x: number; y: number }
  | { kind: 'arcR'; loop: number; edge: number; x: number; y: number }
  | null;
/** A constraint tool waiting for clicks (pair tools remember the first pick). */
type ToolKind = Exclude<DimKind, 'len' | 'sym'> | 'symY' | 'symX' | 'arc' | 'mirror';
type Tool = { kind: ToolKind; first?: EdgeRef | PtRef; second?: PtRef } | null;

const HIT = 9; // px
const GRIDS = [0.5, 1, 2, 5, 10];
const round2 = (v: number) => Math.round(v * 100) / 100;
const fmtLen = (v: number) => String(Math.round(v * 100) / 100);
const EDGE_TOOLS: ToolKind[] = ['h', 'v', 'par', 'perp', 'eq'];
const TOOLS: { kind: ToolKind; label: string; title: string }[] = [
  { kind: 'h', label: '水平', title: '讓一條邊保持水平' },
  { kind: 'v', label: '垂直', title: '讓一條邊保持垂直' },
  { kind: 'par', label: '平行', title: '兩條邊平行' },
  { kind: 'perp', label: '互相垂直', title: '兩條邊夾 90°' },
  { kind: 'eq', label: '等長', title: '兩條邊一樣長' },
  { kind: 'angle', label: '角度', title: '鎖定一個角的角度' },
  { kind: 'dx', label: '水平距離', title: '兩點（或點到原點）的左右距離' },
  { kind: 'dy', label: '垂直距離', title: '兩點（或點到原點）的上下距離' },
  { kind: 'dist', label: '距離', title: '兩點（或點到原點）的直線距離' },
  { kind: 'symY', label: '左右對稱', title: '兩個點（或輪廓中心）對 Y 軸左右對稱；同一點點兩次＝放到 Y 軸上' },
  { kind: 'symX', label: '上下對稱', title: '兩個點（或輪廓中心）對 X 軸上下對稱；同一點點兩次＝放到 X 軸上' },
  { kind: 'symL', label: '對邊對稱', title: '先點一條邊當鏡射線，再點兩個點或輪廓中心；同一點點兩次＝放到這條邊的線上' },
  { kind: 'dline', label: '點到邊', title: '一個點（或輪廓中心、原點）到一條邊所在直線的距離' },
  { kind: 'tan', label: '相切', title: '圓和一條邊或另一個圓相切；或一段圓弧和相鄰的邊（直線或圓弧）相切' },
];
/** Tools that pick points (loop centres show up as pickable crosses). */
const POINT_TOOLS: ToolKind[] = ['dx', 'dy', 'dist', 'symY', 'symX', 'symL', 'dline', 'tan'];

/** The constraint set to what the sketch measures now (a starting value to edit). */
function measured(d: Dim, loops: Loop[]): Dim {
  const m = dimMeasure(d, loops) ?? 0;
  switch (d.kind) {
    case undefined:
    case 'len':
      return { ...d, len: round2(m) };
    case 'angle':
      return { ...d, deg: round2(m) };
    case 'dx':
    case 'dy':
    case 'dist':
    case 'dline':
      return { ...d, val: round2(m) };
    case 'arcR':
      return { ...d, r: round2(m) };
    default:
      return d;
  }
}
const unitOf = (d: Dim) => (d.kind === 'angle' ? '°' : 'mm');

/**
 * 2D sketch editor: click to add points, drag them, click an edge to insert
 * one, give corners a radius, lock lengths, angles, distances and relations
 * between edges. Y points up, like the body's own XY plane.
 */
/** A constraint without its formula (a plain number was typed). */
const plain = (d: Dim): Dim => {
  if (d.expr === undefined) return d;
  const { expr: _e, ...rest } = d;
  void _e;
  return rest as Dim;
};

export default function SketchEditor({ name, sketch, onChange, refs, revolve, onClose, vars = {} }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 600, h: 500, measured: false });
  const [view, setView] = useState<View>({ cx: 0, cy: 0, k: 6 });
  const [draft, setDraft] = useState<Loop[]>(sketch.loops);
  const [dims, setDims] = useState<Dim[]>(sketch.dims);
  const [active, setActive] = useState(0);
  const [selState, setSel] = useState<Sel>(null);
  // A selection whose point is gone (undo, deletes) counts as none, already in this render.
  const sel = selState && draft[selState.loop]?.[selState.pt] ? selState : null;
  const [grid, setGrid] = useState(1);
  const [snap, setSnap] = useState(true);
  const [tool, setTool] = useState<Tool>(null);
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

  /** The latest drag result (state may not have rendered yet when the pointer is released). */
  const draftRef = useRef(draft);
  if (!drag.current) draftRef.current = draft;

  // Follow outside changes (undo, numeric edits) unless a drag is in progress.
  useEffect(() => {
    if (drag.current) return;
    setDraft(sketch.loops);
    setDims(sketch.dims);
  }, [sketch]);
  // Picks and the selection point at indices: drop any that no longer exist.
  useEffect(() => {
    const okPt = (r: PtRef) => r.loop < 0 || (r.pt === CENTER ? (draft[r.loop]?.length ?? 0) >= 2 : !!draft[r.loop]?.[r.pt]);
    const okEdge = (r: EdgeRef) => r.edge < edgeCount(draft[r.loop]?.length ?? 0);
    if (selState && !draft[selState.loop]?.[selState.pt]) setSel(null);
    if (tool && [tool.first, tool.second].some((r) => r && ('edge' in r ? !okEdge(r) : !okPt(r)))) setTool({ kind: tool.kind });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);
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
  /** A bigger size can push points off the paper: frame them again. */
  const refitIfOff = (loops: Loop[]) => {
    const off = loops.flat().some(([x, y]) => {
      const [px, py] = toPx(x, y);
      return px < 10 || py < 10 || px > size.w - 10 || py > size.h - 10;
    });
    if (off) fit(loops);
  };

  // How pinned down the sketch is (straight edges count where a drag keeps them, i.e. loops with constraints).
  // Not recomputed mid-drag.
  const dofRef = useRef<{ dof: number; free: boolean[][] }>({ dof: 0, free: [] });
  const dof = useMemo(() => {
    if (dragging) return dofRef.current;
    const tied = new Set(dims.flatMap((d) => dimLoops(d, draft)));
    dofRef.current = freedom(draft, dims, axisEdges(draft).filter((e) => tied.has(e.loop)));
    return dofRef.current;
  }, [draft, dims, dragging]);

  const commit = (loops: Loop[], nextDims: Dim[] = dims, key?: string) => {
    setDraft(loops);
    setDims(nextDims);
    setWarn(null);
    onChange({ loops, dims: nextDims }, key);
  };
  const withBulge = (p: SketchPt, b: number): SketchPt => (b ? [p[0], p[1], p[2], b] : [p[0], p[1], p[2]]);
  const setPt = (loops: Loop[], l: number, i: number, p: SketchPt) => loops.map((lp, li) => (li === l ? lp.map((q, qi) => (qi === i ? p : q)) : lp));
  const ptAt = (r: PtRef) => refAt(draft, r);
  /** Foot of the perpendicular from p onto the line through an edge (or through two points). */
  const footOn = (p: [number, number], e: EdgeRef | [PtRef, PtRef]): [number, number] => {
    const lp = Array.isArray(e) ? null : draft[e.loop];
    const a = Array.isArray(e) ? ptAt(e[0]) : lp?.[e.edge], b = Array.isArray(e) ? ptAt(e[1]) : lp?.[(e.edge + 1) % lp.length];
    if (!a || !b) return p;
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
    return [a[0] + dx * t, a[1] + dy * t];
  };

  /**
   * Re-fit the other points around a moved point so constraints hold and
   * straight (horizontal / vertical) edges stay straight. With `soft`, a
   * point that can't go where it was put slides as near as it can (a point
   * locked 10 mm right of the origin can still move up and down).
   * null = impossible.
   */
  const settle = (loops: Loop[], dimsNow: Dim[], pinned: PtRef, axisFrom: Loop[], soft = false) => {
    if (!dimsNow.some((d) => dimLoops(d, loops).includes(pinned.loop))) return loops;
    const comp = linkedLoops(dimsNow, loops, [pinned.loop]);
    const ax = axisEdges(axisFrom).filter((e) => comp.has(e.loop));
    const r = solveSketch(loops, dimsNow, [pinned], ax);
    if (r.err <= CONFLICT) return r.loops;
    if (!soft) return null;
    const s = solveSketch(loops, dimsNow, [{ ...pinned, w: 0.01 }], ax);
    return s.err <= CONFLICT ? s.loops : null;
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
  /** A loop's centre cross (picked by point tools: a circle is placed by its centre). */
  const hitCenter = (px: number, py: number): PtRef | null => {
    // Active loop first, so a hole stacked on another picks the one being edited.
    for (const l of [active, ...draft.map((_, i) => i).filter((i) => i !== active)]) {
      if ((draft[l]?.length ?? 0) < 3) continue;
      const [cx, cy] = toPx(...refAt(draft, { loop: l, pt: CENTER }));
      if (Math.hypot(cx - px, cy - py) <= HIT) return { loop: l, pt: CENTER };
    }
    return null;
  };
  const hitOrigin = (px: number, py: number) => {
    const [ox, oy] = toPx(0, 0);
    return Math.hypot(ox - px, oy - py) <= HIT;
  };

  /** Nearest edge within reach: of the active loop (to insert on), or of any loop (to constrain). */
  const hitEdge = (px: number, py: number, anyLoop = false) => {
    let best: { loop: number; i: number; q: [number, number] } | null = null, bd = HIT;
    draft.forEach((lp, l) => {
      if (!anyLoop && l !== active) return;
      for (let i = 0; i < edgeCount(lp.length); i++) {
        // An arc edge is tested along its curve.
        const nxt = lp[(i + 1) % lp.length];
        const seq = [[lp[i][0], lp[i][1]] as [number, number], ...arcPoints(lp[i], nxt, bulgeOf(lp[i]), 48), [nxt[0], nxt[1]] as [number, number]].map((p) => toPx(...p));
        for (let k = 0; k + 1 < seq.length; k++) {
          const c = closestOnSegment([px, py], seq[k], seq[k + 1]);
          const t = (k + c.t) / (seq.length - 1);
          if (c.dist < bd && (anyLoop || (t > 0.05 && t < 0.95))) {
            bd = c.dist;
            best = { loop: l, i, q: c.q };
          }
        }
      }
    });
    return best as { loop: number; i: number; q: [number, number] } | null;
  };

  /** The middle handle of an arc edge of the active loop under the pointer (its edge index). */
  const hitApex = (px: number, py: number): number | null => {
    const lp = draft[active];
    if (!lp) return null;
    for (let i = 0; i < edgeCount(lp.length); i++) {
      const k = arcInfo(lp[i], lp[(i + 1) % lp.length], bulgeOf(lp[i]));
      if (!k) continue;
      const [ax, ay] = toPx(...k.apex);
      if (Math.hypot(ax - px, ay - py) <= HIT) return i;
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (inline) return;
    const { px, py } = eventPx(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (tool && e.button === 0 && toolClick(px, py)) return;
    if (!tool && e.button === 0 && !e.shiftKey) {
      const ap = hitApex(px, py);
      if (ap !== null && !hitPoint(px, py)) {
        drag.current = { kind: 'bulge', loop: active, edge: ap, moved: false };
        setDragging(true);
        return;
      }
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
    } else if (d.kind === 'bulge') {
      d.moved = true;
      const [mx, my] = toMm(px, py);
      const cur = draftRef.current;
      const lp = cur[d.loop], a = lp?.[d.edge], b = lp?.[(d.edge + 1) % lp.length];
      if (!a || !b) return;
      const dx = b[0] - a[0], dy = b[1] - a[1], c = Math.hypot(dx, dy);
      if (c < 1e-9) return;
      // Sagitta: how far the pointer is to the left of the chord's middle.
      const sg = (-(dy / c) * (mx - (a[0] + b[0]) / 2) + (dx / c) * (my - (a[1] + b[1]) / 2));
      // Near the chord it snaps straight.
      const bulge = Math.abs(sg) * view.k < 5 ? 0 : Math.max(-4, Math.min(4, Math.round(((2 * sg) / c) * 1e4) / 1e4));
      draftRef.current = setPt(cur, d.loop, d.edge, withBulge(a, bulge));
      setDraft(draftRef.current);
    } else {
      d.moved = true;
      // Solving can take a while: once per frame, with the latest pointer.
      const first = !pendingMove.current;
      pendingMove.current = { d, px, py, alt: e.altKey };
      if (first) moveFrame.current = requestAnimationFrame(flushMove);
    }
  };
  /** The latest point drag, not solved yet. */
  const pendingMove = useRef<{ d: Extract<Drag, { kind: 'pt' }>; px: number; py: number; alt: boolean } | null>(null);
  const moveFrame = useRef(0);
  const flushMove = () => {
    cancelAnimationFrame(moveFrame.current);
    const m = pendingMove.current;
    pendingMove.current = null;
    if (!m) return;
    const { d } = m;
    const [x, y] = snapPt(...toMm(m.px, m.py), { loop: d.loop, pt: d.pt });
    const cur = draftRef.current;
    const p = cur[d.loop]?.[d.pt];
    if (!p) return;
    const moved = setPt(cur, d.loop, d.pt, movePt(p, x, y));
    // Alt drags freely; otherwise constraints and straight edges follow.
    draftRef.current = m.alt ? moved : settle(moved, dims, { loop: d.loop, pt: d.pt }, d.start, true) ?? cur;
    setDraft(draftRef.current);
  };
  useEffect(() => () => cancelAnimationFrame(moveFrame.current), []);

  const onPointerUp = (e: React.PointerEvent) => {
    // The last move first, so the release lands where the pointer was.
    if (drag.current?.kind === 'pt') flushMove();
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d) return;
    const final = draftRef.current;
    if (d.kind === 'bulge') {
      if (!d.moved) return;
      const kept = keepSatisfied(dims, final);
      commit(final, kept, `bulge:${d.loop}:${d.edge}`);
      if (kept.length < dims.length) setWarn('拖曳改了圓弧的彎度，鎖定的半徑或相切已解除');
      return;
    }
    if (d.kind === 'pt') {
      if (!d.moved) return;
      // Free (Alt) drags can break constraints: drop the ones that no longer hold.
      const kept = keepSatisfied(dims, final);
      commit(final, kept);
      if (kept.length < dims.length) setWarn('自由拖曳改變了鎖定的尺寸或限制，那些已解除');
      return;
    }
    if (d.moved || e.button !== 0 || tool) return;
    // A click on empty paper: insert on an edge, or add a point.
    const { px, py } = eventPx(e);
    const edge = hitEdge(px, py);
    if (edge) {
      const lp = [...draft[active]];
      const a = lp[edge.i], b = lp[(edge.i + 1) % lp.length];
      const sp = splitArc(a, b, bulgeOf(a), toMm(...edge.q));
      if (sp) {
        // On an arc: the new point sits on the curve and both halves stay on the same circle.
        lp[edge.i] = withBulge(a, Math.round(sp.b1 * 1e4) / 1e4);
        lp.splice(edge.i + 1, 0, withBulge([round2(sp.p[0]), round2(sp.p[1]), 0], Math.round(sp.b2 * 1e4) / 1e4));
      } else {
        const [x, y] = snapPt(...toMm(...edge.q));
        lp.splice(edge.i + 1, 0, [x, y, 0]);
      }
      const next = draft.map((l, i) => (i === active ? lp : l));
      commit(next, keepSatisfied(dimsAfterInsert(dims, active, edge.i + 1, draft[active].length), next));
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
    const next = draft.map((l, i) => (i === active ? lp : l));
    commit(next, keepSatisfied(dimsAfterInsert(dims, active, at, lp.length - 1), next));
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
    if (!sel || !draft[sel.loop]?.[sel.pt]) return;
    const old = draft[sel.loop];
    const lp = old.filter((_, i) => i !== sel.pt);
    if (lp.length) {
      const next = draft.map((l, i) => (i === sel.loop ? lp : l));
      commit(next, keepSatisfied(dimsAfterDelete(dims, sel.loop, sel.pt, old.length), next));
    } else commit(draft.filter((_, i) => i !== sel.loop), dimsAfterLoopDelete(dims, sel.loop));
    setSel(lp.length ? { loop: sel.loop, pt: Math.max(0, sel.pt - 1) } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, draft, dims]);

  const deleteLoop = (l: number) => {
    commit(draft.filter((_, j) => j !== l), dimsAfterLoopDelete(dims, l));
    setSel(null);
    if (tool) setTool({ kind: tool.kind });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      // Mid-drag the point being dragged must stay put.
      if (drag.current) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        deletePoint();
      } else if (e.key === 'Escape') {
        if (tool) setTool(tool.first ? { kind: tool.kind } : null);
        else if (sel) setSel(null);
        else onClose();
      } else if (e.key === 'Enter' && !el.closest('button, a')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deletePoint, sel, tool, onClose]);

  /* ---------- Constraints ---------- */

  /** Points held still while a new constraint is applied (the rest moves to fit). */
  const pinsFor = (d: Dim): Pin[] => {
    const n = (l: number) => draft[l]?.length ?? 0;
    switch (d.kind) {
      case undefined:
      case 'len':
      case 'h':
      case 'v':
        return [{ loop: d.loop, pt: d.edge }];
      case 'angle':
        return [{ loop: d.loop, pt: (d.pt + n(d.loop) - 1) % n(d.loop) }, { loop: d.loop, pt: d.pt }];
      case 'par':
      case 'perp':
      case 'eq':
        return [{ loop: d.a.loop, pt: d.a.edge }, { loop: d.a.loop, pt: (d.a.edge + 1) % n(d.a.loop) }, { loop: d.b.loop, pt: d.b.edge }];
      case 'symL':
        return d.thru ? d.thru.flatMap(expand) : lineEnds(d.line!);
      case 'dline':
        return lineEnds(d.line);
      case 'arcR':
        return [{ loop: d.loop, pt: d.edge }];
      case 'tanE':
        return lineEnds(d);
      case 'tan':
        return d.line ? lineEnds(d.line) : expand(d.a);
      case 'sym':
        // Nothing held: centring a locked-size shape on an axis means sliding all of it.
        return [];
      default:
        return expand(d.a);
    }
  };
  /** The two ends of an edge, held so the line it stands for stays put. */
  const lineEnds = (e: EdgeRef): Pin[] => [{ loop: e.loop, pt: e.edge }, { loop: e.loop, pt: (e.edge + 1) % (draft[e.loop]?.length || 1) }];
  /** A point reference as pins: a centre holds its whole loop. */
  const expand = (r: PtRef): Pin[] => (r.loop < 0 ? [] : r.pt === CENTER ? (draft[r.loop] ?? []).map((_, pt) => ({ loop: r.loop, pt })) : [r]);

  /**
   * For a constraint between two loops: the loop that should move (and the
   * loops tied to it, not counting ties to the fixed side), and the
   * translation that satisfies the constraint outright. null = let the solver do it.
   */
  const carryShift = (d: Dim): { group: Set<number>; t: [number, number] } | null => {
    let mover: number, fixed: number[], t: [number, number];
    const lineOf = (e: EdgeRef | [PtRef, PtRef]) => {
      const lp = Array.isArray(e) ? [] : draft[e.loop];
      const a = Array.isArray(e) ? ptAt(e[0]) : lp[e.edge], b = Array.isArray(e) ? ptAt(e[1]) : lp[(e.edge + 1) % lp.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      // signed distance (+ = left) and the left normal
      const sd = (p: [number, number]) => ux * (p[1] - a[1]) - uy * (p[0] - a[0]);
      return { a, ux, uy, nx: -uy, ny: ux, sd };
    };
    switch (d.kind) {
      case 'dx':
      case 'dy':
      case 'dist':
      case 'sym': {
        if (d.a.loop === d.b.loop) return null;
        const moverIsB = d.b.loop >= 0;
        const A = ptAt(d.a), B = ptAt(d.b);
        let tx = 0, ty = 0;
        if (d.kind === 'sym') {
          // b goes to a's mirror image.
          tx = (d.axis === 'y' ? -A[0] : A[0]) - B[0];
          ty = (d.axis === 'x' ? -A[1] : A[1]) - B[1];
        } else if (d.kind === 'dx') tx = d.val - (B[0] - A[0]);
        else if (d.kind === 'dy') ty = d.val - (B[1] - A[1]);
        else {
          const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
          const ux = len > 1e-9 ? (B[0] - A[0]) / len : 1, uy = len > 1e-9 ? (B[1] - A[1]) / len : 0;
          tx = A[0] + ux * d.val - B[0];
          ty = A[1] + uy * d.val - B[1];
        }
        mover = moverIsB ? d.b.loop : d.a.loop;
        fixed = [moverIsB ? d.a.loop : d.b.loop];
        t = moverIsB ? [tx, ty] : [-tx, -ty];
        break;
      }
      case 'symL': {
        if (d.a.loop === d.b.loop) return null;
        const q = lineOf(d.thru ?? d.line!), A = ptAt(d.a), B = ptAt(d.b);
        const s = q.sd(A);
        mover = d.b.loop;
        fixed = [d.a.loop, ...(d.thru ? d.thru.map((r) => r.loop) : [d.line!.loop])];
        t = [A[0] - 2 * s * q.nx - B[0], A[1] - 2 * s * q.ny - B[1]];
        break;
      }
      case 'dline':
      case 'tan': {
        if (d.kind === 'dline' && d.a.loop < 0) return null;
        if (d.kind === 'tan' && !d.line) {
          const A = ptAt(d.a), B = ptAt(d.b!);
          const r1 = circleRadius(draft[d.a.loop]), r2 = circleRadius(draft[d.b!.loop]);
          const D = Math.hypot(B[0] - A[0], B[1] - A[1]);
          const ux = D > 1e-9 ? (B[0] - A[0]) / D : 1, uy = D > 1e-9 ? (B[1] - A[1]) / D : 0;
          const want = d.inside ? Math.abs(r1 - r2) : r1 + r2;
          mover = d.b!.loop;
          fixed = [d.a.loop];
          t = [ux * (want - D), uy * (want - D)];
          break;
        }
        const line = d.line!;
        const q = lineOf(line), P = ptAt(d.a), s = q.sd(P);
        const want = d.kind === 'dline' ? d.val : (s >= 0 ? 1 : -1) * circleRadius(draft[d.a.loop]);
        if (d.a.loop === line.loop) return null;
        mover = d.a.loop;
        fixed = [line.loop];
        t = [q.nx * (want - s), q.ny * (want - s)];
        break;
      }
      default:
        return null;
    }
    // Ties straight to the fixed side don't count (a hole placed left–right
    // from the outline still moves up–down on its own).
    const ties = dims.filter((x) => !dimLoops(x, draft).some((l) => fixed.includes(l)));
    const group = linkedLoops(ties, draft, [mover]);
    return fixed.some((l) => group.has(l)) ? null : { group, t };
  };

  /**
   * Add (or change) a constraint and move the sketch to satisfy it. Straight
   * edges stay straight where they can; the ones the constraint itself turns
   * are let go. Returns false (and says why) if it can't hold.
   */
  const applyDim = (d: Dim, replace?: number): boolean => {
    if (!dimValid(d, draft)) {
      const v = shownValue(d);
      setWarn(v !== null && d.kind === 'angle' ? '角度要在 0° 到 360° 之間。' : '這個數值不能用（要大於 0）。');
      return false;
    }
    const key = dimKey(d);
    const next = [...dims.filter((x, i) => i !== replace && dimKey(x) !== key), d];
    let start = draft;
    const pins = pinsFor(d);
    // Placing a hole (or anything on another loop) carries that loop along,
    // with whatever is already tied to it, as one rigid piece.
    const shift = carryShift(d);
    if (shift) start = draft.map((lp, l) => (shift.group.has(l) ? lp.map((p) => movePt(p, round2(p[0] + shift.t[0]), round2(p[1] + shift.t[1]))) : lp));
    const comp = linkedLoops(next, start, dimLoops(d, start));
    const touched = dimPts(d, start);
    const has = (l: number, p: number) => touched.some((r) => r.loop === l && r.pt === p);
    const ax = axisEdges(start).filter((e) => comp.has(e.loop));
    // Only constraints that turn edges may let straight edges go; a length that
    // can't fit a rectangle is a conflict, not a reason to make a trapezoid.
    const turns = d.kind === 'angle' || d.kind === 'par' || d.kind === 'perp' || d.kind === 'h' || d.kind === 'v' || d.kind === 'tanE';
    const tiers = turns ? [ax, ax.filter((e) => !(has(e.loop, e.a) && has(e.loop, e.b))), ax.filter((e) => !has(e.loop, e.a) && !has(e.loop, e.b))] : [ax];
    for (const t of tiers) {
      const r = solveSketch(start, next, pins, t);
      if (r.err <= CONFLICT) {
        commit(r.loops, next, `dim:${key}`);
        refitIfOff(r.loops);
        return true;
      }
    }
    const v = shownValue(d);
    setWarn(`${v !== null ? `${fmtLen(v)} ${unitOf(d)} ` : `「${describe(d)}」`}跟其他鎖定的尺寸或限制（或水平／垂直的邊）衝突，沒有套用。先解除其中一個再試。`);
    return false;
  };
  const unlockAt = (i: number) => commit(draft, dims.filter((_, j) => j !== i));

  const setRadius = (l: number, pt: number, r: number) => {
    const p = draft[l]?.[pt];
    if (!p || !Number.isFinite(r)) return;
    commit(setPt(draft, l, pt, withBulge([p[0], p[1], Math.max(0, round2(r))], bulgeOf(p))), dims, `r:${l}:${pt}`);
  };

  /** Open the number box for a constraint, starting from its locked value or what it measures now. */
  const editDim = (d: Dim, x: number, y: number) => {
    const key = dimKey(d);
    const i = dims.findIndex((o) => dimKey(o) === key && dimKind(o) === dimKind(d));
    setInline({ kind: 'dim', dim: i >= 0 ? dims[i] : measured(d, draft), replace: i >= 0 ? i : undefined, x, y });
  };

  /** A typed number or formula → value (and the formula, to keep); null after saying what's wrong. */
  const readTyped = (raw: string): { v: number; expr?: string } | null => {
    const t = raw.trim();
    if (!t) return null;
    if (isPlainNumber(t)) return { v: Number(t) };
    try {
      return { v: evaluate(t, vars), expr: t };
    } catch (e) {
      setWarn(`公式「${t}」：${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };
  /** A constraint with a typed value: a formula stays with it, a plain number unbinds it. */
  const typedDim = (d: Dim, raw: string): Dim | null => {
    const r = readTyped(raw);
    if (!r) return null;
    const next = plain(withValue(d, r.v));
    return r.expr ? { ...next, expr: r.expr } : next;
  };

  const applyInline = (raw: string) => {
    const it = inlineRef.current;
    setInline(null);
    if (!it) return;
    if (it.kind === 'dim') {
      const d = typedDim(it.dim, raw);
      if (d) applyDim(d, it.replace);
      return;
    }
    const r = readTyped(raw);
    if (!r) return;
    if (it.kind === 'arcR') lockArcRadius(it.loop, it.edge, r.v, r.expr);
    else setRadius(it.loop, it.pt, r.v);
  };

  /**
   * Lock an arc edge's radius: it keeps its side and whether it goes the long
   * or short way round, and drags keep the radius (a chord too long for it
   * shrinks, if the rest of the sketch lets it).
   */
  const lockArcRadius = (l: number, edge: number, R: number, expr?: string) => {
    const c = edgeLength(draft[l] ?? [], edge);
    // Typing a radius never resizes the sketch around the arc: too small is an error.
    if (!(R >= c / 2 - 1e-6)) {
      setWarn(`半徑至少要是弦長的一半（${fmtLen(c / 2)} mm）。`);
      return;
    }
    const d: Dim = expr ? { kind: 'arcR', loop: l, edge, r: round2(R), expr } : { kind: 'arcR', loop: l, edge, r: round2(R) };
    const i = dims.findIndex((x) => dimKey(x) === dimKey(d));
    applyDim(d, i >= 0 ? i : undefined);
  };

  /* ---------- Mirroring ---------- */

  /** The edges a constraint names. */
  const edgesOf = (d: Dim): EdgeRef[] => {
    switch (d.kind) {
      case undefined:
      case 'len':
      case 'h':
      case 'v':
        return [d];
      case 'par':
      case 'perp':
      case 'eq':
        return [d.a, d.b];
      case 'symL':
        return d.line ? [d.line] : [];
      case 'dline':
        return [d.line];
      case 'tan':
        return d.line ? [d.line] : [];
      case 'arcR':
        return [d];
      case 'tanE': {
        const n = draft[d.loop]?.length ?? 1;
        return [d, { loop: d.loop, edge: d.end === 'start' ? (d.edge + n - 1) % n : (d.edge + 1) % n }];
      }
      default:
        return [];
    }
  };

  /**
   * Mirror the active loop. A half outline whose two ends sit on the mirror
   * line becomes one whole loop; anything else gets a mirrored copy. Either
   * way the halves are tied with symmetry constraints, so editing one side
   * moves the other.
   */
  const mirrorActive = (m: Mirror, line?: EdgeRef) => {
    const lp = draft[active];
    if (!lp || lp.length < 2) return;
    const k = lp.length - 1;
    // Mirrored about its own closing edge: that edge goes away, so the line is held by its two ends instead.
    const thru: [PtRef, PtRef] | null = line && line.loop === active && line.edge === k ? [{ loop: active, pt: 0 }, { loop: active, pt: k }] : null;
    const tie = (a: PtRef, b: PtRef): Dim =>
      thru ? { kind: 'symL', a, b, thru } : line ? { kind: 'symL', a, b, line } : { kind: 'sym', a, b, axis: 'axis' in m ? m.axis : 'y' };
    const joined = mirrorJoin(lp, m);
    if (joined) {
      const next = draft.map((l, i) => (i === active ? joined.loop : l));
      // The old closing edge (on the line) is gone; constraints on it go too.
      const kept = dims.filter((d) => !edgesOf(d).some((e) => e.loop === active && e.edge === k));
      // The ends define the line themselves when it's held by them.
      const onLine = thru ? [] : joined.onLine;
      const ties = [...joined.pairs.map(([a, b]) => tie({ loop: active, pt: a }, { loop: active, pt: b })), ...onLine.map((i) => tie({ loop: active, pt: i }, { loop: active, pt: i }))];
      commit(next, [...keepSatisfied(kept, next), ...ties], 'mirror');
      setWarn(null);
      return;
    }
    const { loop, source } = mirrorLoop(lp, m);
    const nl = draft.length;
    const next = [...draft, loop];
    const ties = source.map((i, j) => tie({ loop: active, pt: i }, { loop: nl, pt: j }));
    commit(next, [...dims, ...ties], 'mirror');
    setActive(nl);
    setSel(null);
    refitIfOff(next);
  };
  const mirrorLine = (e: EdgeRef): Mirror => {
    const lp = draft[e.loop];
    const a = lp[e.edge], b = lp[(e.edge + 1) % lp.length];
    return { a: [a[0], a[1]], b: [b[0], b[1]] };
  };

  /**
   * Open a number box only once the press is over: opened during pointerdown,
   * the browser's own mousedown focus change would blur (and apply) it at once.
   */
  const later = (fn: () => void) => window.setTimeout(fn, 0);

  /** A click while a constraint tool is on. true = it was used. */
  const toolClick = (px: number, py: number): boolean => {
    if (!tool) return false;
    const k = tool.kind;
    if (k === 'arc') {
      // Toggle an edge between straight and an arc bulging outwards (a quarter circle).
      const h = hitEdge(px, py, true);
      if (!h) return false;
      const lp = draft[h.loop];
      if (lp.length < 3) return true;
      const a = lp[h.i];
      const out = loopArea(lp) >= 0 ? -1 : 1;
      const next = setPt(draft, h.loop, h.i, withBulge(a, bulgeOf(a) ? 0 : out * 0.4142));
      setActive(h.loop);
      commit(next, keepSatisfied(dims, next), `bulge:${h.loop}:${h.i}`);
      return true;
    }
    if (k === 'mirror') {
      const h = hitEdge(px, py, true);
      if (!h) return false;
      if (edgeLength(draft[h.loop], h.i) < 1e-6) {
        setWarn('這條邊長度是 0，不能當鏡射線。');
        return true;
      }
      mirrorActive(mirrorLine({ loop: h.loop, edge: h.i }), { loop: h.loop, edge: h.i });
      setTool(null);
      return true;
    }
    if (EDGE_TOOLS.includes(k)) {
      const h = hitEdge(px, py, true);
      if (!h) return false;
      const e: EdgeRef = { loop: h.loop, edge: h.i };
      setActive(h.loop);
      if (k === 'h' || k === 'v') {
        applyDim({ kind: k, loop: e.loop, edge: e.edge });
        return true;
      }
      const f = tool.first as EdgeRef | undefined;
      if (!f) setTool({ kind: k, first: e });
      else if (f.loop !== e.loop || f.edge !== e.edge) {
        applyDim({ kind: k as 'par' | 'perp' | 'eq', a: f, b: e });
        setTool({ kind: k });
      }
      return true;
    }
    if (k === 'angle') {
      const h = hitPoint(px, py);
      if (!h || (draft[h.loop]?.length ?? 0) < 3) return false;
      setActive(h.loop);
      const [lx, ly] = cornerLabel(h.loop, h.pt);
      later(() => editDim({ kind: 'angle', loop: h.loop, pt: h.pt, deg: 90 }, lx, ly));
      return true;
    }
    if (k === 'symL') {
      // Mirror line first, then the two points.
      if (!tool.first) {
        const e = hitEdge(px, py, true);
        if (!e) return false;
        setTool({ kind: k, first: { loop: e.loop, edge: e.i } });
        return true;
      }
      const h = hitPoint(px, py) ?? hitCenter(px, py);
      if (!h) return false;
      if (!tool.second) setTool({ ...tool, second: h });
      else {
        applyDim({ kind: 'symL', a: tool.second, b: h, line: tool.first as EdgeRef });
        setTool({ kind: k });
      }
      return true;
    }
    if (k === 'dline') {
      if (!tool.first) {
        const h = hitPoint(px, py) ?? hitCenter(px, py) ?? (hitOrigin(px, py) ? { loop: -1, pt: 0 } : null);
        if (!h) return false;
        setTool({ kind: k, first: h });
        return true;
      }
      const e = hitEdge(px, py, true);
      if (!e) return false;
      const a = tool.first as PtRef;
      const [fx, fy] = toPx(...footOn(ptAt(a), { loop: e.loop, edge: e.i }));
      const [ax, ay] = toPx(...ptAt(a));
      later(() => editDim({ kind: 'dline', a, line: { loop: e.loop, edge: e.i }, val: 1 }, (ax + fx) / 2, (ay + fy) / 2));
      setTool({ kind: k });
      return true;
    }
    if (k === 'tan') {
      // A circle is picked by its centre cross or its outline.
      const c = hitCenter(px, py);
      const e = c ? null : hitEdge(px, py, true);
      const circ = c ?? (e && isCircle(draft[e.loop]) ? { loop: e.loop, pt: CENTER } : null);
      if (!tool.first) {
        if (circ && isCircle(draft[circ.loop])) setTool({ kind: k, first: circ });
        else if (e) {
          setActive(e.loop);
          setTool({ kind: k, first: { loop: e.loop, edge: e.i } });
        } else return !!c;
        return true;
      }
      if ('edge' in tool.first) {
        const f = tool.first;
        // Edge first: then a circle (circle touching the edge's line) or a neighbouring edge (arc tangency).
        if (circ && isCircle(draft[circ.loop]) && circ.loop !== f.loop) {
          applyDim({ kind: 'tan', a: circ, line: f });
          setTool({ kind: k });
          return true;
        }
        if (!e) return false;
        const g: EdgeRef = { loop: e.loop, edge: e.i };
        if (g.loop === f.loop && g.edge === f.edge) return true;
        const lp = draft[f.loop], n = lp.length;
        if (g.loop !== f.loop || n < 3 || (g.edge !== (f.edge + 1) % n && f.edge !== (g.edge + 1) % n)) {
          setWarn('圓弧相切要點相鄰的兩條邊（共用一個點），或一條邊和一個圓。');
          return true;
        }
        // The arc is the one that bends to fit: the picked arc, else the first edge (it becomes one).
        const arcE = bulgeOf(lp[f.edge]) ? f : bulgeOf(lp[g.edge]) ? g : f;
        const other = arcE === f ? g : f;
        const d: Dim = { kind: 'tanE', loop: f.loop, edge: arcE.edge, end: other.edge === (arcE.edge + 1) % n ? 'end' : 'start' };
        // The same joint seen from the other arc is the same tangency.
        const twin = dims.findIndex((x) => x.kind === 'tanE' && x.loop === f.loop && x.edge === other.edge && x.end === (d.end === 'end' ? 'start' : 'end'));
        applyDim(d, twin >= 0 ? twin : undefined);
        setTool({ kind: k });
        return true;
      }
      const a = tool.first as PtRef;
      if (circ && isCircle(draft[circ.loop])) {
        if (circ.loop === a.loop) return true;
        const A = ptAt(a), B = ptAt(circ);
        const r1 = circleRadius(draft[a.loop]), r2 = circleRadius(draft[circ.loop]);
        // Inside when one centre already sits within the other circle.
        applyDim({ kind: 'tan', a, b: circ, inside: Math.hypot(B[0] - A[0], B[1] - A[1]) < Math.max(r1, r2) });
      } else if (e) applyDim({ kind: 'tan', a, line: { loop: e.loop, edge: e.i } });
      else return false;
      setTool({ kind: k });
      return true;
    }
    const sym = k === 'symY' || k === 'symX';
    const h: PtRef | null = hitPoint(px, py) ?? hitCenter(px, py) ?? (!sym && hitOrigin(px, py) ? { loop: -1, pt: 0 } : null);
    if (!h) return false;
    if (h.loop >= 0) setActive(h.loop);
    const f = tool.first as PtRef | undefined;
    if (!f) {
      setTool({ kind: k, first: h });
      return true;
    }
    if (sym) {
      // The same point twice puts it on the axis.
      applyDim({ kind: 'sym', a: f, b: h, axis: k === 'symY' ? 'y' : 'x' });
      setTool({ kind: k });
      return true;
    }
    if (f.loop === h.loop && f.pt === h.pt) return true;
    const [ax, ay] = toPx(...ptAt(f)), [bx, by] = toPx(...ptAt(h));
    later(() => editDim({ kind: k as 'dx' | 'dy' | 'dist', a: f, b: h, val: 1 }, (ax + bx) / 2, (ay + by) / 2));
    setTool({ kind: k });
    return true;
  };

  /* ---------- Labels ---------- */

  // Loop names are spelled out when the constraint isn't all on the active loop.
  let named = false;
  const loopName = (l: number) => (l === active && !named ? '' : `輪廓 ${l + 1} `);
  const edgeName = (e: EdgeRef) => {
    const n = draft[e.loop]?.length ?? 0;
    return `${loopName(e.loop)}邊 ${e.edge + 1}–${((e.edge + 1) % Math.max(1, n)) + 1}`;
  };
  const ptName = (r: PtRef) => (r.loop < 0 ? '原點' : r.pt === CENTER ? `${loopName(r.loop)}中心` : `${loopName(r.loop)}點 ${r.pt + 1}`);
  const describe = (d: Dim): string => {
    named = dimLoops(d, draft).some((l) => l !== active);
    switch (d.kind) {
      case undefined:
      case 'len':
        return `${edgeName(d)} 長`;
      case 'h':
        return `${edgeName(d)} 水平`;
      case 'v':
        return `${edgeName(d)} 垂直`;
      case 'angle':
        return `${ptName(d)} 的角`;
      case 'par':
        return `${edgeName(d.a)} ∥ ${edgeName(d.b)}`;
      case 'perp':
        return `${edgeName(d.a)} ⊥ ${edgeName(d.b)}`;
      case 'eq':
        return `${edgeName(d.a)} ＝ ${edgeName(d.b)}`;
      case 'dx':
        return `${ptName(d.a)}→${ptName(d.b)} 左右`;
      case 'dy':
        return `${ptName(d.a)}→${ptName(d.b)} 上下`;
      case 'dist':
        return `${ptName(d.a)}→${ptName(d.b)} 距離`;
      case 'symL': {
        const ln = d.thru ? `${ptName(d.thru[0])}–${ptName(d.thru[1]).replace(loopName(d.thru[1].loop), '')} 連線` : edgeName(d.line!);
        if (d.a.loop === d.b.loop && d.a.pt === d.b.pt) return `${ptName(d.a)} 在 ${ln} 的線上`;
        return `${ptName(d.a)} 和 ${ptName(d.b)} 對 ${ln} 對稱`;
      }
      case 'arcR':
        return `${edgeName(d)} 圓弧半徑`;
      case 'tanE': {
        const n = draft[d.loop]?.length ?? 1;
        const nb = { loop: d.loop, edge: d.end === 'start' ? (d.edge + n - 1) % n : (d.edge + 1) % n };
        return `${edgeName(d)} 圓弧和 ${edgeName(nb).replace(loopName(d.loop), '')} 相切`;
      }
      case 'dline':
        return `${ptName(d.a)} 到 ${edgeName(d.line)} 距離`;
      case 'tan':
        return `${loopName(d.a.loop)}圓 和 ${d.line ? edgeName(d.line) : `${loopName(d.b!.loop)}圓`} ${d.inside ? '內切' : '相切'}`;
      case 'sym': {
        const ax = d.axis === 'y' ? 'Y' : 'X';
        if (d.a.loop === d.b.loop && d.a.pt === d.b.pt) return `${ptName(d.a)} 在 ${ax} 軸上`;
        return `${ptName(d.a)} 和 ${ptName(d.b)} ${d.axis === 'y' ? '左右' : '上下'}對稱`;
      }
    }
  };

  /** Where a corner's angle label goes: inside the corner, along its bisector (px). */
  const cornerLabel = (l: number, i: number, dist = 26): [number, number] => {
    const lp = draft[l];
    const n = lp.length;
    const C = lp[i], A = lp[(i + n - 1) % n], B = lp[(i + 1) % n];
    const ux = A[0] - C[0], uy = A[1] - C[1], vx = B[0] - C[0], vy = B[1] - C[1];
    const lu = Math.hypot(ux, uy) || 1, lv = Math.hypot(vx, vy) || 1;
    let bx = ux / lu + vx / lv, by = uy / lu + vy / lv;
    const lb = Math.hypot(bx, by);
    const s = loopArea(lp) >= 0 ? 1 : -1;
    if (lb < 1e-6) {
      // Straight through: the inside is to the left of travel on a counter-clockwise loop.
      bx = (s * uy) / lu;
      by = (-s * ux) / lu;
    } else {
      bx /= lb;
      by /= lb;
      const deg = dimMeasure({ kind: 'angle', loop: l, pt: i, deg: 90 }, draft) ?? 0;
      if (deg > 180) { bx = -bx; by = -by; }
    }
    const [cx, cy] = toPx(C[0], C[1]);
    return [cx + bx * dist, cy - by * dist + 4];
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
  const stop = (e: React.PointerEvent) => e.stopPropagation();

  // Relation marks per edge: H, V, ∥1, ⊥2, =3 (pairs numbered so both edges show the same number).
  const marks = useMemo(() => {
    const m = new Map<string, string[]>();
    const add = (e: EdgeRef, s: string) => m.set(`${e.loop}:${e.edge}`, [...(m.get(`${e.loop}:${e.edge}`) ?? []), s]);
    let pair = 0;
    for (const d of dims) {
      if (d.kind === 'h' || d.kind === 'v') add(d, d.kind.toUpperCase());
      else if (d.kind === 'par' || d.kind === 'perp' || d.kind === 'eq') {
        pair++;
        const s = `${d.kind === 'par' ? '∥' : d.kind === 'perp' ? '⊥' : '='}${pair}`;
        add(d.a, s);
        add(d.b, s);
      }
    }
    return m;
  }, [dims]);
  // Constraints of the active loop (and the ones tying it to others), lengths first by edge.
  const activeDims = dims
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => dimLoops(d, draft).includes(active))
    .sort((a, b) => {
      const la = dimKind(a.d) === 'len', lb = dimKind(b.d) === 'len';
      if (la !== lb) return la ? -1 : 1;
      if (la && lb) return (a.d as { edge: number }).edge - (b.d as { edge: number }).edge;
      return a.i - b.i;
    });
  const pickEdge = tool?.first && 'edge' in tool.first ? tool.first : null;
  /** Points already picked by the tool (highlighted until it applies). */
  const picked = (l: number, pt: number) => [tool?.first, tool?.second].some((r) => !!r && 'pt' in r && r.loop === l && r.pt === pt);
  const toolHint = (() => {
    if (!tool) return '';
    const t = TOOLS.find((x) => x.kind === tool.kind) ?? { label: '' };
    if (tool.kind === 'h' || tool.kind === 'v') return `${t.label}：點一條邊`;
    if (tool.kind === 'par' || tool.kind === 'perp' || tool.kind === 'eq') return `${t.label}：點${tool.first ? '第二' : '第一'}條邊`;
    if (tool.kind === 'angle') return '角度：點一個角';
    if (tool.kind === 'arc') return '圓弧：點一條邊把它變成圓弧（再點一次變回直線）；拖曳弧中間的方塊調整彎度';
    if (tool.kind === 'mirror') return `鏡射：點一條邊，輪廓 ${active + 1} 會對它鏡射`;
    if (tool.kind === 'symL') return `對邊對稱：${!tool.first ? '點一條邊當鏡射線' : !tool.second ? '點第一個點或輪廓中心' : '點第二個點（同一個點＝放到線上）'}`;
    if (tool.kind === 'dline') return `點到邊：${tool.first ? '點一條邊' : '點一個點、輪廓中心（＋）或原點'}`;
    if (tool.kind === 'tan') return `相切：${!tool.first ? '點一個圓（圓周或圓心），或一段圓弧／一條邊' : 'edge' in tool.first ? '點相鄰的邊（圓弧相切），或一個圓' : '點一條邊或另一個圓'}`;
    if (tool.kind === 'symY' || tool.kind === 'symX') return `${t.label}：點${tool.first ? '第二' : '第一'}個點或輪廓中心（同一個點兩次＝放到${tool.kind === 'symY' ? ' Y' : ' X'} 軸上）`;
    return `${t.label}：點${tool.first ? '第二' : '第一'}個點、輪廓中心（＋）或原點`;
  })();

  const addLoop = (l: Loop, round = false) => {
    const [cx, cy] = [round2(Math.round(view.cx / grid) * grid), round2(Math.round(view.cy / grid) * grid)];
    let moved = l.map((p) => movePt(p, round2(p[0] + cx), round2(p[1] + cy)));
    // Don't stack it on another loop's centre (two holes in one spot can't be told apart).
    const w = Math.max(...l.map((p) => p[0])) - Math.min(...l.map((p) => p[0]));
    for (let k = 0; k < 20; k++) {
      const [mx, my] = refAt([moved], { loop: 0, pt: CENTER });
      if (!draft.some((lp, i) => lp.length >= 3 && Math.hypot(...(refAt(draft, { loop: i, pt: CENTER }).map((v, j) => v - [mx, my][j]) as [number, number])) < 0.5)) break;
      const step = round2(Math.ceil((w + 2) / grid) * grid);
      moved = moved.map((p) => movePt(p, round2(p[0] + step), p[1]));
    }
    const next = [...draft, moved];
    const nl = next.length - 1;
    // A circle keeps width = height, so dragging it can't squash it into a slot.
    commit(next, round ? [...dims, { kind: 'eq', a: { loop: nl, edge: 0 }, b: { loop: nl, edge: 1 } }] : dims);
    setActive(nl);
    setSel(null);
  };

  const importRef = useRef<HTMLInputElement>(null);
  /** Outlines from an SVG / DXF file, centred where the view is (a lone untouched starter rectangle is replaced). */
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 20e6) throw new Error('檔案太大（上限 20 MB）');
      const r = importVector(file.name, await file.text());
      const pts = r.loops.flat();
      const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
      const y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
      const [cx, cy] = [Math.round(view.cx / grid) * grid, Math.round(view.cy / grid) * grid];
      const dx = cx - (x0 + x1) / 2, dy = cy - (y0 + y1) / 2;
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      const moved = r.loops.map((l) => l.map((p) => movePt(p, r3(p[0] + dx), r3(p[1] + dy))));
      const starter = draft.length === 1 && !dims.length && [rectLoop(30, 20), rectLoop(20, 20)].some((l) => JSON.stringify(l) === JSON.stringify(draft[0]));
      const next = starter ? moved : [...draft, ...moved];
      commit(next, dims);
      setActive(next.length - moved.length);
      setSel(null);
      fit(next);
      userMoved.current = true;
      setWarn(
        [`已匯入 ${moved.length} 個輪廓（${r3(x1 - x0)} × ${r3(y1 - y0)} mm）`, ...r.note, r.skipped ? `${r.skipped} 個形狀無法使用，略過` : '']
          .filter(Boolean)
          .join('；'),
      );
    } catch (e) {
      setWarn(`匯入失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** Typing a point's X / Y moves it like a drag (constraints follow). */
  const editSel = (i: 0 | 1 | 2, v: number) => {
    if (!sel || !selPt || !Number.isFinite(v)) return;
    if (i === 2) return setRadius(sel.loop, sel.pt, v);
    const p = [...selPt] as SketchPt;
    p[i] = v;
    const moved = setPt(draft, sel.loop, sel.pt, p);
    const settled = settle(moved, dims, sel, draft);
    if (!settled) {
      setWarn('這個位置跟鎖定的尺寸或限制衝突，沒有套用。');
      return;
    }
    commit(settled, dims, `pt:${sel.loop}:${sel.pt}:${i}`);
  };

  return (
    <div className="sketch-editor" role="dialog" aria-label={`編輯草圖：${name}`}>
      <div className="sketch-paper">
        {tool && (
          <p className="sketch-tool-hint" role="status">
            {toolHint}（Esc 結束）
          </p>
        )}
        <svg
          ref={svgRef}
          className={[dragging ? 'dragging' : '', tool ? 'tool' : ''].join(' ')}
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
          {tool && (tool.kind === 'dx' || tool.kind === 'dy' || tool.kind === 'dist' || (tool.kind === 'dline' && !tool.first)) && <circle cx={ox} cy={oy} r={5} className={picked(-1, 0) ? 'sk-origin on' : 'sk-origin'} />}
          {refs.map((r, i) => (
            <path key={`ref${i}`} d={path(r)} className="sk-ref" />
          ))}
          <path d={shapePath} className="sk-fill" fillRule="evenodd" />
          {pickEdge && draft[pickEdge.loop]?.[pickEdge.edge] && (() => {
            const lp = draft[pickEdge.loop];
            const [ax, ay] = toPx(lp[pickEdge.edge][0], lp[pickEdge.edge][1]);
            const q = lp[(pickEdge.edge + 1) % lp.length];
            const [bx, by] = toPx(q[0], q[1]);
            return <path d={`M${ax} ${ay}L${bx} ${by}`} className="sk-pick" />;
          })()}
          {draft.map((lp, li) => (
            <g key={li} className={li === active ? 'sk-loop active' : 'sk-loop'}>
              {lp.length >= 2 && <path d={path(lp.flatMap((p, i) => [[p[0], p[1]] as [number, number], ...arcPoints(p, lp[(i + 1) % lp.length], i < edgeCount(lp.length) ? bulgeOf(p) : 0, 48)]))} className="sk-poly" />}
              {/* Arc edges: a handle at the middle to bend them, and the radius. */}
              {li === active &&
                lp.map((p, i) => {
                  const k = i < edgeCount(lp.length) ? arcInfo(p, lp[(i + 1) % lp.length], bulgeOf(p)) : null;
                  if (!k) return null;
                  const [hx, hy] = toPx(...k.apex);
                  // Radius label just outside the arc's middle.
                  const [mx, my] = toPx((p[0] + lp[(i + 1) % lp.length][0]) / 2, (p[1] + lp[(i + 1) % lp.length][1]) / 2);
                  const dl = Math.hypot(hx - mx, hy - my) || 1;
                  const lx = hx + ((hx - mx) / dl) * 16, ly = hy + ((hy - my) / dl) * 16 + 4;
                  const lockedR = dims.find((d) => d.kind === 'arcR' && d.loop === li && d.edge === i) as { r: number } | undefined;
                  return (
                    <g key={`arc${i}`}>
                      <rect x={hx - 4.5} y={hy - 4.5} width={9} height={9} className="sk-apex" transform={`rotate(45 ${hx} ${hy})`} />
                      {!tool && (
                        <text x={lx} y={ly} className={lockedR ? 'sk-r locked' : 'sk-r'} onPointerDown={stop} onClick={() => setInline({ kind: 'arcR', loop: li, edge: i, x: lx, y: ly })}>
                          {lockedR ? `🔒R${fmtLen(lockedR.r)}` : `R${fmtLen(k.R)}`}
                        </text>
                      )}
                    </g>
                  );
                })}
              {lp.length >= 2 &&
                lp.map((p, i) => {
                  if (i >= edgeCount(lp.length)) return null;
                  const q = lp[(i + 1) % lp.length];
                  const [ax, ay] = toPx(p[0], p[1]), [bx, by] = toPx(q[0], q[1]);
                  const ex = bx - ax, ey = by - ay, el = Math.hypot(ex, ey) || 1;
                  // Counter-clockwise loops have the outside on the right.
                  const side = loopArea(lp) > 0 ? -1 : 1;
                  const mx = (ax + bx) / 2, my = (ay + by) / 2;
                  const mk = marks.get(`${li}:${i}`);
                  const out = [];
                  if (mk)
                    out.push(
                      <text key={`mk${i}`} x={mx - ((side * ey) / el) * 12} y={my + ((side * ex) / el) * 12 + 4} className="sk-mark">
                        {mk.join(' ')}
                      </text>,
                    );
                  if (li !== active) return out;
                  const locked = dims.find((d) => dimKind(d) === 'len' && (d as { loop: number }).loop === li && (d as { edge: number }).edge === i) as { len: number } | undefined;
                  if (!locked && el < 40) return out;
                  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
                  const lx = mx + ((side * ey) / el) * 12, ly = my - ((side * ex) / el) * 12 + 4;
                  out.push(
                    <text
                      key={`len${i}`}
                      x={lx}
                      y={ly}
                      className={locked ? 'sk-len locked' : 'sk-len'}
                      onPointerDown={stop}
                      onClick={() => editDim({ kind: 'len', loop: li, edge: i, len: 1 }, lx, ly)}
                    >
                      {locked ? `🔒${fmtLen(locked.len)}` : len.toFixed(len < 10 ? 1 : 0)}
                    </text>,
                  );
                  return out;
                })}
              {lp.map((p, i) => {
                const [x, y] = toPx(p[0], p[1]);
                // Radius label outside the corner (the angle label sits inside).
                const [rx, ry] = lp.length >= 3 ? cornerLabel(li, i, -18) : [x + 8, y + 16];
                const on = sel?.loop === li && sel.pt === i;
                const isPicked = picked(li, i);
                return (
                  <g key={i}>
                    <circle cx={x} cy={y} r={on ? 6 : 4.5} className={['sk-pt', on ? 'on' : isPicked ? 'picked' : '', dof.free[li]?.[i] === false ? 'fixed' : ''].join(' ')} />
                    {li === active && !tool && (p[2] > 0 || on) && (
                      <text x={rx} y={ry} className="sk-r" onPointerDown={stop} onClick={() => setInline({ kind: 'r', loop: li, pt: i, x: rx, y: ry })}>
                        {p[2] > 0 ? `R${p[2]}` : 'R…'}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          {/* Angles: locked ones, plus the selected corner's (click to lock). */}
          {dims.map((d, di) => {
            if (d.kind !== 'angle' || !dimValid(d, draft)) return null;
            const [lx, ly] = cornerLabel(d.loop, d.pt);
            return (
              <text key={`ang${di}`} x={lx} y={ly} className="sk-len locked" onPointerDown={stop} onClick={() => editDim(d, lx, ly)}>
                ∠{fmtLen(d.deg)}°
              </text>
            );
          })}
          {sel && !tool && (draft[sel.loop]?.length ?? 0) >= 3 && !dims.some((d) => d.kind === 'angle' && d.loop === sel.loop && d.pt === sel.pt) && (() => {
            const [lx, ly] = cornerLabel(sel.loop, sel.pt);
            const deg = dimMeasure({ kind: 'angle', loop: sel.loop, pt: sel.pt, deg: 90 }, draft) ?? 0;
            return (
              <text x={lx} y={ly} className="sk-len" onPointerDown={stop} onClick={() => editDim({ kind: 'angle', loop: sel.loop, pt: sel.pt, deg: 90 }, lx, ly)}>
                ∠{deg.toFixed(deg % 1 ? 1 : 0)}°
              </text>
            );
          })()}
          {/* Loop centres: pickable while a point tool is on, and wherever a constraint uses one. */}
          {draft.map((lp, l) => {
            if (lp.length < 3) return null;
            const used = dims.some((d) => 'a' in d && [d.a, 'b' in d ? d.b : undefined].some((r) => r && 'pt' in r && r.loop === l && r.pt === CENTER));
            if (!used && !(tool && POINT_TOOLS.includes(tool.kind))) return null;
            const [cx, cy] = toPx(...refAt(draft, { loop: l, pt: CENTER }));
            const on = picked(l, CENTER);
            return <path key={`c${l}`} d={`M${cx - 6} ${cy}H${cx + 6}M${cx} ${cy - 6}V${cy + 6}`} className={on ? 'sk-centre on' : 'sk-centre'} />;
          })}
          {/* Symmetry: a dotted line between the pair, marked at its middle. */}
          {dims.map((d, di) => {
            if (d.kind !== 'sym' || !dimValid(d, draft)) return null;
            const [ax, ay] = toPx(...ptAt(d.a)), [bx, by] = toPx(...ptAt(d.b));
            const one = d.a.loop === d.b.loop && d.a.pt === d.b.pt;
            return (
              <g key={`sym${di}`}>
                {!one && <path d={`M${ax} ${ay}L${bx} ${by}`} className="sk-dim-ext" />}
                <text x={(ax + bx) / 2} y={(ay + by) / 2 - 6} className="sk-mark">
                  {one ? `在${d.axis === 'y' ? ' Y' : ' X'} 軸` : d.axis === 'y' ? '⇆ 對稱' : '⇅ 對稱'}
                </text>
              </g>
            );
          })}
          {/* Against an edge's line: mirror pairs, point-to-line distances, tangency. */}
          {dims.map((d, di) => {
            if ((d.kind !== 'symL' && d.kind !== 'dline' && d.kind !== 'tan' && d.kind !== 'tanE') || !dimValid(d, draft)) return null;
            if (d.kind === 'tanE') {
              // Arc tangency: mark the joint.
              const lp = draft[d.loop];
              const J = lp[d.end === 'start' ? d.edge : (d.edge + 1) % lp.length];
              const [tx, ty] = toPx(J[0], J[1]);
              return (
                <g key={`tane${di}`}>
                  <circle cx={tx} cy={ty} r={7} className="sk-tan ring" />
                  <text x={tx + 9} y={ty - 8} className="sk-mark">
                    相切
                  </text>
                </g>
              );
            }
            if (d.kind === 'symL') {
              const [ax, ay] = toPx(...ptAt(d.a)), [bx, by] = toPx(...ptAt(d.b));
              const one = d.a.loop === d.b.loop && d.a.pt === d.b.pt;
              return (
                <g key={`syml${di}`}>
                  {!one && <path d={`M${ax} ${ay}L${bx} ${by}`} className="sk-dim-ext" />}
                  <text x={(ax + bx) / 2} y={(ay + by) / 2 - 6} className="sk-mark">
                    {one ? '在邊線上' : '⇋ 對稱'}
                  </text>
                </g>
              );
            }
            if (d.kind === 'dline') {
              const P = ptAt(d.a), F = footOn(P, d.line);
              const [ax, ay] = toPx(...P), [fx, fy] = toPx(...F);
              const lx = Math.max(24, Math.min(size.w - 24, (ax + fx) / 2 + 10)), ly = Math.max(14, Math.min(size.h - 6, (ay + fy) / 2 - 4));
              // Past the edge's end, draw the line out to the foot.
              const lp = draft[d.line.loop];
              const e0 = lp[d.line.edge], e1 = lp[(d.line.edge + 1) % lp.length];
              const near = Math.hypot(F[0] - e0[0], F[1] - e0[1]) < Math.hypot(F[0] - e1[0], F[1] - e1[1]) ? e0 : e1;
              const [nx, ny] = toPx(near[0], near[1]);
              return (
                <g key={`dl${di}`}>
                  <path d={`M${ax} ${ay}L${fx} ${fy}`} className="sk-dim" />
                  <path d={`M${nx} ${ny}L${fx} ${fy}`} className="sk-dim-ext" />
                  <text x={lx} y={ly} className="sk-len locked" onPointerDown={stop} onClick={() => editDim(d, lx, ly)}>
                    ⊥{fmtLen(Math.abs(d.val))}
                  </text>
                </g>
              );
            }
            // Tangency: mark the touching point.
            const A = ptAt(d.a), r1 = circleRadius(draft[d.a.loop]);
            let T: [number, number];
            if (d.line) {
              const F = footOn(A, d.line);
              T = F;
            } else {
              const B = ptAt(d.b!), D = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
              const ux = (B[0] - A[0]) / D, uy = (B[1] - A[1]) / D;
              const r2 = circleRadius(draft[d.b!.loop]);
              // Outside: r1 along A→B. Inside: on the big circle, on the small one's side.
              T = !d.inside || r1 >= r2 ? [A[0] + ux * r1, A[1] + uy * r1] : [B[0] - ux * r2, B[1] - uy * r2];
            }
            const [tx, ty] = toPx(...T);
            return (
              <g key={`tan${di}`}>
                <circle cx={tx} cy={ty} r={3} className="sk-tan" />
                <text x={tx} y={ty - 7} className="sk-mark">
                  {d.inside ? '內切' : '相切'}
                </text>
              </g>
            );
          })}
          {/* Distances between points (or to the origin). */}
          {dims.map((d, di) => {
            if ((d.kind !== 'dx' && d.kind !== 'dy' && d.kind !== 'dist') || !dimValid(d, draft)) return null;
            const A = ptAt(d.a), B = ptAt(d.b);
            const K: [number, number] = d.kind === 'dx' ? [B[0], A[1]] : d.kind === 'dy' ? [A[0], B[1]] : B;
            const [ax, ay] = toPx(...A), [kx, ky] = toPx(...K), [bx, by] = toPx(...B);
            let lx = (ax + kx) / 2, ly = (ay + ky) / 2;
            if (d.kind === 'dx') ly -= 6;
            else if (d.kind === 'dy') { lx -= 22; ly += 4; }
            else {
              const l = Math.hypot(bx - ax, by - ay) || 1;
              lx += ((by - ay) / l) * 10;
              ly -= ((bx - ax) / l) * 10 - 4;
            }
            lx = Math.max(24, Math.min(size.w - 24, lx));
            ly = Math.max(14, Math.min(size.h - 6, ly));
            return (
              <g key={`dist${di}`}>
                <path d={`M${ax} ${ay}L${kx} ${ky}`} className="sk-dim" />
                {d.kind !== 'dist' && <path d={`M${kx} ${ky}L${bx} ${by}`} className="sk-dim-ext" />}
                <text x={lx} y={ly} className="sk-len locked" onPointerDown={stop} onClick={() => editDim(d, lx, ly)}>
                  {d.kind === 'dx' ? '↔' : d.kind === 'dy' ? '↕' : ''}
                  {fmtLen(Math.abs(d.val))}
                </text>
              </g>
            );
          })}
        </svg>
        {inline && (
          <input
            className="sk-inline"
            style={{ left: inline.x - 36, top: inline.y - 16 }}
            type="text"
            inputMode="decimal"
            title="數字，或用專案變數的公式（例如 寬-2*壁厚）"
            autoFocus
            aria-label={inline.kind === 'r' ? '圓角半徑（mm）' : inline.kind === 'arcR' ? '圓弧半徑（mm）' : inline.dim.kind === 'angle' ? '角度（°）' : inline.dim.kind === 'dx' || inline.dim.kind === 'dy' || inline.dim.kind === 'dist' ? '距離（mm）' : '邊長（mm）'}
            defaultValue={
              inline.kind === 'dim'
                ? (inline.dim.expr ?? fmtLen(shownValue(inline.dim) ?? 0))
                : inline.kind === 'arcR'
                  ? fmtLen(arcInfo(draft[inline.loop][inline.edge], draft[inline.loop][(inline.edge + 1) % draft[inline.loop].length], bulgeOf(draft[inline.loop][inline.edge]))?.R ?? 0)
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
          點空白處加點（接在選取的點後面）・拖曳點移動（按住 Alt 不受限制）・點線段插點・點邊長數字輸入尺寸並鎖定・選取點後點 ∠ 鎖角度・拖曳圓弧中間的方塊改彎度・Delete 刪點・拖曳空白處平移・滾輪縮放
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
            <button type="button" className="secondary" onClick={() => addLoop(circleLoop(20), true)}>圓</button>
            <button type="button" className="secondary" onClick={() => addLoop(polygonLoop(6, 24))}>六角形</button>
            <button type="button" className="secondary" onClick={() => addLoop(starLoop(5, 30))}>星形</button>
            <button type="button" className="secondary" onClick={() => addLoop(lLoop(30, 20, 6))}>L 形</button>
            <button type="button" className="secondary" onClick={() => { commit([...draft, []], dims); setActive(draft.length); setSel(null); }}>空白</button>
            <button type="button" className="secondary" style={{ gridColumn: '1 / -1' }} title="讀入 SVG 或 DXF 檔的封閉輪廓（圓弧保留成圓弧邊，曲線會轉成折線）" onClick={() => importRef.current?.click()}>
              匯入 SVG／DXF…
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".svg,.dxf,image/svg+xml"
              hidden
              data-testid="vector-import"
              onChange={(e) => {
                void importFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <fieldset className="param-group">
          <legend>輪廓 {active + 1}：圓弧與鏡射</legend>
          <div className="sketch-tools">
            <button
              type="button"
              className={tool?.kind === 'arc' ? 'on' : 'secondary'}
              aria-pressed={tool?.kind === 'arc'}
              title="點一條邊把它變成圓弧，拖曳弧中間的方塊改彎度（三點圓弧）"
              onClick={() => { setTool(tool?.kind === 'arc' ? null : { kind: 'arc' }); setSel(null); }}
            >
              圓弧
            </button>
            <button type="button" className="secondary" disabled={!draft[active]?.length} title="對 Y 軸（左右）鏡射；兩端都在 Y 軸上的半邊輪廓會補成完整的一個" onClick={() => mirrorActive({ axis: 'y' })}>
              鏡射 ⇆
            </button>
            <button type="button" className="secondary" disabled={!draft[active]?.length} title="對 X 軸（上下）鏡射；兩端都在 X 軸上的半邊輪廓會補成完整的一個" onClick={() => mirrorActive({ axis: 'x' })}>
              鏡射 ⇅
            </button>
            <button
              type="button"
              className={tool?.kind === 'mirror' ? 'on' : 'secondary'}
              aria-pressed={tool?.kind === 'mirror'}
              disabled={!draft[active]?.length}
              title="對一條邊鏡射出一份"
              onClick={() => { setTool(tool?.kind === 'mirror' ? null : { kind: 'mirror' }); setSel(null); }}
            >
              對邊鏡射
            </button>
          </div>
        </fieldset>

        <fieldset className="param-group">
          <legend>加限制條件</legend>
          <div className="sketch-tools">
            {TOOLS.map((t) => (
              <button
                key={t.kind}
                type="button"
                className={tool?.kind === t.kind ? 'on' : 'secondary'}
                title={t.title}
                aria-pressed={tool?.kind === t.kind}
                onClick={() => {
                  setTool(tool?.kind === t.kind ? null : { kind: t.kind });
                  setSel(null);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="param-group">
          <legend>尺寸與限制（{activeDims.length}）</legend>
          <p className={dof.dof === 0 ? 'sketch-dof done' : 'sketch-dof'} role="status">
            {dof.dof === 0
              ? '✓ 完全定義：每個點都固定了'
              : `還有 ${dof.dof} 個自由度：綠點已固定，藍點還能動${dims.length ? '' : '（加尺寸或限制，並用距離／對稱跟原點綁住）'}`}
          </p>
          {activeDims.length ? (
            <ul className="sketch-dims">
              {activeDims.map(({ d, i }) => {
                const v = shownValue(d);
                return (
                  <li key={`${i}:${dimKey(d)}`}>
                    <span className="sk-dim-name">{describe(d)}</span>
                    {v !== null && (
                      <>
                        <input
                          type="text"
                          inputMode="decimal"
                          className={d.expr ? 'formula' : undefined}
                          aria-label={`${describe(d)}（${unitOf(d)}）`}
                          title={d.expr ? `公式 ${d.expr} = ${fmtLen(v)}` : '數字，或用專案變數的公式'}
                          defaultValue={d.expr ?? v}
                          key={`${v}:${d.expr ?? ''}`}
                          onKeyDown={(e) => {
                            if (e.key !== 'Enter') return;
                            const n = typedDim(d, e.currentTarget.value);
                            if (n) applyDim(n, i);
                          }}
                          onBlur={(e) => {
                            const t = e.currentTarget.value.trim();
                            if (t === (d.expr ?? String(v))) return;
                            const n = typedDim(d, t);
                            if (n) applyDim(n, i);
                          }}
                        />
                        <span className="unit">{d.expr ? `= ${fmtLen(v)} ${unitOf(d)}` : unitOf(d)}</span>
                      </>
                    )}
                    <button type="button" className="link" onClick={() => unlockAt(i)} title="解除這個限制">
                      解除
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted">點圖上邊長的數字輸入長度就會鎖定；上面的按鈕可以加角度、距離、平行、等長等限制。拖曳其他點時，這些都會保持。</p>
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
          <p className="muted">點一個點可以改座標、圓角和角度。</p>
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
