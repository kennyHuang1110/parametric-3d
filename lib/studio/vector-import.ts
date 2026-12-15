/**
 * Read outlines from an SVG or DXF file as sketch loops (mm, y up).
 *
 * Straight runs become points, circular arcs become arc edges (bulges), and
 * curves that aren't circular (Béziers, ellipses, splines) are flattened and
 * thinned. Loose LINE / ARC entities are chained end to end into closed loops.
 */
import { arcInfo, circleLoop, type Loop, type SketchPt } from './sketch';

type P2 = [number, number];
/** One edge: from a to b, our bulge (+ = middle to the left of a→b). */
type Seg = { a: P2; b: P2; bulge: number };

export type ImportResult = { loops: Loop[]; skipped: number; note: string[] };

export const MAX_IMPORT_LOOPS = 200;
export const MAX_IMPORT_POINTS = 4000;

/* ---------- shared helpers ---------- */

const near = (a: P2, b: P2, tol: number) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

/** Split an arc of `sweep` radians (sign = turning direction, + = counter-clockwise) into pieces of ≤ 180°. */
function arcSegs(c: P2, R: number, a0: number, sweep: number): Seg[] {
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / Math.PI - 1e-9));
  const out: Seg[] = [];
  const at = (t: number): P2 => [c[0] + R * Math.cos(t), c[1] + R * Math.sin(t)];
  for (let i = 0; i < n; i++) {
    const s = sweep / n;
    // Counter-clockwise about the centre puts the middle to the right of the chord: a negative bulge.
    out.push({ a: at(a0 + s * i), b: at(a0 + s * (i + 1)), bulge: -Math.tan(s / 4) });
  }
  return out;
}

/** Douglas–Peucker on a run of points (keeps both ends). */
function thin(pts: P2[], tol: number): P2[] {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
    let best = -1, bi = -1;
    for (let k = i + 1; k < j; k++) {
      const d = l > 1e-12 ? Math.abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / l : Math.hypot(pts[k][0] - ax, pts[k][1] - ay);
      if (d > best) (best = d), (bi = k);
    }
    if (best > tol) {
      keep[bi] = 1;
      stack.push([i, bi], [bi, j]);
    }
  }
  return pts.filter((_, k) => keep[k]);
}

/** A closed chain of segments → loop points (the bulge rides on each start point). */
function segsToLoop(segs: Seg[], tol: number): Loop | null {
  const pts: SketchPt[] = [];
  for (const s of segs) {
    if (near(s.a, s.b, tol * 0.01) && !s.bulge) continue;
    const last = pts[pts.length - 1];
    // A zero-length edge: the point that starts it goes, the next one takes over.
    if (last && near([last[0], last[1]], s.a, tol * 0.01)) pts.pop();
    pts.push(Math.abs(s.bulge) > 1e-9 ? [s.a[0], s.a[1], 0, s.bulge] : [s.a[0], s.a[1], 0]);
  }
  // The closing point repeats the first.
  while (pts.length > 1 && near([pts[pts.length - 1][0], pts[pts.length - 1][1]], [pts[0][0], pts[0][1]], tol * 0.01)) {
    const l = pts.pop()!;
    if (l[3]) return null; // a zero-length arc: nonsense
  }
  // The editor wants at least three points: split arc edges at their middle until there are.
  for (let guard = 0; pts.length < 3 && guard < 4; guard++) {
    const i = pts.findIndex((p) => p[3]);
    if (i < 0) break;
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const k = arcInfo(a, b, a[3]!);
    if (!k) break;
    const half = Math.tan(Math.atan(a[3]!) / 2);
    pts.splice(i, 1, [a[0], a[1], 0, half], [k.apex[0], k.apex[1], 0, half]);
  }
  return pts.length >= 3 ? pts : null;
}

