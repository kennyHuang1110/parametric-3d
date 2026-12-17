'use client';

import { useEffect, useRef, useState } from 'react';
import { evaluate, isPlainNumber, type Vars } from '@/lib/expr';
import { MAX_MESH_BYTES, putMesh } from '@/lib/mesh-store';
import { MESH_EXTENSIONS } from '@/lib/mesh-import';
import { isImageValue, parseMeshValue, type ImageParam, type MeshParam, type NumberParam, type ParamDef, type ParamSchema, type ParamValue, type Values } from '@/lib/template';

interface ParamPanelProps {
  schema: ParamSchema;
  values: Values;
  onChange: (key: string, value: ParamValue) => void;
  /** Prefix for input ids, when more than one panel is on the page. */
  idPrefix?: string;
  /** Number fields also take formulas of these variables. */
  formulas?: Formulas;
}

export interface Formulas {
  vars: Vars;
  get: (key: string) => string | undefined;
  /** Bind (or with null unbind) a field to a formula. */
  set: (key: string, expr: string | null) => void;
  /** Error of a bound field's formula, if any. */
  error?: (key: string) => string | undefined;
}

export default function ParamPanel({ schema, values, onChange, idPrefix = '', formulas }: ParamPanelProps) {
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
            <Field key={key} id={idPrefix + key} def={def} value={values[key]} onChange={(v) => onChange(key, v)} formula={formulas && { ...formulas, key }} />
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
  formula,
}: {
  id: string;
  def: ParamDef;
  value: ParamValue;
  onChange: (v: ParamValue) => void;
  formula?: Formulas & { key: string };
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

  if (def.type === 'image') {
    return <ImageField inputId={inputId} def={def} value={String(value)} onChange={onChange} />;
  }

  if (def.type === 'mesh') {
    return <MeshField inputId={inputId} def={def} value={String(value)} onChange={onChange} />;
  }

  return <NumberField inputId={inputId} def={def} value={Number(value)} onChange={onChange} formula={formula} />;
}

function MeshField({
  inputId,
  def,
  value,
  onChange,
}: {
  inputId: string;
  def: MeshParam;
  value: string;
  onChange: (v: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const ref = parseMeshValue(value);

  const load = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));
    if (!MESH_EXTENSIONS.includes(ext)) return setError(`請選擇 ${MESH_EXTENSIONS.map((e) => e.slice(1).toUpperCase()).join('、')} 檔`);
    if (file.size > MAX_MESH_BYTES) return setError(`檔案太大（上限 ${MAX_MESH_BYTES / 1024 / 1024} MB）`);
    setBusy(true);
    try {
      onChange(await putMesh(file.name, await file.arrayBuffer()));
    } catch (e) {
      setError(e instanceof Error && e.message ? `無法儲存模型：${e.message}` : '無法儲存模型');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="field">
      <label htmlFor={inputId}>{def.label}</label>
      <div
        className={`image-drop${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void load(e.dataTransfer.files[0]);
        }}
      >
        <span>{busy ? '讀取中…' : ref ? ref.name : '把 STL／OBJ／GLB 拖到這裡；尚未匯入時顯示範例'}</span>
      </div>
      <div className="image-actions">
        <button type="button" className="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
          {ref ? '換一個…' : '選擇模型…'}
        </button>
        {ref && (
          <button type="button" className="link danger" onClick={() => onChange('')}>
            移除
          </button>
        )}
        <input
          ref={fileRef}
          id={inputId}
          type="file"
          accept={MESH_EXTENSIONS.join(',')}
          hidden
          onChange={(e) => {
            void load(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {error && <small className="help error-text">{error}</small>}
      {def.help && <small className="help">{def.help}</small>}
    </div>
  );
}

/**
 * Downscale to maxSize and convert to grayscale PNG (alpha kept), so the value
 * stays small enough for presets and localStorage. SVG works via <img>.
 */
async function imageFileToValue(file: File, maxSize: number, keepColor = false): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth || 512, h0 = img.naturalHeight || 512;
    const s = Math.min(1, maxSize / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * s)), h = Math.max(1, Math.round(h0 * s));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    if (!keepColor) {
      const data = ctx.getImageData(0, 0, w, h);
      const d = data.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = d[i + 1] = d[i + 2] = g;
      }
      ctx.putImageData(data, 0, 0);
    }
    const out = canvas.toDataURL('image/png');
    if (!isImageValue(out)) throw new Error('圖片轉換後太大');
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ImageField({
  inputId,
  def,
  value,
  onChange,
}: {
  inputId: string;
  def: ImageParam;
  value: string;
  onChange: (v: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const load = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) return setError('請選擇圖片檔（PNG、JPG、SVG…）');
    try {
      onChange(await imageFileToValue(file, def.maxSize ?? 600, def.color));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : '無法讀取這張圖片');
    }
  };

  return (
    <div className="field">
      <label htmlFor={inputId}>{def.label}</label>
      <div
        className={`image-drop${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void load(e.dataTransfer.files[0]);
        }}
      >
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" />
        ) : (
          <span>尚未上傳，使用範例圖</span>
        )}
      </div>
      <div className="image-actions">
        <button type="button" className="secondary" onClick={() => fileRef.current?.click()}>
          {value ? '換一張…' : '選擇圖片…'}
        </button>
        {value && (
          <button type="button" className="link danger" onClick={() => onChange('')}>
            移除
          </button>
        )}
        <input
          ref={fileRef}
          id={inputId}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void load(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {error && <small className="help error-text">{error}</small>}
      {def.help && <small className="help">{def.help}</small>}
    </div>
  );
}

