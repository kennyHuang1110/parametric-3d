/**
 * Grayscale images for image-driven templates. Pure functions: used by the
 * worker and by templates, testable in Node.
 */

export interface GrayImage {
  width: number;
  height: number;
  /** Row-major, row 0 at the top. 0 = black, 1 = white. */
  gray: Float32Array;
  /** 0 = transparent, 1 = opaque. */
  alpha: Float32Array;
  /** Colour per pixel (r, g, b, 0–255), when the picture was decoded in colour. */
  rgb?: Uint8ClampedArray;
}

/**
 * "Ink" per pixel: 1 where the image is dark and opaque, 0 where it is light
 * or transparent. Transparent PNG logos and black-on-white drawings both work.
 */
export function inkField(img: GrayImage, invert = false): Float32Array {
  const out = new Float32Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) {
    const ink = (1 - img.gray[i]) * img.alpha[i];
    out[i] = invert ? 1 - ink : ink;
  }
  return out;
}

/** Bilinear sample of a field at pixel coordinates (pixel centres at integers), clamped. */
export function sampleField(f: Float32Array, w: number, h: number, x: number, y: number): number {
  x = Math.min(w - 1, Math.max(0, x));
  y = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const top = f[y0 * w + x0] * (1 - fx) + f[y0 * w + x1] * fx;
  const bottom = f[y1 * w + x0] * (1 - fx) + f[y1 * w + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

/**
 * Marching squares: closed loops where the field crosses `level`, in pixel
 * coordinates (x right, y down, pixel centres at integers). The field is
 * padded with zeros so every loop closes. Loops have no guaranteed
 * orientation: build the CrossSection with the 'EvenOdd' fill rule.
 * Loops enclosing less than `minArea` px² (specks) are dropped.
 */
export function traceContours(f: Float32Array, w: number, h: number, level: number, minArea = 2): [number, number][][] {
  const W = w + 2, H = h + 2;
  const v = (x: number, y: number) => (x <= 0 || y <= 0 || x > w || y > h ? 0 : f[(y - 1) * w + (x - 1)]);
  // Crossing point on each grid edge, keyed by edge id; segments join at shared edges.
  // Edge ids: horizontal (x,y)-(x+1,y) → 2*(y*W+x); vertical (x,y)-(x,y+1) → 2*(y*W+x)+1.
  const points = new Map<number, [number, number]>();
  const point = (id: number, ax: number, ay: number, bx: number, by: number) => {
    let p = points.get(id);
    if (!p) {
      const va = v(ax, ay), vb = v(bx, by);
      const t = va === vb ? 0.5 : (level - va) / (vb - va);
      p = [ax + (bx - ax) * t - 1, ay + (by - ay) * t - 1]; // undo padding
      points.set(id, p);
    }
    return id;
  };
  const segs: [number, number][] = [];
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const a = v(x, y) > level, b = v(x + 1, y) > level, c = v(x + 1, y + 1) > level, d = v(x, y + 1) > level;
      const code = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const top = () => point(2 * (y * W + x), x, y, x + 1, y);
      const bottom = () => point(2 * ((y + 1) * W + x), x, y + 1, x + 1, y + 1);
      const left = () => point(2 * (y * W + x) + 1, x, y, x, y + 1);
      const right = () => point(2 * (y * W + x + 1) + 1, x + 1, y, x + 1, y + 1);
      switch (code) {
        case 1: case 14: segs.push([left(), bottom()]); break;
        case 2: case 13: segs.push([bottom(), right()]); break;
        case 3: case 12: segs.push([left(), right()]); break;
        case 4: case 11: segs.push([top(), right()]); break;
        case 6: case 9: segs.push([top(), bottom()]); break;
        case 7: case 8: segs.push([left(), top()]); break;
        case 5: case 10: {
          // Saddle: decide by the cell centre.
          const centre = (v(x, y) + v(x + 1, y) + v(x + 1, y + 1) + v(x, y + 1)) / 4 > level;
          if ((code === 5) === centre) { segs.push([left(), top()]); segs.push([bottom(), right()]); }
          else { segs.push([left(), bottom()]); segs.push([top(), right()]); }
          break;
        }
      }
    }
  }

  // Every crossing point is shared by exactly two segments: walk the loops.
  const at = new Map<number, number[]>();
  segs.forEach(([p, q], i) => {
    for (const k of [p, q]) {
      const l = at.get(k);
      if (l) l.push(i);
      else at.set(k, [i]);
    }
  });
  const used = new Uint8Array(segs.length);
  const loops: [number, number][][] = [];
  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    const loop: [number, number][] = [];
    const start = segs[s][0];
    let cur = s;
    let from = start;
    while (!used[cur]) {
      used[cur] = 1;
      loop.push(points.get(from)!);
      const [p, q] = segs[cur];
      const next = p === from ? q : p;
      from = next;
      const cand = at.get(next)!;
      const n = cand[0] === cur ? cand[1] : cand[0];
      if (n === undefined) break;
      cur = n;
    }
    if (loop.length >= 3 && Math.abs(polygonArea(loop)) >= minArea) loops.push(loop);
  }
  return loops;
}

