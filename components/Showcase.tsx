'use client';

import { createContext, useContext, useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { BACKGROUNDS, FINISHES, LIGHTS, lookOf, normalizeShowcase, pictureName, type Look, type ShowcaseSettings } from '@/lib/showcase';
import { toWorld, type Frame } from '@/lib/views';

/** Surface finish for the part materials (roughness, metalness); the colours stay the parts' own. */
export const FinishContext = createContext<{ roughness: number; metalness: number }>({ roughness: 0.55, metalness: 0.05 });
export const useFinish = () => useContext(FinishContext);

/**
 * Background and lights of a preview, for editing (no settings) or showcase.
 * Inside the Canvas. `f` says which way is up in this scene.
 */
export function SceneLook({ f, show }: { f: Frame; show?: ShowcaseSettings | null }) {
  const look: Look = lookOf(show);
  const gl = useThree((s) => s.gl);
  const tag = show ? `${show.background}|${show.light}|${show.finish}|${show.grid ? 'grid' : 'nogrid'}` : '';
  useEffect(() => {
    // For tests and debugging: which look is on.
    gl.domElement.dataset.look = tag;
  }, [gl, tag]);
  const { light } = look;
  const up = toWorld([0, 0, 1], f);
  return (
    <>
      {look.background && <color attach="background" args={[look.background]} />}
      <hemisphereLight args={[light.hemi[0], light.hemi[1], light.hemi[2]]} position={up} />
      <directionalLight position={toWorld(light.key.dir, f)} intensity={light.key.intensity} />
      <directionalLight position={toWorld(light.fill.dir, f)} intensity={light.fill.intensity} />
    </>
  );
}

/** Save what the preview canvas shows as a PNG (transparent where the background is). */
export async function downloadPicture(canvas: HTMLCanvasElement, title: string): Promise<void> {
  // Let the frame with the current look be drawn first.
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('無法產生成品圖');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = pictureName(title);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** The controls shown over the preview in showcase mode. */
export function ShowcaseBar({
  settings,
  onChange,
  onPicture,
  onExit,
}: {
  settings: ShowcaseSettings;
  onChange: (s: ShowcaseSettings) => void;
  onPicture: () => void;
  onExit: () => void;
}) {
  const s = normalizeShowcase(settings);
  const sel = (label: string, key: 'background' | 'light' | 'finish', list: { id: string; label: string }[]) => (
    <label>
      <span>{label}</span>
      <select value={s[key]} aria-label={label} data-show={key} onChange={(e) => onChange({ ...s, [key]: e.target.value })}>
        {list.map((i) => (
          <option key={i.id} value={i.id}>
            {i.label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="banner showcase-bar" role="region" aria-label="展示模式">
      <strong>展示模式</strong>
      {sel('背景', 'background', BACKGROUNDS)}
      {sel('燈光', 'light', LIGHTS)}
      {sel('材質', 'finish', FINISHES)}
      <label className="showcase-grid">
        <input type="checkbox" checked={s.grid} onChange={(e) => onChange({ ...s, grid: e.target.checked })} />
        格線
      </label>
      <span className="showcase-actions">
        <button type="button" className="secondary" onClick={onPicture} title="把現在的畫面存成 PNG">
          下載成品圖
        </button>
        <button type="button" className="showcase-exit" onClick={onExit} title="回到編輯（Esc）">
          離開展示
        </button>
      </span>
      <small className="showcase-note">只改畫面：模型、列印顏色和匯出檔都不變。</small>
    </div>
  );
}