/** Straight runs of a chain are thinned; arc segments are kept whole. */
function thinChain(segs: Seg[], tol: number): Seg[] {
  const out: Seg[] = [];
  let run: P2[] = [];
  const flush = () => {
    if (run.length >= 2) {
      const t = thin(run, tol);
      for (let i = 0; i + 1 < t.length; i++) out.push({ a: t[i], b: t[i + 1], bulge: 0 });
    }
    run = [];
  };
  for (const s of segs) {
    if (s.bulge) {
      flush();
      out.push(s);
    } else {
      if (!run.length) run.push(s.a);
      run.push(s.b);
    }
  }
  flush();
  return out;
}

/** Join loose segments end to end into closed chains. */
function chain(segs: Seg[], tol: number): { loops: Seg[][]; open: number } {
  const left = segs.slice();
  const loops: Seg[][] = [];
  let open = 0;
  while (left.length) {
    const cur = [left.shift()!];
    for (;;) {
      const end = cur[cur.length - 1].b;
      if (near(end, cur[0].a, tol) && cur.length > 1) break;
      const i = left.findIndex((s) => near(s.a, end, tol) || near(s.b, end, tol));
      if (i < 0) break;
      const s = left.splice(i, 1)[0];
      cur.push(near(s.a, end, tol) ? { ...s, a: end } : { a: end, b: s.a, bulge: -s.bulge });
    }
    const closed = near(cur[cur.length - 1].b, cur[0].a, tol);
    if (closed) loops.push(cur);
    else open++;
  }
  return { loops, open };
}

function finish(chains: Seg[][], extra: Loop[], tol: number, skipped: number, note: string[]): ImportResult {
  const loops: Loop[] = [];
  for (const c of chains) {
    const l = segsToLoop(thinChain(c, tol), tol);
    if (l) loops.push(l);
    else skipped++;
  }
  loops.push(...extra);
  // Round to 0.001 mm so the numbers in the editor stay readable.
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const out = loops.map((l) => l.map((p) => (p[3] ? [r3(p[0]), r3(p[1]), r3(p[2]), p[3]] : [r3(p[0]), r3(p[1]), r3(p[2])]) as SketchPt));
  return { loops: out, skipped, note };
}

/* ---------- SVG ---------- */

type M = [number, number, number, number, number, number]; // a b c d e f
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const ap = (m: M, p: P2): P2 => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

function nums(s: string): number[] {
  return (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
}

function parseTransform(s: string | undefined): M {
  let m = I;
  if (!s) return m;
  for (const [, fn, args] of s.matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const v = nums(args);
    let t: M = I;
    const rad = ((v[0] ?? 0) * Math.PI) / 180;
    if (fn === 'matrix' && v.length >= 6) t = v.slice(0, 6) as M;
    else if (fn === 'translate') t = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0];
    else if (fn === 'scale') t = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
    else if (fn === 'rotate') {
      const r: M = [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0];
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      t = mul(mul([1, 0, 0, 1, cx, cy], r), [1, 0, 0, 1, -cx, -cy]);
    } else if (fn === 'skewX') t = [1, 0, Math.tan(rad), 1, 0, 0];
    else if (fn === 'skewY') t = [1, Math.tan(rad), 0, 1, 0, 0];
    m = mul(m, t);
  }
  return m;
}

/** Keeps circles circles: a rotation / uniform scale / mirror, no skew. */
const similar = (m: M) => Math.abs(m[0] * m[0] + m[1] * m[1] - (m[2] * m[2] + m[3] * m[3])) < 1e-9 * (1 + m[0] * m[0] + m[1] * m[1]) && Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-9 * (1 + Math.abs(m[0]) + Math.abs(m[1]));

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, k, , v1, v2] of s.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[k] = v1 ?? v2 ?? '';
  // style="fill:none; display:none" — only display matters here.
  const st = out.style;
  if (st) for (const [, k, v] of st.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) if (!(k in out)) out[k] = v.trim();
  return out;
}

