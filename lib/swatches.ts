/**
 * Named colours (UI-06): common filament colours people can recognise by
 * name, two-colour sets, and the colour operations of a free-form project
 * (which colours are used, replace one everywhere, swap two). Pure.
 */
import type { Body, Project } from './studio/types';
import type { ParamSchema, Values } from './template';

export interface Swatch {
  name: string;
  /** #rrggbb, lower case. */
  color: string;
}

/** Common filament colours. Names are what people call the spool. */
export const SWATCHES: Swatch[] = [
  { name: '白', color: '#f5f5f5' },
  { name: '米白', color: '#f2efe6' },
  { name: '淺灰', color: '#b8bcc4' },
  { name: '深灰', color: '#3b4048' },
  { name: '黑', color: '#1a1a1a' },
  { name: '紅', color: '#c0392b' },
  { name: '橘', color: '#e67e22' },
  { name: '黃', color: '#f1c40f' },
  { name: '暖金', color: '#e6cba0' },
  { name: '木色', color: '#c8a27a' },
  { name: '綠', color: '#27ae60' },
  { name: '深綠', color: '#1f3a2a' },
  { name: '薄荷', color: '#7fc8b0' },
  { name: '藍', color: '#4f8fd8' },
  { name: '海軍藍', color: '#1f2f4a' },
  { name: '紫', color: '#8e6cc9' },
  { name: '粉紅', color: '#f29ab5' },
];

/** Two-colour sets for plate + text. Names say what they look like; the codes can be changed after. */
export const COLOR_PAIRS: { name: string; colors: [string, string] }[] = [
  { name: '森林', colors: ['#1f3a2a', '#e6cba0'] },
  { name: '海軍藍', colors: ['#1f2f4a', '#f2efe6'] },
  { name: '石墨', colors: ['#2b2b2b', '#f29a4a'] },
  { name: '黑白', colors: ['#1a1a1a', '#f5f5f5'] },
  { name: '莓果', colors: ['#c0392b', '#f2efe6'] },
  { name: '薄荷', colors: ['#7fc8b0', '#3b4048'] },
];

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
export const sameColor = (a: unknown, b: unknown) => isHex(a) && isHex(b) && a.toLowerCase() === b.toLowerCase();

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The swatch a colour is (exact) or is closest to; for labels like 「橘」 or 「接近 橘」. */
export function nearestSwatch(hex: string): { swatch: Swatch; exact: boolean } | null {
  if (!isHex(hex)) return null;
  const [r, g, b] = rgb(hex);
  let best = SWATCHES[0];
  let bestD = Infinity;
  for (const s of SWATCHES) {
    const [r2, g2, b2] = rgb(s.color);
    // Weighted RGB distance: closer to how different two colours look than plain RGB.
    const m = (r + r2) / 2;
    const d = (2 + m / 256) * (r - r2) ** 2 + 4 * (g - g2) ** 2 + (2 + (255 - m) / 256) * (b - b2) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return { swatch: best, exact: bestD === 0 };
}

export function colorLabel(hex: string): string {
  const n = nearestSwatch(hex);
  return n ? (n.exact ? n.swatch.name : `接近${n.swatch.name}`) : '';
}

/* ---------- Template values ---------- */

/** Colour params on show for these values, in schema order. */
export function colorKeys(schema: ParamSchema, values: Values): string[] {
  return Object.entries(schema)
    .filter(([, d]) => d.type === 'color' && (!d.visibleIf || d.visibleIf(values)))
    .map(([k]) => k);
}

/** The values that make up a colour scheme: every colour param, plus a `palette` choice if the template has one. */
export function schemeOf(schema: ParamSchema, values: Values): Values {
  const out: Values = {};
  for (const [k, d] of Object.entries(schema)) if (d.type === 'color' || (k === 'palette' && d.type === 'select')) out[k] = values[k];
  return out;
}

export function sameScheme(a: Values, b: Values): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => String(a[k]).toLowerCase() === String(b[k]).toLowerCase());
}

/* ---------- Free-form projects ---------- */

export interface UsedColor {
  color: string;
  /** How many places use it. */
  count: number;
  /** Names of what uses it (bodies, 「底色」, 「Z 2.4 起」). */
  where: string[];
}

/**
 * Apply `fn` to every colour that shows in the current colour mode: by parts,
 * the bodies (and picture colours); by height, the base and the changes.
 * Nothing else moves: order, objects, groups and change heights stay as they are.
 */
export function mapColors(project: Project, fn: (color: string, where: string, body?: Body) => string): Project {
  const plan = project.colors;
  if (plan?.mode === 'height') {
    return {
      ...project,
      colors: { ...plan, base: fn(plan.base, '底色'), changes: plan.changes.map((c) => ({ ...c, color: fn(c.color, `Z ${c.z} 起`) })) },
    };
  }
  return {
    ...project,
    bodies: project.bodies.map((b) => {
      const color = fn(b.color, b.name, b);
      let shape = b.shape;
      if (shape.kind === 'image') {
        if (Number(shape.colors) >= 2) {
          const before = shape.layers;
          const layers = Object.fromEntries(Object.entries(before).map(([k, l]) => [k, { ...l, color: fn(l.color, `${b.name} 的色層`, b) }]));
          if (Object.keys(layers).some((k) => layers[k].color !== before[k].color)) shape = { ...shape, layers };
        } else {
          const reliefColor = fn(shape.reliefColor, `${b.name} 的另一色`, b);
          if (reliefColor !== shape.reliefColor) shape = { ...shape, reliefColor };
        }
      }
      return color === b.color && shape === b.shape ? b : { ...b, color, shape };
    }),
  };
}

/** Colours in use, most used first (ties keep the order they appear in). Cut and hidden bodies do not count. */
export function usedColors(project: Project): UsedColor[] {
  const out = new Map<string, UsedColor>();
  mapColors(project, (color, where, body) => {
    if (body && (body.op !== 'add' || body.hidden)) return color;
    const key = color.toLowerCase();
    const u = out.get(key) ?? { color: key, count: 0, where: [] };
    u.count++;
    if (!u.where.includes(where)) u.where.push(where);
    out.set(key, u);
    return color;
  });
  return [...out.values()].sort((a, b) => b.count - a.count);
}

/** Every use of `from` becomes `to`. */
export function replaceColor(project: Project, from: string, to: string): Project {
  if (!isHex(from) || !isHex(to) || sameColor(from, to)) return project;
  return mapColors(project, (c) => (sameColor(c, from) ? to.toLowerCase() : c));
}

/** `a` and `b` trade places. */
export function swapColors(project: Project, a: string, b: string): Project {
  if (!isHex(a) || !isHex(b) || sameColor(a, b)) return project;
  return mapColors(project, (c) => (sameColor(c, a) ? b.toLowerCase() : sameColor(c, b) ? a.toLowerCase() : c));
}