export function polygonArea(poly: [number, number][]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] - poly[i][0]) * (poly[j][1] + poly[i][1]);
  return a / 2;
}

/* ---------- Built-in samples (used until an image is uploaded) ---------- */

function makeImage(width: number, height: number, fn: (u: number, v: number) => number): GrayImage {
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) gray[y * width + x] = fn(x / (width - 1), y / (height - 1));
  return { width, height, gray, alpha: new Float32Array(width * height).fill(1) };
}

/** Soft shaded scene: sun, rolling hills and sky gradient (good lithophane test). */
export function sampleScene(): GrayImage {
  return makeImage(240, 180, (u, v) => {
    const sun = Math.hypot(u - 0.7, v - 0.3) < 0.12 ? 1 : 0;
    const hill1 = v > 0.62 + 0.08 * Math.sin(u * 7) ? 1 : 0;
    const hill2 = v > 0.75 + 0.06 * Math.sin(u * 11 + 1) ? 1 : 0;
    const sky = 0.55 + 0.4 * v;
    let g = sky;
    if (sun) g = 0.97;
    if (hill1) g = 0.35 + 0.15 * (v - 0.6);
    if (hill2) g = 0.15;
    return Math.min(1, Math.max(0, g));
  });
}

/** Black heart on white (outline test). */
export function sampleHeart(): GrayImage {
  return makeImage(200, 200, (u, v) => {
    const x = (u - 0.5) * 2.8, y = (0.55 - v) * 2.8;
    const inside = (x * x + y * y - 1) ** 3 - x * x * y ** 3 <= 0;
    return inside ? 0 : 1;
  });
}

/** Dark leaf with a stem and light veins (one connected vein network inside it): image-body sample. */
export function sampleLeaf(): GrayImage {
  return makeImage(240, 200, (u, v) => {
    const X = (u - 0.5) / 0.32, Y = (0.47 - v) / 0.42;
    const half = Math.abs(Y) < 1 ? Math.pow(Math.cos((Y * Math.PI) / 2), 0.8) * (1 - 0.15 * Y) : 0;
    const stem = Math.abs(X) < 0.045 && Y > -1.3 && Y <= -0.9;
    if (!(Math.abs(X) < half) && !stem) return 1;
    if (stem) return 0.1;
    // Midrib, and side veins running up and out from it; all stop short of the edge.
    const midrib = Math.abs(X) < 0.04 && Y > -0.88 && Y < 0.8;
    let side = false;
    for (const y0 of [-0.62, -0.36, -0.1, 0.16, 0.42]) {
      const t = Y - y0 - 0.55 * Math.abs(X);
      if (Math.abs(t) < 0.035 && Math.abs(X) < 0.72 * half) side = true;
    }
    return midrib || side ? 0.95 : 0.12;
  });
}

/* ---------- Colour separation ---------- */

export interface Palette {
  /** Average colour of each cluster, as #rrggbb. */
  colors: string[];
  /** Cluster index per pixel, −1 where transparent. */
  labels: Int16Array;
  /** Opaque pixel count per cluster. */
  counts: number[];
  /** Index of the cluster that owns most of the picture's border (the background), −1 when the border is transparent. */
  background: number;
}

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/**
 * Split a colour picture into at most `k` flat colours (median cut on the
 * opaque pixels, then clusters closer than `merge` in RGB distance are joined).
 * A grey picture (no rgb) is split by brightness.
 */
