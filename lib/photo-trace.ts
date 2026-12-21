/**
 * Tool photo → outline in mm (roadmap phase 7).
 *
 * A tool is photographed lying on a sheet of known size (A4, a cutting mat).
 * The sheet's four corners give the perspective; the photo is straightened to
 * a top view at a known scale, the dark shape on it is traced, and the outline
 * becomes a sketch that is cut out of a solid Gridfinity bin.
 *
 * A photo only gives the flat outline: depth and side shape are measured and
 * typed in. Pure: arrays in, arrays out (no DOM), so it runs in tests as is.
 */
import { traceContours, polygonArea, type GrayImage } from './image';

export type Pt = [number, number];
/** Sheet corners in the photo, in pixels: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];

export const PAPERS: { id: string; label: string; w: number; h: number }[] = [
  { id: 'a4', label: 'A4（210 × 297）', w: 210, h: 297 },
  { id: 'a5', label: 'A5（148 × 210）', w: 148, h: 210 },
  { id: 'a3', label: 'A3（297 × 420）', w: 297, h: 420 },
  { id: 'letter', label: 'Letter（215.9 × 279.4）', w: 215.9, h: 279.4 },
  { id: 'custom', label: '自訂（方格墊、已知尺寸的板子）', w: 200, h: 200 },
];

/* ---------- Perspective ---------- */

/** 3×3 matrix (row-major, h[8] = 1) taking each `from` point to its `to` point. Null when the points are degenerate. */
export function homography(from: Quad, to: Quad): number[] | null {
  // Eight equations in eight unknowns, solved by Gaussian elimination with pivoting.
  const a: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i];
    const [u, v] = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-10) return null;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = a[r][c] / a[c][c];
      if (k) for (let j = c; j < 9; j++) a[r][j] -= k * a[c][j];
    }
  }
  return [...a.map((row, i) => row[8] / row[i]), 1];
}

export function applyH(h: number[], [x, y]: Pt): Pt {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Is the sheet lying landscape in the photo (its top edge the long one)? */
export function isLandscape(q: Quad): boolean {
  return dist(q[0], q[1]) + dist(q[3], q[2]) > dist(q[0], q[3]) + dist(q[1], q[2]);
}

export interface Rectified {
  img: GrayImage;
  /** Pixels per mm of the straightened picture. */
  ppm: number;
  /** Sheet size as it lies in the picture, mm. */
  w: number;
  h: number;
}

/**
 * Straighten the sheet to a top view. `paperW` × `paperH` in mm, either way
 * round: the longer side goes along the longer pair of marked edges.
 */
export function rectify(photo: GrayImage, corners: Quad, paperW: number, paperH: number, ppm = 4): Rectified | null {
  const long = Math.max(paperW, paperH), short = Math.min(paperW, paperH);
  const [w, h] = isLandscape(corners) ? [long, short] : [short, long];
  const W = Math.max(8, Math.round(w * ppm)), H = Math.max(8, Math.round(h * ppm));
  const back = homography([[0, 0], [W, 0], [W, H], [0, H]], corners);
  if (!back) return null;
  const gray = new Float32Array(W * H);
  const alpha = new Float32Array(W * H).fill(1);
  const { width: pw, height: ph, gray: src } = photo;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [sx, sy] = applyH(back, [x + 0.5, y + 0.5]);
      // Bilinear sample, clamped at the photo's edge.
      const fx = Math.min(pw - 1, Math.max(0, sx - 0.5)), fy = Math.min(ph - 1, Math.max(0, sy - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(pw - 1, x0 + 1), y1 = Math.min(ph - 1, y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      gray[y * W + x] =
        (src[y0 * pw + x0] * (1 - tx) + src[y0 * pw + x1] * tx) * (1 - ty) + (src[y1 * pw + x0] * (1 - tx) + src[y1 * pw + x1] * tx) * ty;
    }
  }
  return { img: { width: W, height: H, gray, alpha }, ppm, w, h };
}

/* ---------- Finding things ---------- */

/** Otsu's threshold of the values in `gray` (0–1): the split that best separates dark from light. */
export function otsu(gray: Float32Array, step = 1): number {
  const hist = new Float64Array(256);
  let n = 0;
  for (let i = 0; i < gray.length; i += step) {
    hist[Math.min(255, Math.max(0, Math.round(gray[i] * 255)))]++;
    n++;
  }
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 127, bestVar = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) ** 2;
    if (v > bestVar) {
      bestVar = v;
      best = t;
    }
  }
  return (best + 0.5) / 255;
}

