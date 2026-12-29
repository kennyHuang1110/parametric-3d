/**
 * Picture → height field for the art relief (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-02).
 *
 * Pure and deterministic: the uploaded picture is never changed, every
 * adjustment is a parameter, and the same picture with the same parameters
 * gives the same field (and so the same geometry). Used by the worker (the
 * template's build) and by the editor's small preview.
 */
import type { GrayImage } from '../image';

export interface ToneOptions {
  /** −100 … 100, added after contrast (100 = fully white). */
  brightness: number;
  /** −100 … 100: 0 leaves the picture alone, 100 triples the slope around mid grey, −100 flattens it. */
  contrast: number;
  /** 0.3 … 3: above 1 lifts the mid tones, below 1 darkens them. */
  gamma: number;
  invert: boolean;
}

export const NEUTRAL_TONE: ToneOptions = { brightness: 0, contrast: 0, gamma: 1, invert: false };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** One grey value (0 black … 1 white) through gamma, contrast, brightness and invert, in that order. */
export function tone(g: number, o: ToneOptions): number {
  let v = clamp01(g);
  if (o.gamma !== 1) v = Math.pow(v, 1 / Math.max(0.05, o.gamma));
  const k = o.contrast >= 0 ? 1 + o.contrast / 50 : 1 + o.contrast / 100;
  v = clamp01((v - 0.5) * k + 0.5 + o.brightness / 100);
  return o.invert ? 1 - v : v;
}

export interface FieldOptions extends ToneOptions {
  /** Grid size (cells). */
  nx: number;
  ny: number;
  /** Gaussian blur, sigma in cells (0 = off). */
  smooth: number;
  /** Unsharp mask amount (0 = off, 1 = strong). */
  sharpen: number;
  /** Transparent pixels: 'low' = lowest level (the plate stays whole), 'cut' = no plate there. */
  transparent: 'low' | 'cut';
}

export interface ReliefField {
  nx: number;
  ny: number;
  /** Row-major, row 0 at the top: 0 = lowest, 1 = highest. */
  height: Float32Array;
  /** 1 where the plate exists, 0 where it is cut away (only with transparent: 'cut'). */
  solid: Float32Array;
  /** The part of the picture used, in source pixels (centre crop to the grid's proportions). */
  crop: { x: number; y: number; w: number; h: number };
}

/** The largest centred part of a w × h picture with the proportions of the target. */
export function coverCrop(w: number, h: number, targetW: number, targetH: number): { x: number; y: number; w: number; h: number } {
  const want = targetW / targetH;
  if (w / h > want) {
    const cw = h * want;
    return { x: (w - cw) / 2, y: 0, w: cw, h };
  }
  const ch = w / want;
  return { x: 0, y: (h - ch) / 2, w, h: ch };
}

/** Area-average (when shrinking) or bilinear (when enlarging) resample of part of a field. */
function resample(src: Float32Array, w: number, h: number, crop: ReliefField['crop'], nx: number, ny: number): Float32Array {
  const out = new Float32Array(nx * ny);
  const sx = crop.w / nx, sy = crop.h / ny;
  // Sub-samples per cell: one per source pixel covered (at most 6 each way), so thin lines are not skipped.
  const kx = Math.max(1, Math.min(6, Math.ceil(sx))), ky = Math.max(1, Math.min(6, Math.ceil(sy)));
  const at = (x: number, y: number) => {
    x = Math.min(w - 1, Math.max(0, x));
    y = Math.min(h - 1, Math.max(0, y));
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const fx = x - x0, fy = y - y0;
    return (src[y0 * w + x0] * (1 - fx) + src[y0 * w + x1] * fx) * (1 - fy) + (src[y1 * w + x0] * (1 - fx) + src[y1 * w + x1] * fx) * fy;
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      let s = 0;
      for (let b = 0; b < ky; b++) {
        for (let a = 0; a < kx; a++) {
          // Pixel centres sit at integers, so a source position p (in pixels from the left edge) is sample p − 0.5.
          s += at(crop.x + (i + (a + 0.5) / kx) * sx - 0.5, crop.y + (j + (b + 0.5) / ky) * sy - 0.5);
        }
      }
      out[j * nx + i] = s / (kx * ky);
    }
  }
  return out;
}