/** A length with units → user units (px at 96 dpi = 1 user unit). */
function lengthMm(s: string | undefined): number | null {
  if (!s) return null;
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*(mm|cm|in|pt|pc|px|q)?\s*$/i.exec(s);
  if (!m) return null;
  const v = Number(m[1]);
  const per: Record<string, number> = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, q: 0.25 };
  return v * per[(m[2] ?? 'px').toLowerCase()];
}

/** Bezier sample count from the control polygon's length. */
const bezSteps = (pts: P2[], scale: number) => {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return Math.max(4, Math.min(64, Math.ceil((l * scale) / 0.5)));
};

/** Subpaths of a path's d attribute, in the element's own coordinates. Arc commands come back as centre form. */
type Piece = { kind: 'line'; to: P2 } | { kind: 'arc'; rx: number; ry: number; phi: number; large: boolean; sweep: boolean; to: P2 };
function parsePath(d: string): { start: P2; pieces: Piece[]; closed: boolean }[] {
  const toks = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const subs: { start: P2; pieces: Piece[]; closed: boolean }[] = [];
  let cur: P2 = [0, 0], start: P2 = [0, 0];
  let sub: (typeof subs)[number] | null = null;
  let cmd = '', i = 0, lastCtl: P2 | null = null, lastKind = '';
  const num = () => Number(toks[i++]);
  const isNum = () => i < toks.length && !/^[A-Za-z]$/.test(toks[i]);
  // Béziers are flattened here into line pieces, at a fixed fine step (thinned later).
  const bez = (ctl: P2[]) => {
    const p = [cur, ...ctl];
    const n = bezSteps(p, 1);
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      const q: P2 =
        p.length === 4
          ? [u * u * u * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t * t * t * p[3][0], u * u * u * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t * t * t * p[3][1]]
          : [u * u * p[0][0] + 2 * u * t * p[1][0] + t * t * p[2][0], u * u * p[0][1] + 2 * u * t * p[1][1] + t * t * p[2][1]];
      sub!.pieces.push({ kind: 'line', to: k === n ? p[p.length - 1] : q });
    }
    cur = p[p.length - 1];
  };
  while (i < toks.length) {
    if (!isNum()) cmd = toks[i++];
    else if (!cmd) {
      i++;
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const o: P2 = rel ? cur : [0, 0];
    if (C === 'Z') {
      if (sub) sub.closed = true;
      cur = start;
      sub = null;
      lastKind = 'Z';
      cmd = ''; // stray numbers after Z are ignored
      continue;
    }
    if (!isNum()) continue;
    if (C !== 'M' && !sub) {
      sub = { start: cur, pieces: [], closed: false };
      subs.push(sub);
    }
    const before = cur;
    switch (C) {
      case 'M': {
        cur = [o[0] + num(), o[1] + num()];
        start = cur;
        sub = { start: cur, pieces: [], closed: false };
        subs.push(sub);
        cmd = rel ? 'l' : 'L'; // more pairs after M are lines
        break;
      }
      case 'L':
        cur = [o[0] + num(), o[1] + num()];
        sub!.pieces.push({ kind: 'line', to: cur });
        break;
      case 'H':
        cur = [(rel ? cur[0] : 0) + num(), cur[1]];
        sub!.pieces.push({ kind: 'line', to: cur });
        break;
      case 'V':
        cur = [cur[0], (rel ? cur[1] : 0) + num()];
        sub!.pieces.push({ kind: 'line', to: cur });
        break;
      case 'C': {
        const c1: P2 = [o[0] + num(), o[1] + num()], c2: P2 = [o[0] + num(), o[1] + num()], e: P2 = [o[0] + num(), o[1] + num()];
        bez([c1, c2, e]);
        lastCtl = c2;
        break;
      }
      case 'S': {
        const c1: P2 = lastCtl && 'CS'.includes(lastKind) ? [2 * before[0] - lastCtl[0], 2 * before[1] - lastCtl[1]] : before;
        const c2: P2 = [o[0] + num(), o[1] + num()], e: P2 = [o[0] + num(), o[1] + num()];
        bez([c1, c2, e]);
        lastCtl = c2;
        break;
      }
      case 'Q': {
        const c1: P2 = [o[0] + num(), o[1] + num()], e: P2 = [o[0] + num(), o[1] + num()];
        bez([c1, e]);
        lastCtl = c1;
        break;
      }
      case 'T': {
        const c1: P2 = lastCtl && 'QT'.includes(lastKind) ? [2 * before[0] - lastCtl[0], 2 * before[1] - lastCtl[1]] : before;
        const e: P2 = [o[0] + num(), o[1] + num()];
        bez([c1, e]);
        lastCtl = c1;
        break;
      }
      case 'A': {
        const rx = Math.abs(num()), ry = Math.abs(num()), phi = num();
        // Flags may be written without separators ("a5 5 0 105 5"): read them one character at a time.
        const flag = () => {
          const t = toks[i];
          if (t === '0' || t === '1') return i++, t === '1';
          if (t && /^[01]/.test(t)) return (toks[i] = t.slice(1)), t[0] === '1';
          return i++, Number(t) !== 0;
        };
        const large = flag(), sweep = flag();
        cur = [o[0] + num(), o[1] + num()];
        sub!.pieces.push({ kind: 'arc', rx, ry, phi, large, sweep, to: cur });
        break;
      }
      default:
        i++;
    }
    lastKind = C;
    if (!'CSQT'.includes(C)) lastCtl = null;
  }
  return subs.filter((s) => s.pieces.length);
}