/** Largest 4-connected group of set cells; returns a mask of just that group and its size. */
export function largestBlob(mask: Uint8Array, w: number, h: number): { mask: Uint8Array; size: number } {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best = 0, bestSize = 0, next = 0;
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || label[i]) continue;
    next++;
    let top = 0, size = 0;
    stack[top++] = i;
    label[i] = next;
    while (top) {
      const p = stack[--top];
      size++;
      const x = p % w;
      if (x > 0 && mask[p - 1] && !label[p - 1]) (label[p - 1] = next), (stack[top++] = p - 1);
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) (label[p + 1] = next), (stack[top++] = p + 1);
      if (p >= w && mask[p - w] && !label[p - w]) (label[p - w] = next), (stack[top++] = p - w);
      if (p < w * (h - 1) && mask[p + w] && !label[p + w]) (label[p + w] = next), (stack[top++] = p + w);
    }
    if (size > bestSize) {
      bestSize = size;
      best = next;
    }
  }
  const out = new Uint8Array(w * h);
  if (best) for (let i = 0; i < w * h; i++) if (label[i] === best) out[i] = 1;
  return { mask: out, size: bestSize };
}

/**
 * A first guess at the sheet's corners: the largest light area, and on it the
 * points furthest toward each corner of the photo. Good when the sheet is
 * lighter than the table; the corners can be dragged afterwards. Null when
 * nothing sheet-like is found.
 */
export function findSheet(photo: GrayImage): Quad | null {
  const { width: w, height: h, gray } = photo;
  // Work on a small copy: corners to a few pixels are enough for a first guess.
  const k = Math.max(1, Math.round(Math.max(w, h) / 320));
  const sw = Math.floor(w / k), sh = Math.floor(h / k);
  if (sw < 8 || sh < 8) return null;
  const small = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) small[y * sw + x] = gray[y * k * w + x * k];
  const t = otsu(small);
  const mask = new Uint8Array(sw * sh);
  for (let i = 0; i < small.length; i++) mask[i] = small[i] > t ? 1 : 0;
  const blob = largestBlob(mask, sw, sh);
  if (blob.size < sw * sh * 0.05) return null;
  const pick = (score: (x: number, y: number) => number): Pt => {
    let bx = 0, by = 0, bs = -Infinity;
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (blob.mask[y * sw + x]) {
      const s = score(x, y);
      if (s > bs) (bs = s), (bx = x), (by = y);
    }
    return [(bx + 0.5) * k, (by + 0.5) * k];
  };
  const q: Quad = [pick((x, y) => -x - y), pick((x, y) => x - y), pick((x, y) => x + y), pick((x, y) => -x + y)];
  // Four distinct corners spanning a real area.
  const area = Math.abs(polygonArea(q));
  return area > w * h * 0.04 ? q : null;
}

/* ---------- The tool's outline ---------- */

