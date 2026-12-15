/*
 * Project variables and formulas. Fields keep plain numbers (the geometry
 * never sees a formula); whenever the project changes, every bound field is
 * recomputed from the variables and written back, clamped to its range.
 *
 * Body fields are bound in `body.exprs` by "section:key" ("shape:w",
 * "place:px", "finish:shell", "copy:dx", "tpl:width"); sketch constraints
 * carry their own `expr`, and changing one re-solves the sketch.
 */
import { evaluate, resolveVars, type Vars } from '../expr';
import type { NumberParam, ParamSchema } from '../template';
import { COPY_SCHEMA, FINISH_SCHEMA, PLACE_SCHEMA, SHAPE_SCHEMAS, placeValues, withCopyValue, withFinishValue, withPlaceValue, withShapeValue, copyValues, finishValues } from './schemas';
import { axisEdges, CONFLICT, dimValue, dimWithValue, solveSketch, type Dim } from './sketch';
import type { Body, Project, Shape } from './types';

export type FormulaError = { bodyId: string | null; key: string; msg: string };

/** The number param a body field is, or null (not a number / unknown). */
function paramOf(b: Body, section: string, key: string, tplSchema?: (id: string) => ParamSchema | undefined): NumberParam | null {
  const schema =
    section === 'shape' ? SHAPE_SCHEMAS[b.shape.kind] : section === 'place' ? PLACE_SCHEMA : section === 'finish' ? FINISH_SCHEMA : section === 'copy' ? COPY_SCHEMA : section === 'tpl' && b.shape.kind === 'template' ? tplSchema?.(b.shape.templateId) : undefined;
  const d = schema && Object.hasOwn(schema, key) ? schema[key] : undefined;
  return d && (d.type === 'number' || d.type === 'integer') ? d : null;
}

const clampTo = (d: NumberParam, v: number) => {
  const c = Math.min(d.max, Math.max(d.min, v));
  return d.type === 'integer' ? Math.round(c) : Math.round(c * 1e6) / 1e6;
};

/** Current value of a body field. */
export function fieldValue(b: Body, section: string, key: string): unknown {
  if (section === 'shape') return (b.shape as unknown as Record<string, unknown>)[key];
  if (section === 'place') return placeValues(b)[key];
  if (section === 'finish') return finishValues(b)[key];
  if (section === 'copy') return copyValues(b)[key];
  if (section === 'tpl' && b.shape.kind === 'template') return b.shape.values[key];
  return undefined;
}

function setField(b: Body, section: string, key: string, v: number): Body {
  if (section === 'shape') return { ...b, shape: withShapeValue(b.shape, key, v) };
  if (section === 'place') return { ...b, ...withPlaceValue(b, key, v) };
  if (section === 'finish') return { ...b, ...withFinishValue(b, key, v) };
  if (section === 'copy') return { ...b, ...withCopyValue(b, key, v) };
  if (section === 'tpl' && b.shape.kind === 'template') return { ...b, shape: { ...b.shape, values: { ...b.shape.values, [key]: v } } };
  return b;
}

/** Re-apply every formula. Returns the same objects where nothing changed. */
export function applyFormulas(p: Project, tplSchema?: (id: string) => ParamSchema | undefined): { project: Project; errors: FormulaError[]; vars: Vars } {
  const { values, errors: varErr } = resolveVars(p.vars ?? []);
  const errors: FormulaError[] = Object.entries(varErr).map(([key, msg]) => ({ bodyId: null, key, msg }));
  let changed = false;
  const bodies = p.bodies.map((b0) => {
    let b = b0;
    for (const [k, expr] of Object.entries(b0.exprs ?? {})) {
      const [section, key] = k.split(':');
      const d = paramOf(b, section, key, tplSchema);
      if (!d) continue;
      let v: number;
      try {
        v = clampTo(d, evaluate(expr, values));
      } catch (e) {
        errors.push({ bodyId: b.id, key: k, msg: e instanceof Error ? e.message : String(e) });
        continue;
      }
      if (fieldValue(b, section, key) !== v) b = setField(b, section, key, v);
    }
    if (b.shape.kind === 'sketch' && b.shape.dims.some((d) => d.expr)) {
      const r = sketchFormulas(b.shape, values);
      for (const msg of r.errors) errors.push({ bodyId: b.id, key: 'sketch', msg });
      if (r.shape !== b.shape) b = { ...b, shape: r.shape };
    }
    if (b !== b0) changed = true;
    return b;
  });
  return { project: changed ? { ...p, bodies } : p, errors, vars: values };
}

