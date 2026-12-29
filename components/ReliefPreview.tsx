'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { GrayImage } from '@/lib/image';
import { levelsOf, reliefField, sampleRelief } from '@/lib/relief/field';
import { reliefSetup, type ReliefValues } from '@/templates/art-relief';
import type { Values } from '@/lib/template';

type View = 'source' | 'grey' | 'levels';
const VIEWS: { id: View; label: string }[] = [
  { id: 'source', label: '原圖' },
  { id: 'grey', label: '灰階' },
  { id: 'levels', label: '高度圖' },
];
/** Cells the preview works on: enough to judge the picture, quick enough to follow a slider. */
const PREVIEW_CELLS = 40_000;

async function decode(src: string): Promise<GrayImage> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h), alpha = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    gray[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
    alpha[i] = d[i * 4 + 3] / 255;
  }
  return { width: w, height: h, gray, alpha };
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/**
 * The picture as the build sees it: the original, the grey picture after the
 * adjustments, the levels coloured by the filament they print in, and a
 * section across the middle. Runs the same functions as the build on a small
 * grid; the uploaded picture itself is never changed.
 */
export default function ReliefPreview({ values }: { values: Values }) {
  const [view, setView] = useState<View>('levels');
  const [img, setImg] = useState<GrayImage | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const profileRef = useRef<HTMLCanvasElement>(null);
  const src = typeof values.image === 'string' ? values.image : '';

  useEffect(() => {
    let live = true;
    if (!src) setImg(sampleRelief());
    else decode(src).then((g) => live && setImg(g), () => live && setImg(null));
    return () => {
      live = false;
    };
  }, [src]);

  const v = values as unknown as ReliefValues;
  const setup = useMemo(() => {
    if (!img) return null;
    const s = reliefSetup(v, img, PREVIEW_CELLS);
    const field = reliefField(img, s.options);
    return { ...s, field, levels: levelsOf(field, s.plan.levels) };
    // The preview follows every value the layout reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, JSON.stringify({ ...values, image: '' })]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !img || !setup) return;
    const { field, plan, levels } = setup;
    const { nx, ny } = field;
    c.width = nx;
    c.height = ny;
    const g = c.getContext('2d')!;
    const out = g.createImageData(nx, ny);
    // The filament each level's top is printed in.
    const levelColor = plan.levelZ.map((z) => rgbOf((plan.bands.find((b) => z <= b.z1 + 1e-6) ?? plan.bands[plan.bands.length - 1]).color));
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        let r = 0, gg = 0, b = 0, a = 255;
        if (view === 'source') {
          const sx = Math.min(img.width - 1, Math.floor(field.crop.x + ((i + 0.5) / nx) * field.crop.w));
          const sy = Math.min(img.height - 1, Math.floor(field.crop.y + ((j + 0.5) / ny) * field.crop.h));
          const p = sy * img.width + sx;
          r = gg = b = Math.round(img.gray[p] * 255);
          a = Math.round(img.alpha[p] * 255);
        } else if (field.solid[k] < 0.5) {
          a = 0;
        } else if (view === 'grey') {
          r = gg = b = Math.round(field.height[k] * 255);
        } else {
          const l = levels[k];
          // Lighter toward the top of each band, so the steps inside one colour still read.
          const shade = 0.72 + 0.28 * (plan.levels > 1 ? l / (plan.levels - 1) : 1);
          [r, gg, b] = levelColor[l].map((ch) => Math.round(ch * shade));
        }
        out.data.set([r, gg, b, a], k * 4);
      }
    }
    g.putImageData(out, 0, 0);

    // Section across the middle row: the steps, to scale in height against the plate.
    const pc = profileRef.current;
    if (!pc) return;
    const Wp = (pc.width = 300), Hp = (pc.height = 54);
    const pg = pc.getContext('2d')!;
    pg.clearRect(0, 0, Wp, Hp);
    const row = Math.floor(ny / 2);
    const scale = (Hp - 6) / plan.total;
    for (let x = 0; x < Wp; x++) {
      const i = Math.min(nx - 1, Math.floor((x / Wp) * nx));
      const l = levels[row * nx + i];
      if (l < 0) continue;
      const top = plan.levelZ[l];
      for (const band of plan.bands) {
        const z0 = band.z0, z1 = Math.min(band.z1, top);
        if (z1 <= z0) continue;
        pg.fillStyle = band.color;
        pg.fillRect(x, Hp - 3 - z1 * scale, 1, (z1 - z0) * scale);
      }
    }
  }, [img, setup, view]);

  if (!setup) return null;
  const { plan, W, H } = setup;
  return (
    <section className="relief-preview" aria-label="圖片預覽" data-levels={plan.levels} data-layers={plan.layers} data-total={plan.total.toFixed(2)}>
      <div className="relief-tabs" role="tablist" aria-label="預覽內容">
        {VIEWS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={view === t.id} className={view === t.id ? 'on' : ''} onClick={() => setView(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <canvas ref={canvasRef} className="relief-canvas" data-view={view} style={{ aspectRatio: `${W} / ${H}` }} aria-label={`${VIEWS.find((t) => t.id === view)!.label}預覽`} />
      <canvas ref={profileRef} className="relief-profile" aria-label="中間橫切的剖面" />
      <small className="help">
        {W} × {H} mm，總厚 {plan.total.toFixed(2)} mm：底板 {plan.baseLayers} 層、浮雕 {plan.reliefLayers} 層、{plan.levels} 級高度。下方是中間橫切的剖面（高度放大顯示）。
      </small>
    </section>
  );
}
