'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { GrayImage } from '@/lib/image';
import { checkImageFile, HEAD_BYTES } from '@/lib/image-guard';
import { fitBin, findSheet, PAPERS, quarterTurn, rectify, traceTool, type Pt, type Quad } from '@/lib/photo-trace';
import { makeBody, SWEEP_DEFAULTS, type Body } from '@/lib/studio/types';

/** Longest side the photo is worked on at, px: enough for a fraction of a mm on A4. */
const MAX_SIDE = 1400;
const CORNER_NAMES = ['左上', '右上', '右下', '左下'];

async function decode(file: File): Promise<{ img: GrayImage; url: string }> {
  const verdict = checkImageFile(file, new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
  if (!verdict.ok) throw new Error(verdict.error);
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('無法讀取圖片');
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const d = g.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h), alpha = new Float32Array(w * h).fill(1);
  for (let i = 0; i < w * h; i++) gray[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
  return { img: { width: w, height: h, gray, alpha }, url: c.toDataURL('image/jpeg', 0.85) };
}

function grayUrl(img: GrayImage): string {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d')!;
  const id = g.createImageData(img.width, img.height);
  for (let i = 0; i < img.gray.length; i++) {
    const v = Math.round(img.gray[i] * 255);
    id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v;
    id.data[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return c.toDataURL('image/jpeg', 0.8);
}

/**
 * Tool photo → Gridfinity pocket. Photograph the tool on a sheet of known
 * size, mark the sheet's corners, check the traced outline, and three
 * editable bodies are added: a solid bin, the pocket (a sketch that cuts) and
 * a finger notch.
 */
export default function PhotoPocketDialog({ existing, onAdd, onClose }: { existing: Body[]; onAdd: (bodies: Body[], note: string) => void; onClose: () => void }) {
  const [photo, setPhoto] = useState<{ img: GrayImage; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [corners, setCorners] = useState<Quad | null>(null);
  const [auto, setAuto] = useState(false);
  const [paper, setPaper] = useState('a4');
  const [custom, setCustom] = useState<[number, number]>([200, 200]);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [clearance, setClearance] = useState(0.5);
  const [depth, setDepth] = useState(10);
  const [finger, setFinger] = useState(true);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  // While a corner is dragged the heavy work waits: `live` follows the pointer, `corners` is set on release.
  const [live, setLive] = useState<Quad | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const load = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const p = await decode(file);
      const found = findSheet(p.img);
      const { width: w, height: h } = p.img;
      setPhoto(p);
      setAuto(!!found);
      setCorners(found ?? [[w * 0.1, h * 0.1], [w * 0.9, h * 0.1], [w * 0.9, h * 0.9], [w * 0.1, h * 0.9]]);
      setLive(null);
      setThreshold(null);
    } catch {
      setError('這個檔案讀不出來，請用 JPG 或 PNG 照片');
    }
  };

  const sheet = PAPERS.find((p) => p.id === paper) ?? PAPERS[0];
  const [pw, ph] = paper === 'custom' ? custom : [sheet.w, sheet.h];
  const flat = useMemo(() => (photo && corners && pw > 0 && ph > 0 ? rectify(photo.img, corners, pw, ph, 4) : null), [photo, corners, pw, ph]);
  const flatUrl = useMemo(() => (flat ? grayUrl(flat.img) : null), [flat]);
  const tool = useMemo(() => (flat ? traceTool(flat, threshold === null ? {} : { threshold }) : null), [flat, threshold]);
  const fit = tool ? fitBin(tool.w, tool.h, depth, clearance) : null;

  const shown = live ?? corners;
  const toPhoto = (e: React.PointerEvent): Pt | null => {
    const el = svg.current;
    if (!el || !photo) return null;
    const r = el.getBoundingClientRect();
    return [
      Math.min(photo.img.width, Math.max(0, ((e.clientX - r.left) / r.width) * photo.img.width)),
      Math.min(photo.img.height, Math.max(0, ((e.clientY - r.top) / r.height) * photo.img.height)),
    ];
  };
  const moveCorner = (i: number, p: Pt, commit: boolean) => {
    const base = live ?? corners;
    if (!base) return;
    const next = base.map((c, k) => (k === i ? p : c)) as Quad;
    if (commit) {
      setCorners(next);
      setLive(null);
      setAuto(false);
    } else setLive(next);
  };

  const add = () => {
    if (!tool || !fit) return;
    const H = 7 * fit.units;
    const loop = fit.turn ? quarterTurn(tool.loop) : tool.loop;
    const [w, h] = fit.turn ? [tool.h, tool.w] : [tool.w, tool.h];
    const bodies: Body[] = [];
    const push = (kind: Parameters<typeof makeBody>[0], patch: Partial<Body>) => bodies.push(makeBody(kind, [...existing, ...bodies], patch));
    push('template', {
      name: '收納盒（實心）',
      shape: { kind: 'template', templateId: 'gridfinity-bin', values: { gridX: fit.gridX, gridY: fit.gridY, units: fit.units, solid: true } },
    });
    push('sketch', {
      name: '工具槽',
      op: 'cut',
      pos: [0, 0, H],
      shape: { kind: 'sketch', loops: [loop.map(([x, y]) => [x, y, 0])], dims: [], mode: 'extrude', h: depth, dir: 'down', taper: 100, twist: 0, angle: 360, grow: clearance, ...SWEEP_DEFAULTS },
    });
    if (finger) {
      // A round notch across the narrow side, so a finger gets under the tool from either side.
      // Wider than the tool, but leaving at least 4 mm of bin on each side.
      const room = 42 * Math.min(fit.gridX, fit.gridY) - 0.5 - 8;
      const d = Math.max(12, Math.min(40, room, Math.round(Math.min(w, h) + 12)));
      push('cylinder', { name: '手指槽', op: 'cut', pos: [0, 0, H - depth], shape: { kind: 'cylinder', d, h: depth + 1, sides: 64 } });
    }
    onAdd(bodies, `已加入 ${fit.gridX} × ${fit.gridY} 格、高 ${fit.units} 單位的收納盒和「工具槽」（${w.toFixed(1)} × ${h.toFixed(1)} mm，間隙 ${clearance} mm，深 ${depth} mm）。外形可以在「工具槽」的草圖裡修點`);
  };

  const num = (label: string, value: number, set: (v: number) => void, step: number, min: number, max: number, unit = 'mm') => (
    <label className="photo-num">
      <span>{label}</span>
      <input type="number" aria-label={label} value={value} step={step} min={min} max={max} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && set(Math.min(max, Math.max(min, e.target.valueAsNumber)))} />
      <span className="unit">{unit}</span>
    </label>
  );

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal photo-pocket" role="dialog" aria-modal="true" aria-labelledby="photo-title">
        <header className="modal-head">
          <h2 id="photo-title">照片收納槽</h2>
          <button type="button" className="link" onClick={onClose} aria-label="關閉">
            ✕
          </button>
        </header>
        <p className="help">
          把工具平放在一張已知尺寸的紙（A4）或方格墊上，從正上方附近拍一張：紙的四個角都要拍到，工具要比紙深色、整個在紙裡面。照片只給得出平面外形，深度請用尺量了填。
        </p>

        <div className="modal-row">
          <label className="secondary file-button">
            選照片…
            <input type="file" accept="image/*" aria-label="工具照片" hidden onChange={(e) => void load(e.target.files?.[0])} />
          </label>
          <label className="photo-num">
            <span>紙張</span>
            <select aria-label="紙張尺寸" value={paper} onChange={(e) => setPaper(e.target.value)}>
              {PAPERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {paper === 'custom' && (
            <>
              {num('寬', custom[0], (v) => setCustom([v, custom[1]]), 1, 20, 1000)}
              {num('長', custom[1], (v) => setCustom([custom[0], v]), 1, 20, 1000)}
            </>
          )}
        </div>
        {error && (
          <p className="banner banner-error photo-error" role="alert">
            {error}
          </p>
        )}

        {photo && shown && (
          <section className="photo-step">
            <h3>1. 對準紙的四個角</h3>
            <p className="help">
              {auto ? '已自動找到紙張，角沒對準的話拖曳圓點修正。' : '拖曳四個圓點到紙的四個角（順序：左上、右上、右下、左下）。'}
              <button type="button" className="link" onClick={() => { const f = findSheet(photo.img); if (f) { setCorners(f); setLive(null); setAuto(true); } else setError('找不到比桌面亮的紙張，請手動拖曳四個角'); }}>
                自動找紙張
              </button>
            </p>
            <div className="photo-mark" style={{ aspectRatio: `${photo.img.width} / ${photo.img.height}`, maxWidth: `calc(46vh * ${photo.img.width / photo.img.height})` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt="工具照片" draggable={false} />
              <svg
                ref={svg}
                viewBox={`0 0 ${photo.img.width} ${photo.img.height}`}
                preserveAspectRatio="none"
                onPointerMove={(e) => {
                  const p = drag.current !== null ? toPhoto(e) : null;
                  if (p) moveCorner(drag.current!, p, false);
                }}
                onPointerUp={(e) => {
                  const p = drag.current !== null ? toPhoto(e) : null;
                  if (p) moveCorner(drag.current!, p, true);
                  drag.current = null;
                }}
              >
                <polygon points={shown.map((p) => p.join(',')).join(' ')} />
                {shown.map((p, i) => (
                  <circle
                    key={i}
                    cx={p[0]}
                    cy={p[1]}
                    r={Math.max(photo.img.width, photo.img.height) / 60}
                    role="slider"
                    tabIndex={0}
                    aria-label={`紙張${CORNER_NAMES[i]}角`}
                    aria-valuetext={`${Math.round(p[0])}, ${Math.round(p[1])}`}
                    data-corner={i}
                    onPointerDown={(e) => {
                      drag.current = i;
                      (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                    }}
                    onKeyDown={(e) => {
                      const step = e.shiftKey ? 10 : 2;
                      const d: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
                      const v = d[e.key];
                      if (!v) return;
                      e.preventDefault();
                      moveCorner(i, [p[0] + v[0], p[1] + v[1]], true);
                    }}
                  />
                ))}
              </svg>
            </div>
          </section>
        )}

        {flat && flatUrl && (
          <section className="photo-step">
            <h3>2. 確認工具外形</h3>
            <div className="photo-flat" style={{ aspectRatio: `${flat.img.width} / ${flat.img.height}`, maxWidth: `calc(320px * ${flat.img.width / flat.img.height})` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={flatUrl} alt="拉正後的紙面" draggable={false} />
              {tool && (
                <svg viewBox={`0 0 ${flat.img.width} ${flat.img.height}`} preserveAspectRatio="none">
                  <polygon points={tool.px.map((p) => p.join(',')).join(' ')} />
                </svg>
              )}
            </div>
            <div className="modal-row">
              <label className="photo-num photo-threshold">
                <span>深淺門檻</span>
                <input type="range" aria-label="深淺門檻" min={5} max={95} value={Math.round((threshold ?? 0.5) * 100)} onChange={(e) => setThreshold(Number(e.target.value) / 100)} />
              </label>
              <button type="button" className="link" onClick={() => setThreshold(null)} disabled={threshold === null}>
                自動
              </button>
            </div>
            {tool ? (
              <p className="photo-size" role="status">
                工具外形 <strong data-tool-w={tool.w.toFixed(2)} data-tool-h={tool.h.toFixed(2)}>{tool.w.toFixed(1)} × {tool.h.toFixed(1)} mm</strong>（{tool.loop.length} 個點）
                {tool.clipped && <span className="photo-warn">　外形碰到紙的邊緣：工具可能有一部分在紙外面，或門檻太高把陰影算進去了</span>}
              </p>
            ) : (
              <p className="photo-size photo-warn" role="status">
                紙上找不到比紙深色的工具。調整深淺門檻，或確認四個角有對到紙。
              </p>
            )}
            <p className="help">先拿尺量一下工具最長的地方，和上面的數字比對；差很多的話回頭對準四個角。</p>
          </section>
        )}

        {tool && fit && (
          <section className="photo-step">
            <h3>3. 收納槽</h3>
            <div className="modal-row">
              {num('間隙', clearance, setClearance, 0.1, 0, 3)}
              {num('深度', depth, setDepth, 0.5, 1, 90)}
              <label className="field-check">
                <input type="checkbox" checked={finger} onChange={(e) => setFinger(e.target.checked)} />
                手指槽
              </label>
            </div>
            <p className="photo-fit" role="status" data-grid={`${fit.gridX}x${fit.gridY}x${fit.units}`}>
              建議 <strong>{fit.gridX} × {fit.gridY} 格、高 {fit.units} 單位</strong>（{(42 * fit.gridX - 0.5).toFixed(1)} × {(42 * fit.gridY - 0.5).toFixed(1)} × {7 * fit.units} mm）
              {fit.turn && '，工具轉 90° 橫放'}
              {!fit.fits && <span className="photo-warn">　工具比最大的 6 × 6 格還大，放不進去</span>}
            </p>
            <p className="help">間隙是工具四周多留的空隙（0.3–0.8 mm 常用）；深度填工具厚度，想露出一半好拿就填一半。可以先印 2 mm 深的薄框試外形，再印整盒。</p>
          </section>
        )}

        <div className="modal-row">
          <span className="spacer" />
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="button" onClick={add} disabled={!tool || !fit || !fit.fits}>
            加入收納槽
          </button>
        </div>
      </div>
    </div>
  );
}