/** Sketch constraints with formulas: new values, then the sketch re-solved (kept as it was if they can't all hold). */
export function sketchFormulas(s: Extract<Shape, { kind: 'sketch' }>, vars: Vars): { shape: typeof s; errors: string[] } {
  const errors: string[] = [];
  let changed = false;
  const dims: Dim[] = s.dims.map((d) => {
    if (!d.expr) return d;
    let v: number;
    try {
      v = evaluate(d.expr, vars);
    } catch (e) {
      errors.push(`草圖公式「${d.expr}」：${e instanceof Error ? e.message : String(e)}`);
      return d;
    }
    const cur = dimValue(d);
    if (cur === null || !(v > 0)) {
      if (cur !== null) errors.push(`草圖公式「${d.expr}」算出 ${Math.round(v * 100) / 100}，要大於 0`);
      return d;
    }
    const next = dimWithValue(d, v);
    if (dimValue(next) === cur) return d;
    changed = true;
    return next;
  });
  if (!changed) return { shape: s, errors };
  const r = solveSketch(s.loops, dims, [], axisEdges(s.loops));
  if (r.err > CONFLICT) {
    errors.push('草圖公式的新數值跟其他限制衝突，草圖維持原樣');
    return { shape: s, errors };
  }
  return { shape: { ...s, loops: r.loops, dims }, errors };
}

/** Rename a variable inside a formula (whole names only). */
export function renameIn(expr: string, from: string, to: string): string {
  return expr.replace(/[\p{L}_][\p{L}\p{N}_]*/gu, (m) => (m === from ? to : m));
}

/** Rename a variable everywhere it's used: other variables, body fields, sketch constraints. */
export function renameVar(p: Project, from: string, to: string): Project {
  const re = (e: string) => renameIn(e, from, to);
  return {
    ...p,
    vars: (p.vars ?? []).map((v) => ({ name: v.name === from ? to : v.name, expr: re(v.expr) })),
    bodies: p.bodies.map((b) => {
      let out = b;
      if (b.exprs) out = { ...out, exprs: Object.fromEntries(Object.entries(b.exprs).map(([k, e]) => [k, re(e)])) };
      if (b.shape.kind === 'sketch' && b.shape.dims.some((d) => d.expr)) out = { ...out, shape: { ...b.shape, dims: b.shape.dims.map((d) => (d.expr ? { ...d, expr: re(d.expr) } : d)) } };
      return out;
    }),
  };
}

/** Where a variable is used (to warn before deleting it). */
export function usesOf(p: Project, name: string): number {
  const hit = (e: string) => renameIn(e, name, '\u0000') !== e;
  let n = (p.vars ?? []).filter((v) => v.name !== name && hit(v.expr)).length;
  for (const b of p.bodies) {
    n += Object.values(b.exprs ?? {}).filter(hit).length;
    if (b.shape.kind === 'sketch') n += b.shape.dims.filter((d) => d.expr && hit(d.expr)).length;
  }
  return n;
}

/** A body moved by hand (gizmo, drop to bed): placement fields that changed lose their formulas. */
export function unbindMoved(b: Body, next: Partial<Body>): Body['exprs'] {
  if (!b.exprs) return b.exprs;
  const before = placeValues(b), now = placeValues({ ...b, ...next });
  const out = { ...b.exprs };
  for (const k of Object.keys(now)) if (before[k] !== now[k]) delete out[`place:${k}`];
  return Object.keys(out).length ? out : undefined;
}
