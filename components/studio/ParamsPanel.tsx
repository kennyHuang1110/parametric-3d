'use client';

import { useState } from 'react';
import { FONTS, parseFontValue } from '@/lib/fonts';
import { freeLabel, paramValue, setParamValue, type ExposedKind, type ExposedParam } from '@/lib/studio/params';
import { useStudio } from '@/lib/studio/store';
import type { Project } from '@/lib/studio/types';

/**
 * The design's exposed fields ("可調欄位"): a short panel of the things it is
 * meant to be changed by. Also the batch CSV's columns. Any variable, text
 * body (text or font), or body (colour, visibility) can be exposed.
 */
export default function ParamsPanel({ quick = false, baseline = null }: { quick?: boolean; baseline?: Project | null } = {}) {
  const s = useStudio();
  const p = s.project;
  const params = p.params ?? [];
  const [err, setErr] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);

  const setParams = (next: ExposedParam[]) => s.commit({ ...p, params: next.length ? next : undefined });
  const setValue = (e: ExposedParam, raw: string) => {
    const r = setParamValue(useStudio.getState().project, e, raw);
    if ('error' in r) return setErr((m) => ({ ...m, [e.label]: r.error }));
    setErr((m) => {
      const { [e.label]: _drop, ...rest } = m;
      return rest;
    });
    s.commit(r.project, `param:${e.label}`);
  };
  const add = (kind: ExposedKind, target: string, wanted: string) => {
    const e: ExposedParam = { label: freeLabel(params, wanted), kind, target };
    if (kind === 'var') Object.assign(e, { min: 0, max: 200, step: 1 });
    setParams([...params, e]);
    setOpen(false);
  };
  const rename = (i: number, label: string) => {
    const clean = label.trim().slice(0, 40);
    if (!clean || params.some((x, j) => j !== i && x.label === clean)) return;
    setParams(params.map((x, j) => (j === i ? { ...x, label: clean } : x)));
  };
  const imported = new Map<string, string>();
  for (const b of p.bodies) if (b.shape.kind === 'text') { const r = parseFontValue(b.shape.font); if (r) imported.set(b.shape.font, r.name); }

  // What could still be exposed.
  const candidates: { kind: ExposedKind; target: string; name: string }[] = [];
  for (const v of p.vars ?? []) if (!params.some((x) => x.kind === 'var' && x.target === v.name)) candidates.push({ kind: 'var', target: v.name, name: `變數 ${v.name}` });
  for (const b of p.bodies) {
    if (b.shape.kind === 'text') {
      if (!params.some((x) => x.kind === 'text' && x.target === b.id)) candidates.push({ kind: 'text', target: b.id, name: `文字：${b.name}` });
      if (!params.some((x) => x.kind === 'font' && x.target === b.id)) candidates.push({ kind: 'font', target: b.id, name: `字型：${b.name}` });
    }
    if (b.op === 'add' && !params.some((x) => x.kind === 'color' && x.target === b.id)) candidates.push({ kind: 'color', target: b.id, name: `顏色：${b.name}` });
    if (!params.some((x) => x.kind === 'visible' && x.target === b.id)) candidates.push({ kind: 'visible', target: b.id, name: `顯示：${b.name}` });
  }
  const baseName = (c: { kind: ExposedKind; name: string; target: string }) =>
    c.kind === 'var' ? c.target : c.kind === 'text' ? p.bodies.find((b) => b.id === c.target)?.name ?? '文字' : c.name.replace(/：.*$/, '') + ' ' + (p.bodies.find((b) => b.id === c.target)?.name ?? '');

  if (!quick && !params.length && !candidates.length) return null;
  // Quick customising: what differs from the design as opened / saved gets a 還原.
  const baseValue = (e: ExposedParam) => (baseline ? paramValue(baseline, e) : undefined);
  return (
    <section className={`params-panel${quick ? ' quick-params' : ''}`}>
      <h2>
        {quick ? '快速客製' : '可調欄位'}
        {!quick && <span className="muted">（這個設計要換的東西；也是批次 CSV 的欄位）</span>}
      </h2>
      {params.length === 0 && <p className="muted">還沒有。從下面挑一個加進來，之後只要改這裡（或用批次 CSV）就能換出不同版本。</p>}
      <ul className="params-list">
        {params.map((e, i) => {
          const value = paramValue(p, e);
          return (
            <li key={e.label}>
              {quick ? (
                <span className="param-label quick-label">{e.label}</span>
              ) : (
                <input className="param-label" aria-label={`可調欄位 ${i + 1} 名稱`} defaultValue={e.label} onBlur={(ev) => rename(i, ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()} />
              )}
              {e.kind === 'var' && (
                <input type="text" inputMode="decimal" aria-label={`${e.label} 的值`} defaultValue={value} key={value} onBlur={(ev) => ev.target.value !== value && setValue(e, ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()} />
              )}
              {e.kind === 'text' && (
                <input type="text" aria-label={`${e.label} 的值`} defaultValue={value} key={value} maxLength={40} onBlur={(ev) => ev.target.value !== value && setValue(e, ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()} />
              )}
              {e.kind === 'font' && (
                <select aria-label={`${e.label} 的值`} value={p.bodies.find((b) => b.id === e.target)?.shape.kind === 'text' ? (p.bodies.find((b) => b.id === e.target)!.shape as { font: string }).font : ''} onChange={(ev) => setValue(e, ev.target.value)}>
                  {FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                  {[...imported].map(([v, name]) => (
                    <option key={v} value={v}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
              {e.kind === 'color' && <input type="color" aria-label={`${e.label} 的值`} value={value || '#000000'} onChange={(ev) => setValue(e, ev.target.value)} />}
              {e.kind === 'visible' && (
                <label className="field-check">
                  <input type="checkbox" aria-label={`${e.label} 的值`} checked={value === '是'} onChange={(ev) => setValue(e, ev.target.checked ? '是' : '否')} />
                  <span>{value === '是' ? '顯示' : '隱藏'}</span>
                </label>
              )}
              {!quick && (
                <button type="button" className="link" aria-label={`移除可調欄位 ${e.label}`} title="不再當可調欄位（物件本身不變）" onClick={() => setParams(params.filter((_, j) => j !== i))}>
                  ✕
                </button>
              )}
              {quick && baseValue(e) !== undefined && baseValue(e) !== value && (
                <button type="button" className="link field-reset" aria-label={`還原「${e.label}」為 ${baseValue(e)}`} onClick={() => setValue(e, baseValue(e)!)}>
                  ↺ 還原（{baseValue(e)}）
                </button>
              )}
              {err[e.label] && <small className="help error-text">{err[e.label]}</small>}
            </li>
          );
        })}
      </ul>
      {!quick && candidates.length > 0 && (
        <div className="params-add">
          {open ? (
            <select
              aria-label="新增可調欄位"
              autoFocus
              defaultValue=""
              onChange={(ev) => {
                const c = candidates[Number(ev.target.value)];
                if (c) add(c.kind, c.target, baseName(c));
              }}
              onBlur={() => setOpen(false)}
            >
              <option value="" disabled>
                要把什麼變成可調欄位？
              </option>
              {candidates.map((c, i) => (
                <option key={`${c.kind}:${c.target}`} value={i}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : (
            <button type="button" className="link" onClick={() => setOpen(true)}>
              ＋ 新增可調欄位
            </button>
          )}
        </div>
      )}
    </section>
  );
}