/** Ramer–Douglas–Peucker on a closed polygon. */
export function simplify(poly: Pt[], tol: number): Pt[] {
  if (poly.length < 5) return poly;
  // Split at the two points furthest apart, simplify each half as an open line.
  let a = 0, b = 0, far = -1;
  for (let i = 0; i < poly.length; i++) {
    const d = dist(poly[0], poly[i]);
    if (d > far) (far = d), (b = i);
  }
  far = -1;
  for (let i = 0; i < poly.length; i++) {
    const d = dist(poly[b], poly[i]);
    if (d > far) (far = d), (a = i);
  }
  const [i0, i1] = a < b ? [a, b] : [b, a];
  const open = (pts: Pt[]): Pt[] => {
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const todo: [number, number][] = [[0, pts.length - 1]];
    while (todo.length) {
      const [s, e] = todo.pop()!;
      const [x1, y1] = pts[s], [x2, y2] = pts[e];
      const len = Math.hypot(x2 - x1, y2 - y1) || 1e-9;
      let worst = -1, wi = -1;
      for (let i = s + 1; i < e; i++) {
        const d = Math.abs((x2 - x1) * (y1 - pts[i][1]) - (x1 - pts[i][0]) * (y2 - y1)) / len;
        if (d > worst) (worst = d), (wi = i);
      }
      if (worst > tol) {
        keep[wi] = 1;
        todo.push([s, wi], [wi, e]);
      }
    }
    return pts.filter((_, i) => keep[i]);
  };
  const first = open(poly.slice(i0, i1 + 1));
  const second = open([...poly.slice(i1), ...poly.slice(0, i0 + 1)]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

export interface ToolOutline {
  /** Outline in mm, counter-clockwise, y up, centred on its bounding box. */
  loop: Pt[];
  /** Bounding box size, mm. */
  w: number;
  h: number;
  /** Area inside the outline, mm². */
  area: number;
  /** Where the outline's centre is on the sheet, mm from the sheet's top-left. */
  at: Pt;
  /** The outline in straightened-picture pixels (for drawing over the preview). */
  px: Pt[];
  /** True when the shape touches the edge of the sheet: part of the tool is probably off it. */
  clipped: boolean;
}

export interface TraceOptions {
  /** Darker than this (0–1) is the tool. Default: Otsu's threshold of the sheet. */
  threshold?: number;
  /** Ignore this much around the sheet's edge, mm (shadows, the table showing through). */
  border?: number;
  /** Outline accuracy, mm. */
  tolerance?: number;
  /** Most points in the outline (the tolerance is loosened until it fits). */
  maxPoints?: number;
}

/** The largest dark shape on the straightened sheet, as an outline in mm. Null when there is none. */
export function traceTool(r: Rectified, opt: TraceOptions = {}): ToolOutline | null {
  const { width: W, height: H, gray } = r.img;
  const border = Math.round((opt.border ?? 3) * r.ppm);
  const threshold = opt.threshold ?? otsu(gray, 3);
  const mask = new Uint8Array(W * H);
  for (let y = border; y < H - border; y++) for (let x = border; x < W - border; x++) if (gray[y * W + x] < threshold) mask[y * W + x] = 1;
  const blob = largestBlob(mask, W, H);
  // Smaller than 5 × 5 mm is dirt, not a tool.
  if (blob.size < 25 * r.ppm * r.ppm) return null;
  const field = new Float32Array(W * H);
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let i = 0; i < W * H; i++) if (blob.mask[i]) {
    field[i] = 1;
    const x = i % W, y = (i / W) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const loops = traceContours(field, W, H, 0.5, 4) as Pt[][];
  if (!loops.length) return null;
  // The outer boundary only: holes (scissor handles, wrench rings) are part of the pocket.
  let outer = loops[0], big = 0;
  for (const l of loops) {
    const a = Math.abs(polygonArea(l));
    if (a > big) (big = a), (outer = l);
  }
  const maxPoints = opt.maxPoints ?? 160;
  let tol = (opt.tolerance ?? 0.25) * r.ppm;
  let px = simplify(outer, tol);
  while (px.length > maxPoints && tol < 4 * r.ppm) {
    tol *= 1.5;
    px = simplify(outer, tol);
  }
  if (px.length < 3) return null;
  const xs = px.map((p) => p[0]), ys = px.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  // Pixels have y down; the sketch has y up.
  let loop = px.map(([x, y]) => [(x - cx) / r.ppm, -(y - cy) / r.ppm] as Pt);
  if (polygonArea(loop) < 0) {
    loop = loop.reverse();
    px = [...px].reverse();
  }
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    loop: loop.map(([x, y]) => [round(x), round(y)] as Pt),
    w: (maxX - minX) / r.ppm,
    h: (maxY - minY) / r.ppm,
    area: Math.abs(polygonArea(loop)),
    at: [cx / r.ppm, cy / r.ppm],
    px,
    clipped: x0 <= border || y0 <= border || x1 >= W - 1 - border || y1 >= H - 1 - border,
  };
}

/** Turn an outline a quarter turn counter-clockwise (to lie the other way in the bin). */
export function quarterTurn(loop: Pt[]): Pt[] {
  return loop.map(([x, y]) => [-y, x] as Pt);
}

/* ---------- Fitting a Gridfinity bin ---------- */

export const GRID_MM = 42;
/** Outer wall kept around the pocket, mm (on top of the clearance). */
export const BIN_MARGIN = 2;
/**
 * Solid kept under the pocket, mm: the bin's feet take the bottom 4.75 mm and
 * have gaps between cells, so a pocket must end above them with a floor left.
 */
export const BIN_FLOOR = 6;
export const MAX_GRID = 6;

export interface BinFit {
  gridX: number;
  gridY: number;
  /** Height in 7 mm units. */
  units: number;
  /** Turn the outline a quarter turn so it fits fewer cells. */
  turn: boolean;
  /** False when the tool is larger than the biggest bin (6 × 6). */
  fits: boolean;
}

/**
 * The smallest bin for a pocket of w × h mm and a given depth. A grid cell is
 * 42 mm with 0.5 mm play, so n cells give 42n − 0.5 mm outside. The long side
 * goes along X (bins are usually wider than deep): an upright outline is
 * turned. Height: the pocket plus the floor, in 7 mm units (at least 2).
 */
export function fitBin(w: number, h: number, depth: number, clearance: number): BinFit {
  const cells = (len: number) => Math.max(1, Math.ceil((len + 2 * (clearance + BIN_MARGIN) + 0.5) / GRID_MM));
  const turn = h > w;
  const g = turn ? [cells(h), cells(w)] : [cells(w), cells(h)];
  const ok = (v: number[]) => v[0] <= MAX_GRID && v[1] <= MAX_GRID;
  return {
    gridX: Math.min(MAX_GRID, g[0]),
    gridY: Math.min(MAX_GRID, g[1]),
    units: Math.min(15, Math.max(2, Math.ceil((depth + BIN_FLOOR) / 7))),
    turn,
    fits: ok(g),
  };
}