/** Separable Gaussian blur (edges clamped). */
export function blur(f: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (!(sigma > 0.05)) return f.slice();
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += f[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r];
      tmp[y * w + x] = s;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r];
      out[y * w + x] = s;
    }
  return out;
}

/** The picture as a height field on an nx × ny grid: crop, resample, tone, smooth, sharpen. */
export function reliefField(img: GrayImage, o: FieldOptions): ReliefField {
  const nx = Math.max(2, Math.round(o.nx)), ny = Math.max(2, Math.round(o.ny));
  const crop = coverCrop(img.width, img.height, nx, ny);
  const alpha = resample(img.alpha, img.width, img.height, crop, nx, ny);
  // Grey is averaged weighted by alpha, so the colour hidden under transparent pixels does not bleed in.
  const pre = new Float32Array(img.gray.length);
  for (let i = 0; i < pre.length; i++) pre[i] = img.gray[i] * img.alpha[i];
  const grey = resample(pre, img.width, img.height, crop, nx, ny);
  let height: Float32Array = new Float32Array(nx * ny);
  const solid = new Float32Array(nx * ny);
  for (let i = 0; i < height.length; i++) {
    const a = alpha[i];
    const opaque = a >= 0.5;
    height[i] = opaque ? tone(grey[i] / a, o) : 0;
    solid[i] = opaque || o.transparent === 'low' ? 1 : 0;
  }
  if (o.smooth > 0.05) height = blur(height, nx, ny, o.smooth);
  if (o.sharpen > 0.01) {
    const soft = blur(height, nx, ny, 1.2);
    for (let i = 0; i < height.length; i++) height[i] = clamp01(height[i] + o.sharpen * 1.5 * (height[i] - soft[i]));
  }
  // What is cut away or transparent stays at the lowest level after filtering too.
  for (let i = 0; i < height.length; i++) if (alpha[i] < 0.5) height[i] = 0;
  return { nx, ny, height, solid, crop };
}

/** The level (0 … levels − 1) each cell falls in; cells cut away are −1. */
export function levelsOf(f: ReliefField, levels: number): Int16Array {
  const L = Math.max(2, Math.round(levels));
  const out = new Int16Array(f.height.length);
  for (let i = 0; i < out.length; i++) out[i] = f.solid[i] < 0.5 ? -1 : Math.min(L - 1, Math.floor(f.height[i] * L));
  return out;
}

/** Built-in sample (until a picture is uploaded): a sun over layered ridges and waves, white = high. */
export function sampleRelief(): GrayImage {
  const width = 360, height = 180;
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1), v = y / (height - 1);
      let g = 0.08 + 0.1 * (1 - v); // sky, a little higher toward the top
      const sun = Math.hypot((u - 0.72) * 2, v - 0.3);
      if (sun < 0.17) g = 0.55;
      else if (sun < 0.2) g = 0.3;
      // Three ridges, nearer ones higher.
      const ridge = (base: number, amp: number, f: number, ph: number) => base - amp * (0.6 * Math.sin(u * f + ph) + 0.4 * Math.sin(u * f * 2.3 + ph * 1.7));
      if (v > ridge(0.5, 0.1, 7, 0.4)) g = 0.4;
      if (v > ridge(0.62, 0.08, 9, 2.1)) g = 0.62;
      // Waves in front: crests brighter than troughs.
      const wave = ridge(0.78, 0.045, 16, 1.2);
      if (v > wave) g = 0.78 + 0.2 * Math.max(0, 1 - (v - wave) / 0.07);
      if (v > wave + 0.09) g = 0.84 + 0.16 * (0.5 + 0.5 * Math.sin(u * 40 + v * 30));
      gray[y * width + x] = clamp01(g);
    }
  }
  return { width, height, gray, alpha: new Float32Array(width * height).fill(1) };
}
