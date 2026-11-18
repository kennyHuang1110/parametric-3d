'use client';

import type { NumberParam, ParamDef, ParamSchema, ParamValue, Values } from '@/lib/template';

interface ParamPanelProps {
  schema: ParamSchema;
  values: Values;
  onChange: (key: string, value: ParamValue) => void;
}

export default function ParamPanel({ schema, values, onChange }: ParamPanelProps) {
  // Group params, keeping the order they were declared in.
  const groups = new Map<string, [string, ParamDef][]>();
  for (const entry of Object.entries(schema)) {
    const [, def] = entry;
    if (def.visibleIf && !def.visibleIf(values)) continue;
    const g = def.group ?? '一般';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(entry);
  }

  return (
    <div className="params">
      {[...groups].map(([group, entries]) => (
        <fieldset key={group} className="param-group">
          <legend>{group}</legend>
          {entries.map(([key, def]) => (
            <Field key={key} id={key} def={def} value={values[key]} onChange={(v) => onChange(key, v)} />
          ))}
        </fieldset>
      ))}
    </div>
  );
}

function Field({
  id,
  def,
  value,
  onChange,
}: {
  id: string;
  def: ParamDef;
  value: ParamValue;
  onChange: (v: ParamValue) => void;
}) {
  const inputId = `param-${id}`;

  if (def.type === 'boolean') {
    return (
      <label className="field field-check" htmlFor={inputId}>
        <input id={inputId} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        <span>{def.label}</span>
        {def.help && <small className="help">{def.help}</small>}
      </label>
    );
  }

  if (def.type === 'select') {
    return (
      <div className="field">
        <label htmlFor={inputId}>{def.label}</label>
        <select id={inputId} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {def.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {def.help && <small className="help">{def.help}</small>}
      </div>
    );
  }

  if (def.type === 'text') {
    return (
      <div className="field">
        <label htmlFor={inputId}>{def.label}</label>
        <input
          id={inputId}
          type="text"
          className="text-input"
          value={String(value)}
          maxLength={def.maxLength}
          placeholder={def.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        {def.help && <small className="help">{def.help}</small>}
      </div>
    );
  }

  if (def.type === 'color') {
    return (
      <div className="field field-color">
        <label htmlFor={inputId}>{def.label}</label>
        <span className="color-pick">
          <code>{String(value).toUpperCase()}</code>
          <input id={inputId} type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} />
        </span>
        {def.help && <small className="help">{def.help}</small>}
      </div>
    );
  }

  return <NumberField inputId={inputId} def={def} value={Number(value)} onChange={onChange} />;
}

function NumberField({
  inputId,
  def,
  value,
  onChange,
}: {
  inputId: string;
  def: NumberParam;
  value: number;
  onChange: (v: number) => void;
}) {
  const step = def.step ?? (def.type === 'integer' ? 1 : 0.1);
  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return;
    onChange(Math.min(def.max, Math.max(def.min, def.type === 'integer' ? Math.round(n) : n)));
  };

  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={inputId}>{def.label}</label>
        <span className="num">
          <input
            type="number"
            aria-label={`${def.label}數值`}
            min={def.min}
            max={def.max}
            step={step}
            value={value}
            onChange={(e) => commit(e.target.value)}
          />
          {def.unit && <span className="unit">{def.unit}</span>}
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        min={def.min}
        max={def.max}
        step={step}
        value={value}
        onChange={(e) => commit(e.target.value)}
      />
      {def.help && <small className="help">{def.help}</small>}
    </div>
  );
}
