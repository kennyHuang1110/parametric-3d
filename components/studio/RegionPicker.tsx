'use client';

import { useEffect, useRef, useState } from 'react';
import { imageRegions } from '@/lib/geometry-client';
import {
  isColorMode,
  LAYER_ROLE_LABELS,
  regionAt,
  ROLE_LABELS,
  type ImageLayout,
  type ImageShape,
  type LayerRole,
  type LayerSetting,
  type RegionPick,
  type RegionRole,
} from '@/lib/studio/image-body';

const ROLES: RegionRole[] = ['part', 'raise', 'flat', 'engrave', 'cut'];
const LAYER_ROLES: LayerRole[] = ['part', 'raise', 'flat', 'engrave', 'cut', 'skip'];

/**
 * The traced picture: every region drawn in the colour of its job. Pick a
 * job, then click regions to give it to them. In colour mode the picture is
 * shown as its flat colours and each colour layer has a row of settings.
 */
export default function RegionPicker({
  shape,
  color,
  onChange,
  onLayers,
}: {
  shape: ImageShape;
  color: string;
  onChange: (regions: RegionPick[]) => void;
  onLayers: (layers: Record<string, LayerSetting>) => void;
}) {
  const [layout, setLayout] = useState<ImageLayout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<RegionRole>('part');
  const svg = useRef<SVGSVGElement>(null);

  // Re-trace when anything that changes the regions or their roles changes.
  const key = JSON.stringify([shape.src.length, shape.src.slice(-64), shape.threshold, shape.invert, shape.smooth, shape.width, shape.inkRole, shape.regions, shape.colors, shape.minArea, shape.layers, shape.reliefH]);
  const latest = useRef(shape);
  latest.current = shape;
  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => {
      imageRegions(latest.current)
        .then((r) => {
          if (stale) return;
          if (r.ok) {
            setLayout(r.layout);
            setError(null);
          } else setError(r.error);
        })
        .catch((e) => !stale && setError(e instanceof Error ? e.message : String(e)));
    }, 150);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [key]);

  const fill: Record<RegionRole, string> = { part: shape.reliefColor, raise: color, flat: '#4a515d', engrave: '#23262c', cut: 'transparent' };

  const pick = (e: React.MouseEvent) => {
    const el = svg.current;
    if (!layout || !el || layout.layers) return;
    const ctm = el.getScreenCTM();
    if (!ctm) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    // The drawing flips y (picture y down, model y up); viewBox is in mm.
    const at: [number, number] = [p.x / layout.w + 0.5, p.y / layout.h + 0.5];
    const i = regionAt(layout, at);
    if (i < 0) return;
    const r = layout.regions[i];
    // Earlier picks of the same region go; picking a region's default role needs no entry.
    const kept = shape.regions.filter((q) => regionAt(layout, q.at) !== i);
    const byDefault = role === (r.kind === 'ink' ? shape.inkRole : 'flat');
    onChange(byDefault ? kept : [...kept, { at: [round(at[0]), round(at[1])], role }]);
  };

  const colorMode = isColorMode(shape);
  const setLayer = (k: string, patch: Partial<LayerSetting>) => {
    const cur = layout?.layers?.find((l) => l.key === k);
    const base: LayerSetting = shape.layers[k] ?? { role: cur?.role ?? 'part', color: cur?.color ?? k, h: cur?.h ?? shape.reliefH };
    onLayers({ ...shape.layers, [k]: { ...base, ...patch } });
  };
  const path = (polys: [number, number][][]) => polys.map((p) => `M${p.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join('L')}Z`).join('');

  return (
    <div className="region-picker">
      {!colorMode && (
        <div className="field">
          <label htmlFor="region-role">點區塊設為</label>
          <select id="region-role" value={role} onChange={(e) => setRole(e.target.value as RegionRole)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
      )}
      {error ? (
        <p className="help error-text">{error}</p>
      ) : layout ? (
        <svg
          ref={svg}
          className="region-svg"
          viewBox={`${-layout.w / 2} ${-layout.h / 2} ${layout.w} ${layout.h}`}
          onClick={pick}
          role="img"
          aria-label={colorMode ? '分色後的圖片（每個顏色一層）' : '圖片區塊（點一下套用上面選的做法）'}
        >
          <g transform="scale(1,-1)">
            {layout.layers
              ? layout.layers.map((l) => (
                  <path
                    key={l.key}
                    data-layer={l.key}
                    data-role={l.role}
                    d={path(l.polys)}
                    fillRule="evenodd"
                    fill={l.role === 'skip' ? 'transparent' : l.role === 'cut' ? '#ff6b6b33' : l.role === 'engrave' ? '#23262c' : l.role === 'flat' ? '#4a515d' : l.color}
                    stroke={l.role === 'skip' ? '#8a93a3' : l.role === 'cut' ? '#ff6b6b' : '#0008'}
                    strokeDasharray={l.role === 'skip' || l.role === 'cut' ? '0.8 0.6' : undefined}
                    strokeWidth={layout.w / 300}
                  >
                    <title>{`${l.key}：${LAYER_ROLE_LABELS[l.role]}`}</title>
                  </path>
                ))
              : layout.regions.map((r, i) => (
                  <path
                    key={i}
                    data-region={i}
                    data-kind={r.kind}
                    data-role={r.role}
                    d={path(r.polys)}
                    fillRule="evenodd"
                    fill={fill[r.role]}
                    stroke={r.role === 'cut' ? '#ff6b6b' : r.role === 'engrave' ? '#8a93a3' : '#0008'}
                    strokeDasharray={r.role === 'cut' || r.role === 'engrave' ? '0.8 0.6' : undefined}
                    strokeWidth={layout.w / 300}
                  >
                    <title>{`${r.kind === 'ink' ? '深色區塊' : '圍起來的淺色區塊'}：${ROLE_LABELS[r.role]}`}</title>
                  </path>
                ))}
          </g>
        </svg>
      ) : (
        <p className="muted">描輪廓中…</p>
      )}
      {colorMode && layout?.layers && (
        <table className="layer-table color-layers" aria-label="顏色層">
          <thead>
            <tr>
              <th>顏色</th>
              <th>佔比</th>
              <th>做法</th>
              <th>線材色</th>
              <th>高度</th>
            </tr>
          </thead>
          <tbody>
            {layout.layers.map((l) => (
              <tr key={l.key} data-layer={l.key}>
                <td>
                  <i className="swatch" style={{ background: l.key }} /> {l.key}
                  {l.background && <span className="muted">（背景）</span>}
                </td>
                <td>
                  {(l.share * 100).toFixed(0)}%
                  {l.dropped > 0 && <span className="muted" title="小於「忽略小於」的碎塊">（略 {l.dropped}）</span>}
                </td>
                <td>
                  <select aria-label={`${l.key} 做法`} value={l.role} onChange={(e) => setLayer(l.key, { role: e.target.value as LayerRole })}>
                    {LAYER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {LAYER_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input type="color" aria-label={`${l.key} 線材色`} value={l.color} disabled={l.role !== 'part'} onChange={(e) => setLayer(l.key, { color: e.target.value })} />
                </td>
                <td>
                  <input type="number" aria-label={`${l.key} 高度`} value={l.h} min={0.2} max={50} step={0.2} disabled={l.role !== 'part' && l.role !== 'raise'} onChange={(e) => setLayer(l.key, { h: Number(e.target.value) || l.h })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!colorMode && (
        <div className="region-legend">
          {ROLES.map((r) => (
            <span key={r}>
              <i style={{ background: fill[r], outline: r === 'cut' ? '1px dashed #ff6b6b' : undefined }} />
              {ROLE_LABELS[r]}
            </span>
          ))}
        </div>
      )}
      {colorMode && Object.keys(shape.layers).length > 0 && (
        <button type="button" className="link" onClick={() => onLayers({})}>
          顏色層設定回到預設（{Object.keys(shape.layers).length} 個）
        </button>
      )}
      {!colorMode && shape.regions.length > 0 && (
        <button type="button" className="link" onClick={() => onChange([])}>
          清除點選（{shape.regions.length} 個）
        </button>
      )}
    </div>
  );
}

const round = (x: number) => Math.round(x * 1e4) / 1e4;
