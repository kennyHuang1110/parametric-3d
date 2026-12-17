import { DEFAULT_FONT, FONTS, isFontId, parseFontValue } from '../fonts';
import type { Body, Project } from './types';

/**
 * Exposed fields ("可調欄位"): the handful of things a design is meant to be
 * changed by — a variable, a text body's text or font, a body's colour or
 * visibility. They give a saved design a small parameter panel, and the
 * batch CSV its columns.
 */
export type ExposedKind = 'var' | 'text' | 'font' | 'color' | 'visible';
export interface ExposedParam {
  /** Column / field name; unique within the project. */
  label: string;
  kind: ExposedKind;
  /** Variable name (kind 'var') or body id (the others). */
  target: string;
  /** For variables: the slider range. */
  min?: number;
  max?: number;
  step?: number;
}

const RESERVED = ['name', '名稱', '檔名', '數量'];

export function cleanParams(raw: unknown, p: { bodies: Body[]; vars?: { name: string }[] }): ExposedParam[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ExposedParam[] = [];
  const labels = new Set<string>();
  for (const x of raw.slice(0, 200)) {
    if (!x || typeof x !== 'object') continue;
    const e = x as Partial<ExposedParam>;
    if (typeof e.label !== 'string' || typeof e.target !== 'string' || !['var', 'text', 'font', 'color', 'visible'].includes(e.kind as string)) continue;
    const label = e.label.trim().slice(0, 40);
    if (!label || labels.has(label)) continue;
    // The target must still exist.
    if (e.kind === 'var' ? !p.vars?.some((v) => v.name === e.target) : !p.bodies.some((b) => b.id === e.target)) continue;
    if (e.kind === 'text' || e.kind === 'font') {
      const b = p.bodies.find((b) => b.id === e.target);
      if (b?.shape.kind !== 'text') continue;
    }
    labels.add(label);
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const o: ExposedParam = { label, kind: e.kind as ExposedKind, target: e.target };
    if (o.kind === 'var') {
      if (num(e.min) !== undefined) o.min = num(e.min);
      if (num(e.max) !== undefined) o.max = num(e.max);
      if (num(e.step) !== undefined && e.step! > 0) o.step = num(e.step);
    }
    out.push(o);
  }
  return out.length ? out : undefined;
}

/** A label no exposed param or reserved column uses. */
export function freeLabel(params: ExposedParam[], wanted: string): string {
  const taken = new Set([...params.map((p) => p.label), ...RESERVED]);
  let label = wanted.trim().slice(0, 36) || '欄位';
  for (let n = 2; taken.has(label); n++) label = `${wanted.trim().slice(0, 36)} ${n}`;
  return label;
}

/** Current value of an exposed param, as the panel / CSV template shows it. */
export function paramValue(p: Project, e: ExposedParam): string {
  if (e.kind === 'var') return p.vars?.find((v) => v.name === e.target)?.expr ?? '';
  const b = p.bodies.find((b) => b.id === e.target);
  if (!b) return '';
  if (e.kind === 'text') return b.shape.kind === 'text' ? b.shape.text : '';
  if (e.kind === 'font') {
    const f = b.shape.kind === 'text' ? b.shape.font : DEFAULT_FONT;
    return FONTS.find((x) => x.id === f)?.label ?? parseFontValue(f)?.name ?? f;
  }
  if (e.kind === 'color') return b.color;
  return b.hidden ? '否' : '是';
}

/** Fonts a CSV value may name: built-in labels / ids, or an imported font already in the project (by file name). */
export function resolveFont(p: Project, value: string): string | null {
  const v = value.trim();
  const builtIn = FONTS.find((f) => f.id === v || f.label === v);
  if (builtIn) return builtIn.id;
  for (const b of p.bodies) {
    if (b.shape.kind !== 'text') continue;
    const r = parseFontValue(b.shape.font);
    if (r && (r.name === v || b.shape.font === v)) return b.shape.font;
  }
  return isFontId(v) ? v : null;
}

/**
 * Apply one value to an exposed param. Returns the project, or an error
 * message when the value is not usable.
 */
export function setParamValue(p: Project, e: ExposedParam, raw: string): { project: Project } | { error: string } {
  const v = raw.trim();
  if (e.kind === 'var') {
    if (!p.vars?.some((x) => x.name === e.target)) return { error: `變數「${e.target}」已不存在` };
    return { project: { ...p, vars: p.vars.map((x) => (x.name === e.target ? { ...x, expr: v } : x)) } };
  }
  const i = p.bodies.findIndex((b) => b.id === e.target);
  if (i < 0) return { error: `「${e.label}」指到的物件已不存在` };
  const b = p.bodies[i];
  let next: Body;
  if (e.kind === 'text') {
    if (b.shape.kind !== 'text') return { error: `「${e.label}」不是文字物件` };
    next = { ...b, shape: { ...b.shape, text: [...v].slice(0, 40).join('') } };
  } else if (e.kind === 'font') {
    if (b.shape.kind !== 'text') return { error: `「${e.label}」不是文字物件` };
    const font = resolveFont(p, v);
    if (!font) return { error: `找不到字型「${v}」（可用：${[...FONTS.map((f) => f.label), ...importedFontNames(p)].join('、')}）` };
    next = { ...b, shape: { ...b.shape, font } };
  } else if (e.kind === 'color') {
    const m = /^#?([0-9a-f]{6})$/i.exec(v);
    if (!m) return { error: `「${e.label}」要是 6 位色碼，例如 #184C3D（收到「${v}」）` };
    next = { ...b, color: `#${m[1].toLowerCase()}` };
  } else {
    const on = /^(1|true|yes|y|是|開|開啟|顯示|on)$/i.test(v), off = /^(0|false|no|n|否|關|關閉|隱藏|off)$/i.test(v);
    if (!on && !off) return { error: `「${e.label}」要填 是／否（收到「${v}」）` };
    next = { ...b, hidden: off };
  }
  const bodies = [...p.bodies];
  bodies[i] = next;
  return { project: { ...p, bodies } };
}

function importedFontNames(p: Project): string[] {
  const out: string[] = [];
  for (const b of p.bodies) {
    if (b.shape.kind !== 'text') continue;
    const r = parseFontValue(b.shape.font);
    if (r && !out.includes(r.name)) out.push(r.name);
  }
  return out;
}