/** SVG arc (endpoint form) → centre form, per the SVG spec's appendix. */
function arcCentre(p0: P2, a: Extract<Piece, { kind: 'arc' }>) {
  const p1 = a.to;
  let { rx, ry } = a;
  if (rx < 1e-12 || ry < 1e-12) return null;
  const phi = (a.phi * Math.PI) / 180, cs = Math.cos(phi), sn = Math.sin(phi);
  const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2;
  const x1 = cs * dx + sn * dy, y1 = -sn * dx + cs * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) (rx *= Math.sqrt(lam)), (ry *= Math.sqrt(lam));
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let k = den > 0 ? Math.sqrt(Math.max(0, num / den)) : 0;
  if (a.large === a.sweep) k = -k;
  const cxp = (k * rx * y1) / ry, cyp = (-k * ry * x1) / rx;
  const cx = cs * cxp - sn * cyp + (p0[0] + p1[0]) / 2, cy = sn * cxp + cs * cyp + (p0[1] + p1[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!a.sweep && dt > 0) dt -= 2 * Math.PI;
  else if (a.sweep && dt < 0) dt += 2 * Math.PI;
  return { cx, cy, rx, ry, phi, t1, dt };
}

/** One subpath → segments in mm (m maps element coordinates to mm, y up). */
function subpathSegs(sp: ReturnType<typeof parsePath>[number], m: M): Seg[] {
  const segs: Seg[] = [];
  let cur = sp.start;
  const keepArcs = similar(m);
  for (const pc of sp.pieces) {
    if (pc.kind === 'line') {
      segs.push({ a: ap(m, cur), b: ap(m, pc.to), bulge: 0 });
    } else {
      const c = arcCentre(cur, pc);
      if (!c) segs.push({ a: ap(m, cur), b: ap(m, pc.to), bulge: 0 });
      else if (keepArcs && Math.abs(c.rx - c.ry) <= 1e-6 * Math.max(c.rx, c.ry)) {
        // A circular arc: pieces of ≤ 180°, each bulge read off where its middle lands after the transform.
        const n = Math.max(1, Math.ceil(Math.abs(c.dt) / Math.PI - 1e-9));
        const at = (t: number): P2 => [c.cx + c.rx * Math.cos(t), c.cy + c.rx * Math.sin(t)];
        for (let k = 0; k < n; k++) {
          const t0 = c.t1 + (c.dt * k) / n, t1 = c.t1 + (c.dt * (k + 1)) / n;
          const a = ap(m, k === 0 ? cur : at(t0)), b = ap(m, k === n - 1 ? pc.to : at(t1)), mid = ap(m, at((t0 + t1) / 2));
          const ch = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const left = ch > 1e-12 ? ((mid[0] - (a[0] + b[0]) / 2) * -(b[1] - a[1]) + (mid[1] - (a[1] + b[1]) / 2) * (b[0] - a[0])) / ch : 0;
          segs.push({ a, b, bulge: ch > 1e-12 ? (2 * left) / ch : 0 });
        }
      } else {
        // An ellipse (or a skewed circle): flattened.
        const n = Math.max(8, Math.min(96, Math.ceil((Math.abs(c.dt) / (2 * Math.PI)) * 96)));
        let prev = ap(m, cur);
        const cs = Math.cos(c.phi), sn = Math.sin(c.phi);
        for (let k = 1; k <= n; k++) {
          const t = c.t1 + (c.dt * k) / n;
          const ex = c.rx * Math.cos(t), ey = c.ry * Math.sin(t);
          const q = k === n ? ap(m, pc.to) : ap(m, [c.cx + cs * ex - sn * ey, c.cy + sn * ex + cs * ey]);
          segs.push({ a: prev, b: q, bulge: 0 });
          prev = q;
        }
      }
    }
    cur = pc.to;
  }
  // Close it: a last straight edge back to the start if the path stops short.
  const first = segs[0]?.a, last = segs[segs.length - 1]?.b;
  if (first && last && !near(first, last, 1e-9)) segs.push({ a: last, b: first, bulge: 0 });
  return segs;
}