export function quantize(img: GrayImage, k: number, merge = 40): Palette {
  const n = img.width * img.height;
  const rgb = img.rgb ?? (() => { const o = new Uint8ClampedArray(n * 3); for (let i = 0; i < n; i++) o[i * 3] = o[i * 3 + 1] = o[i * 3 + 2] = img.gray[i] * 255; return o; })();
  const idx: number[] = [];
  for (let i = 0; i < n; i++) if (img.alpha[i] >= 0.5) idx.push(i);
  const labels = new Int16Array(n).fill(-1);
  if (!idx.length) return { colors: [], labels, counts: [], background: -1 };
  // Median cut: split the box with the widest channel range until k boxes.
  type Box = { px: number[] };
  const range = (b: Box) => {
    const lo = [255, 255, 255], hi = [0, 0, 0];
    for (const i of b.px) for (let c = 0; c < 3; c++) { const v = rgb[i * 3 + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
    let ch = 0, best = -1;
    for (let c = 0; c < 3; c++) if (hi[c] - lo[c] > best) { best = hi[c] - lo[c]; ch = c; }
    return { ch, span: best };
  };
  let boxes: Box[] = [{ px: idx }];
  const K = Math.max(1, Math.min(16, Math.round(k)));
  while (boxes.length < K) {
    let bi = -1, bs = 1; // split the widest box; stop when nothing spans more than 1 level
    boxes.forEach((b, i) => { if (b.px.length > 1) { const r = range(b); if (r.span > bs) { bs = r.span; bi = i; } } });
    if (bi < 0) break;
    const b = boxes[bi], { ch } = range(b);
    const sorted = [...b.px].sort((p, q) => rgb[p * 3 + ch] - rgb[q * 3 + ch]);
    // Flat-colour pictures: split at the widest gap in that channel, so a dominant colour
    // is not halved; smooth pictures (no gap) split at the median.
    let cut = sorted.length >> 1, gap = 0;
    for (let i = 1; i < sorted.length; i++) {
      const d = rgb[sorted[i] * 3 + ch] - rgb[sorted[i - 1] * 3 + ch];
      if (d > gap) { gap = d; cut = i; }
    }
    if (gap < 8) cut = sorted.length >> 1;
    boxes.splice(bi, 1, { px: sorted.slice(0, cut) }, { px: sorted.slice(cut) });
  }
  // Average colour per box, then join boxes that ended up close together.
  let avg = boxes.map((b) => { const s = [0, 0, 0]; for (const i of b.px) for (let c = 0; c < 3; c++) s[c] += rgb[i * 3 + c]; return s.map((v) => v / b.px.length); });
  for (let changed = true; changed; ) {
    changed = false;
    outer: for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      if (Math.hypot(avg[a][0] - avg[b][0], avg[a][1] - avg[b][1], avg[a][2] - avg[b][2]) <= merge) {
        const na = boxes[a].px.length, nb = boxes[b].px.length;
        avg[a] = avg[a].map((v, c) => (v * na + avg[b][c] * nb) / (na + nb));
        boxes[a] = { px: boxes[a].px.concat(boxes[b].px) };
        boxes.splice(b, 1); avg.splice(b, 1);
        changed = true; break outer;
      }
    }
  }
  // Biggest first, so the order is stable for the user.
  const order = boxes.map((b, i) => i).sort((a, b) => boxes[b].px.length - boxes[a].px.length);
  boxes = order.map((i) => boxes[i]); avg = order.map((i) => avg[i]);
  boxes.forEach((b, li) => { for (const i of b.px) labels[i] = li; });
  // Background: the cluster with most border pixels (needs at least a third of the border opaque).
  const border: number[] = new Array(boxes.length).fill(0);
  let opaqueBorder = 0, total = 0;
  const tally = (i: number) => { total++; if (labels[i] >= 0) { opaqueBorder++; border[labels[i]]++; } };
  for (let x = 0; x < img.width; x++) { tally(x); tally((img.height - 1) * img.width + x); }
  for (let y = 1; y < img.height - 1; y++) { tally(y * img.width); tally(y * img.width + img.width - 1); }
  let background = -1;
  if (opaqueBorder * 3 >= total) background = border.indexOf(Math.max(...border));
  return { colors: avg.map((c) => hex(c[0], c[1], c[2])), labels, counts: boxes.map((b) => b.px.length), background };
}

/** 1 where the pixel belongs to cluster `index`, else 0 (for traceContours). */
export function labelField(labels: Int16Array, index: number): Float32Array {
  const f = new Float32Array(labels.length);
  for (let i = 0; i < labels.length; i++) if (labels[i] === index) f[i] = 1;
  return f;
}
