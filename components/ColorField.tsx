'use client';

import { useEffect, useState } from 'react';
import { colorLabel, sameColor, SWATCHES } from '@/lib/swatches';

/** Named swatches as a row of buttons; the one matching `value` is pressed. */
export function SwatchRow({ value, onPick, label }: { value?: string; onPick: (color: string) => void; label: string }) {
  return (
    <div className="swatch-row" role="group" aria-label={label}>
      {SWATCHES.map((s) => (
        <button
          key={s.color}
          type="button"
          className="swatch-btn"
          aria-label={s.name}
          aria-pressed={sameColor(value, s.color)}
          title={`${s.name} ${s.color.toUpperCase()}`}
          data-color={s.color}
          onClick={() => onPick(s.color)}
        >
          <i style={{ background: s.color }} aria-hidden="true" />
          <span>{s.name}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * A colour input with the colour's name, its code, the free picker and a
 * fold-out row of named swatches. `onPick` (a swatch) may differ from
 * `onChange` (dragging in the picker) so a swatch can be one undo step.
 */
export default function ColorField({
  id,
  label,
  value,
  onChange,
  onPick,
  help,
  open,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (color: string) => void;
  onPick?: (color: string) => void;
  help?: string;
  /** Change to a new number to fold the swatches out (a part was clicked). */
  open?: number;
}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (open) setShow(true);
  }, [open]);
  return (
    <div className="field field-color" data-color-field={id}>
      <label htmlFor={id}>{label}</label>
      <span className="color-pick">
        <span className="color-name">{colorLabel(value)}</span>
        <code>{String(value).toUpperCase()}</code>
        <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="link swatch-toggle" aria-expanded={show} aria-controls={`${id}-swatches`} onClick={() => setShow((v) => !v)}>
          色票
        </button>
      </span>
      {show && (
        <div id={`${id}-swatches`} className="swatch-fold">
          <SwatchRow value={value} label={`${label}的色票`} onPick={(c) => (onPick ?? onChange)(c)} />
        </div>
      )}
      {help && <small className="help">{help}</small>}
    </div>
  );
}