export function parseSvg(text: string): ImportResult {
  const note: string[] = [];
  // Comments, CDATA and <defs> / <symbol> / <clipPath> / <mask> / <pattern> contents aren't drawn.
  const src = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<(defs|symbol|clipPath|mask|pattern|marker|metadata|style|script)\b[\s\S]*?<\/\1\s*>/gi, '');
  const root = /<svg\b([^>]*)>/i.exec(src);
  if (!root) throw new Error('不是 SVG 檔（找不到 <svg>）');
  const ra = attrs(root[1]);
  // User units → mm: from width / height against the viewBox, else 96 dpi.
  const vb = nums(ra.viewBox ?? '');
  const wmm = lengthMm(ra.width), hmm = lengthMm(ra.height);
  let sx = 25.4 / 96, sy = 25.4 / 96, ox = 0, oy = 0;
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    ox = vb[0];
    oy = vb[1];
    if (wmm || hmm) {
      sx = (wmm ?? (hmm! * vb[2]) / vb[3]) / vb[2];
      sy = (hmm ?? (wmm! * vb[3]) / vb[2]) / vb[3];
      // preserveAspectRatio: keep it uniform (the smaller scale), as browsers do by default.
      if (!/none/.test(ra.preserveAspectRatio ?? '')) sx = sy = Math.min(sx, sy);
    }
  }
  if (!ra.width && !ra.viewBox) note.push('檔案沒寫尺寸單位，以 96 dpi 換算成 mm');
  // Flip y (SVG grows downwards).
  const base: M = mul([sx, 0, 0, -sy, 0, 0], [1, 0, 0, 1, -ox, -oy]);

  const stack: { m: M; hidden: boolean; tag: string }[] = [{ m: base, hidden: false, tag: 'svg' }];
  const chains: Seg[][] = [];
  const extra: Loop[] = [];
  let skipped = 0;
  for (const t of src.slice(root.index + root[0].length).matchAll(/<(\/?)([\w:-]+)([^>]*?)(\/?)>/g)) {
    const [, close, rawName, rest, self] = t;
    const name = rawName.replace(/^svg:/, '');
    if (close) {
      // Pop back to the matching open tag.
      for (let k = stack.length - 1; k > 0; k--)
        if (stack[k].tag === name) {
          stack.length = k;
          break;
        }
      continue;
    }
    const a = attrs(rest);
    const top = stack[stack.length - 1];
    const m = mul(top.m, parseTransform(a.transform));
    const hidden = top.hidden || a.display === 'none' || a.visibility === 'hidden';
    if (!self) stack.push({ m, hidden, tag: name });
    if (hidden) continue;
    const f = (k: string, d = 0) => {
      const v = parseFloat(a[k] ?? '');
      return Number.isFinite(v) ? v : d;
    };
    let d = '';
    if (name === 'path') d = a.d ?? '';
    else if (name === 'polygon' || name === 'polyline') {
      const v = nums(a.points ?? '');
      if (v.length >= 4) d = 'M' + v.slice(0, v.length - (v.length % 2)).join(' ') + 'Z';
    } else if (name === 'rect') {
      const [x, y, w, h] = [f('x'), f('y'), f('width'), f('height')];
      if (!(w > 0 && h > 0)) continue;
      let rx = a.rx !== undefined ? f('rx') : f('ry'), ry = a.ry !== undefined ? f('ry') : rx;
      rx = Math.min(Math.max(0, rx), w / 2);
      ry = Math.min(Math.max(0, ry), h / 2);
      d =
        rx > 0 && ry > 0
          ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
          : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
    } else if (name === 'circle' || name === 'ellipse') {
      const [cx, cy] = [f('cx'), f('cy')];
      const rx = name === 'circle' ? f('r') : f('rx'), ry = name === 'circle' ? f('r') : f('ry');
      if (!(rx > 0 && ry > 0)) continue;
      // A circle that stays a circle becomes the editor's circle (diameter editable).
      if (rx === ry && similar(m)) {
        const c = ap(m, [cx, cy]);
        const D = 2 * rx * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
        extra.push(circleLoop(D, c[0], c[1]));
        continue;
      }
      d = `M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z`;
    } else continue;
    for (const sp of parsePath(d)) {
      const segs = subpathSegs(sp, m);
      if (segs.length) chains.push(segs);
      else skipped++;
    }
  }
  return finish(chains, extra, 0.02, skipped, note);
}