function NumberField({
  inputId,
  def,
  value,
  onChange,
  formula,
}: {
  inputId: string;
  def: NumberParam;
  value: number;
  onChange: (v: number) => void;
  formula?: Formulas & { key: string };
}) {
  const step = def.step ?? (def.type === 'integer' ? 1 : 0.1);
  const expr = formula?.get(formula.key);
  const shown = expr ?? String(value);
  // Typing goes into a draft and is clamped only on blur / Enter; clamping on
  // every keystroke made values like 120 (min 10) impossible to type.
  const [draft, setDraft] = useState(shown);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setDraft(shown), [shown]);
  const clamp = (n: number) => Math.min(def.max, Math.max(def.min, def.type === 'integer' ? Math.round(n) : n));
  const commit = () => {
    const t = draft.trim();
    setErr(null);
    if (formula && t !== '' && !isPlainNumber(t)) {
      if (t === expr) return;
      try {
        evaluate(t, formula.vars);
        formula.set(formula.key, t);
      } catch (e) {
        setErr(`公式「${t}」：${e instanceof Error ? e.message : String(e)}`);
        setDraft(shown);
      }
      return;
    }
    const n = Number(t);
    if (t !== '' && Number.isFinite(n)) {
      // A plain number unbinds a formula (the caller drops it with the new value).
      if (expr !== undefined || clamp(n) !== value) onChange(clamp(n));
    }
    // If clamping lands on the current value, value doesn't change; reset here.
    setDraft(shown);
  };
  const ferr = expr !== undefined ? formula?.error?.(formula.key) : undefined;

  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={inputId}>{def.label}</label>
        <span className="num">
          <input
            type={formula ? 'text' : 'number'}
            inputMode={formula ? 'decimal' : undefined}
            className={expr !== undefined ? 'formula' : undefined}
            title={formula ? '數字，或用專案變數的公式（例如 寬-2*壁厚）' : undefined}
            aria-label={`${def.label}數值`}
            min={def.min}
            max={def.max}
            step={step}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && commit()}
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
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {expr !== undefined && (
        <small className={ferr ? 'help error-text' : 'help formula-note'}>
          {ferr ? `ƒ 公式有誤：${ferr}（保留上一個值 ${value}）` : `ƒ = ${value}${def.unit ?? ''}（隨變數更新；輸入數字或拖曳滑桿就解除）`}
        </small>
      )}
      {err && <small className="help error-text">{err}</small>}
      {def.help && <small className="help">{def.help}</small>}
    </div>
  );
}
