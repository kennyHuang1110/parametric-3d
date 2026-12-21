'use client';

import { useEffect, useState } from 'react';
import { canvasThumb } from '@/lib/presets-client';
import { colorLabel, isHex, sameScheme, schemeOf } from '@/lib/swatches';
import type { ParamSchema, Values } from '@/lib/template';

interface Candidate {
  values: Values;
  /** Small JPEG of the preview when it was added. */
  thumb?: string;
}

const MAX = 4;
const keyOf = (templateId: string) => `p3d:compare:${templateId}`;

function load(templateId: string): Candidate[] {
  try {
    const arr = JSON.parse(localStorage.getItem(keyOf(templateId)) ?? '[]') as unknown;
    return Array.isArray(arr) ? arr.filter((c): c is Candidate => !!c && typeof c === 'object' && !!c.values && typeof c.values === 'object').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/**
 * Colour schemes side by side: keep up to four (with a picture of the preview
 * as it looked), click one to put it back on the model. Only the colour
 * params change; sizes and text stay.
 */
export default function ColorCompare({
  templateId,
  schema,
  values,
  onApply,
  getCanvas,
  onUndo,
}: {
  templateId: string;
  schema: ParamSchema;
  values: Values;
  onApply: (patch: Values) => void;
  getCanvas: () => HTMLCanvasElement | null | undefined;
  /** Shown as 復原配色 when given. */
  onUndo?: () => void;
}) {
  const [list, setList] = useState<Candidate[]>([]);
  useEffect(() => setList(load(templateId)), [templateId]);
  const current = schemeOf(schema, values);
  if (!Object.keys(current).length) return null;
  const save = (next: Candidate[]) => {
    setList(next);
    try {
      localStorage.setItem(keyOf(templateId), JSON.stringify(next));
    } catch {
      // No room: the comparison still works until the page is closed.
    }
  };
  const has = list.some((c) => sameScheme(c.values, current));
  const chips = (v: Values) => Object.values(v).filter(isHex);
  return (
    <section className="color-compare" aria-label="配色比較">
      <div className="compare-head">
        <h3>配色比較</h3>
        {onUndo && (
          <button type="button" className="link compare-undo" onClick={onUndo}>
            ↶ 復原配色
          </button>
        )}
        <button
          type="button"
          className="secondary"
          disabled={has || list.length >= MAX}
          title={has ? '這組配色已經在比較裡' : list.length >= MAX ? `最多 ${MAX} 組，先移除一組` : '記下現在的配色和預覽'}
          onClick={() => {
            const canvas = getCanvas();
            save([...list, { values: current, thumb: canvas ? canvasThumb(canvas, 160) : undefined }]);
          }}
        >
          ＋ 加入目前配色
        </button>
      </div>
      {list.length > 0 ? (
        <ul className="compare-list">
          {list.map((c, i) => {
            const on = sameScheme(c.values, current);
            const names = chips(c.values).map(colorLabel).join('＋');
            return (
              <li key={i} className={on ? 'on' : ''}>
                <button type="button" className="compare-item" aria-pressed={on} aria-label={`套用配色 ${i + 1}：${names}`} title={names} onClick={() => onApply(c.values)}>
                  {c.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.thumb} alt="" width={160} height={160} />
                  ) : (
                    <span className="compare-blank" />
                  )}
                  <span className="compare-chips">
                    {chips(c.values).slice(0, 5).map((col, k) => (
                      <i key={k} style={{ background: col }} />
                    ))}
                  </span>
                </button>
                <button type="button" className="link compare-x" aria-label={`移除配色 ${i + 1}`} onClick={() => save(list.filter((_, k) => k !== i))}>
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <small className="help">把喜歡的配色加進來，換別組再加，就能並排比較，點一下套回模型。</small>
      )}
    </section>
  );
}