/* ---------- DXF ---------- */

const UNITS: Record<number, [number, string]> = {
  1: [25.4, '英吋'],
  2: [304.8, '英呎'],
  4: [1, 'mm'],
  5: [10, 'cm'],
  6: [1000, 'm'],
  8: [25.4e-6, '微英吋'],
  9: [0.0254, 'mil'],
  10: [914.4, '碼'],
  14: [100, 'dm'],
};

export function parseDxf(text: string): ImportResult {
  const lines = text.split(/\r?\n/);
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const c = parseInt(lines[i].trim(), 10);
    if (!Number.isFinite(c)) throw new Error('不是文字格式的 DXF 檔（二進位 DXF 不支援）');
    pairs.push([c, lines[i + 1].trim()]);
  }
  if (!pairs.some(([c, v]) => c === 0 && v === 'SECTION')) throw new Error('不是 DXF 檔（找不到 SECTION）');
  const note: string[] = [];
  // $INSUNITS in the header: drawing units → mm.
  let k = 1;
  const iu = pairs.findIndex(([c, v]) => c === 9 && v === '$INSUNITS');
  if (iu >= 0 && pairs[iu + 1]?.[0] === 70) {
    const u = UNITS[parseInt(pairs[iu + 1][1], 10)];
    if (u) {
      k = u[0];
      if (u[0] !== 1) note.push(`圖面單位是${u[1]}，已換算成 mm`);
    }
  }
  // Entities: from the ENTITIES section (BLOCKS aren't expanded).
  const s = pairs.findIndex(([c, v], i) => c === 2 && v === 'ENTITIES' && pairs[i - 1]?.[1] === 'SECTION');
  if (s < 0) throw new Error('DXF 檔裡沒有 ENTITIES');
  const ents: { type: string; g: [number, string][] }[] = [];
  for (let i = s + 1; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0) {
      if (v === 'ENDSEC') break;
      ents.push({ type: v, g: [] });
    } else ents[ents.length - 1]?.g.push([c, v]);
  }
  const P = (x: number, y: number): P2 => [x * k, y * k];
  const num = (g: [number, string][], c: number, d = 0) => {
    const f = g.find(([cc]) => cc === c);
    const v = f ? parseFloat(f[1]) : NaN;
    return Number.isFinite(v) ? v : d;
  };
  const loose: Seg[] = [];
  const chains: Seg[][] = [];
  const extra: Loop[] = [];
  let skipped = 0;
  const unsupported = new Set<string>();
  const polySegs = (vs: { p: P2; b: number }[], closed: boolean, into: Seg[][] | null) => {
    const segs: Seg[] = [];
    const n = vs.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = vs[i], b = vs[(i + 1) % n];
      if (near(a.p, b.p, 1e-9)) continue;
      // DXF bulge: + turns counter-clockwise (middle to the right of the chord) — ours is the other way round.
      segs.push({ a: a.p, b: b.p, bulge: -Math.max(-4, Math.min(4, a.b)) });
    }
    if (into && (closed || (n > 2 && near(vs[0].p, vs[n - 1].p, 1e-6 * Math.max(1, k))))) into.push(segs);
    else loose.push(...segs);
  };
  for (let ei = 0; ei < ents.length; ei++) {
    const { type, g } = ents[ei];
    // Extrusion direction (0,0,-1) mirrors x (OCS); anything else off-plane isn't handled.
    const flip = num(g, 230, 1) < 0 ? -1 : 1;
    const X = (x: number) => x * flip;
    const B = (b: number) => b * flip;
    if (type === 'LWPOLYLINE') {
      const vs: { p: P2; b: number }[] = [];
      for (const [c, v] of g) {
        if (c === 10) vs.push({ p: [X(parseFloat(v)) * k, 0], b: 0 });
        else if (c === 20 && vs.length) vs[vs.length - 1].p[1] = parseFloat(v) * k;
        else if (c === 42 && vs.length) vs[vs.length - 1].b = B(parseFloat(v) || 0);
      }
      if (vs.some((q) => !Number.isFinite(q.p[0] + q.p[1]))) {
        skipped++;
        continue;
      }
      polySegs(vs, (num(g, 70) & 1) === 1, chains);
    } else if (type === 'POLYLINE') {
      const flags = num(g, 70);
      const vs: { p: P2; b: number }[] = [];
      for (ei++; ei < ents.length && ents[ei].type === 'VERTEX'; ei++) {
        const vg = ents[ei].g;
        vs.push({ p: P(X(num(vg, 10)), num(vg, 20)), b: B(num(vg, 42)) });
      }
      if (flags & (16 | 64)) {
        skipped++; // 3D mesh / polyface
        continue;
      }
      polySegs(vs, (flags & 1) === 1, chains);
    } else if (type === 'LINE') {
      loose.push({ a: P(X(num(g, 10)), num(g, 20)), b: P(X(num(g, 11)), num(g, 21)), bulge: 0 });
    } else if (type === 'CIRCLE') {
      const r = num(g, 40) * k;
      if (r > 0) extra.push(circleLoop(2 * r, X(num(g, 10)) * k, num(g, 20) * k));
    } else if (type === 'ARC') {
      const r = num(g, 40) * k;
      if (!(r > 0)) continue;
      let a0 = (num(g, 50) * Math.PI) / 180, a1 = (num(g, 51) * Math.PI) / 180;
      let sw = a1 - a0;
      while (sw <= 0) sw += 2 * Math.PI;
      while (sw > 2 * Math.PI) sw -= 2 * Math.PI;
      if (flip < 0) (a0 = Math.PI - a0), (sw = -sw); // mirrored: runs the other way
      const segs = arcSegs(P(X(num(g, 10)), num(g, 20)), r, a0, sw);
      if (Math.abs(sw - 2 * Math.PI) < 1e-9) chains.push(segs);
      else loose.push(...segs);
    } else if (type === 'ELLIPSE') {
      const c = P(X(num(g, 10)), num(g, 20)), mj: P2 = [X(num(g, 11)) * k, num(g, 21) * k], ratio = num(g, 40, 1);
      const t0 = num(g, 41);
      let t1 = num(g, 42, 2 * Math.PI);
      while (t1 <= t0) t1 += 2 * Math.PI;
      const mn: P2 = [-mj[1] * ratio * flip, mj[0] * ratio * flip];
      const n = Math.max(8, Math.ceil(((t1 - t0) / (2 * Math.PI)) * 96));
      const pts: P2[] = [];
      for (let i = 0; i <= n; i++) {
        const t = t0 + ((t1 - t0) * i) / n;
        pts.push([c[0] + mj[0] * Math.cos(t) + mn[0] * Math.sin(t), c[1] + mj[1] * Math.cos(t) + mn[1] * Math.sin(t)]);
      }
      const segs = pts.slice(1).map((b, i) => ({ a: pts[i], b, bulge: 0 }));
      if (t1 - t0 >= 2 * Math.PI - 1e-9) chains.push(segs);
      else loose.push(...segs);
    } else if (type === 'SPLINE') {
      // Fit points if there are any, else the control polygon (close enough for outlines from most tools).
      const xs = g.filter(([c]) => c === 11).map(([, v]) => parseFloat(v));
      const ys = g.filter(([c]) => c === 21).map(([, v]) => parseFloat(v));
      const cx = g.filter(([c]) => c === 10).map(([, v]) => parseFloat(v));
      const cy = g.filter(([c]) => c === 20).map(([, v]) => parseFloat(v));
      const [ux, uy] = xs.length >= 2 ? [xs, ys] : [cx, cy];
      const pts = ux.map((x, i) => P(X(x), uy[i])).filter((p) => Number.isFinite(p[0] + p[1]));
      if (pts.length < 2) continue;
      const closed = (num(g, 70) & 1) === 1 || near(pts[0], pts[pts.length - 1], 1e-6);
      const segs = pts.slice(1).map((b, i) => ({ a: pts[i], b, bulge: 0 }));
      if (closed && !near(pts[0], pts[pts.length - 1], 1e-9)) segs.push({ a: pts[pts.length - 1], b: pts[0], bulge: 0 });
      if (closed) chains.push(segs);
      else loose.push(...segs);
      if (xs.length < 2) note.push('SPLINE 以控制點近似');
    } else if (type === 'INSERT') unsupported.add('INSERT（圖塊）');
    else if (!['TEXT', 'MTEXT', 'DIMENSION', 'HATCH', 'POINT', 'VIEWPORT', 'ATTRIB', 'ATTDEF', 'SEQEND', 'VERTEX'].includes(type)) {
      unsupported.add(type);
    }
  }
  const tol = Math.max(1e-3, 1e-4 * Math.max(1, ...loose.flatMap((s) => [Math.abs(s.a[0]), Math.abs(s.a[1])])));
  const { loops, open } = chain(loose, tol);
  if (open) note.push(`${open} 段線沒有接成封閉輪廓，略過`);
  if (unsupported.size) note.push(`不支援的物件：${[...unsupported].join('、')}`);
  return finish([...chains, ...loops], extra, 0.02, skipped, [...new Set(note)]);
}

/** By extension / content. Throws with a message for the user on a file it can't read. */
export function importVector(name: string, text: string): ImportResult {
  const isSvg = /\.svg$/i.test(name) || /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg\b/i.test(text);
  const r = isSvg ? parseSvg(text) : parseDxf(text);
  if (!r.loops.length) throw new Error('檔案裡找不到封閉的輪廓');
  if (r.loops.length > MAX_IMPORT_LOOPS) throw new Error(`輪廓太多（${r.loops.length} 個，上限 ${MAX_IMPORT_LOOPS}）`);
  const n = r.loops.reduce((s, l) => s + l.length, 0);
  if (n > MAX_IMPORT_POINTS) throw new Error(`點太多（${n} 個，上限 ${MAX_IMPORT_POINTS}）——先在原軟體裡簡化`);
  return r;
}
