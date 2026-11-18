import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';

/* ---------- Parameter definitions ---------- */

interface ParamBase {
  label: string;
  /** Panel group heading. Params without a group go under "一般". */
  group?: string;
  help?: string;
  /** Hide the control unless this returns true for the current values. */
  visibleIf?: (v: Record<string, ParamValue>) => boolean;
}

export interface NumberParam extends ParamBase {
  type: 'number' | 'integer';
  unit?: string;
  min: number;
  max: number;
  step?: number;
  default: number;
}

export interface BooleanParam extends ParamBase {
  type: 'boolean';
  default: boolean;
}

export interface SelectParam extends ParamBase {
  type: 'select';
  options: { value: string; label: string }[];
  default: string;
}

export type ParamDef = NumberParam | BooleanParam | SelectParam;
export type ParamValue = number | boolean | string;
export type ParamSchema = Record<string, ParamDef>;

export type ValuesOf<S extends ParamSchema> = {
  [K in keyof S]: S[K] extends BooleanParam ? boolean : S[K] extends SelectParam ? string : number;
};

/** Builders so templates read like a form definition. */
export const p = {
  number: (d: Omit<NumberParam, 'type'>): NumberParam => ({ type: 'number', ...d }),
  integer: (d: Omit<NumberParam, 'type'>): NumberParam => ({ type: 'integer', step: 1, ...d }),
  boolean: (d: Omit<BooleanParam, 'type'>): BooleanParam => ({ type: 'boolean', ...d }),
  select: (d: Omit<SelectParam, 'type'>): SelectParam => ({ type: 'select', ...d }),
};

/* ---------- Template definition ---------- */

export interface Part {
  name: string;
  /** CSS color used for the preview (and later 3MF export). */
  color?: string;
  solid: Manifold;
}

export interface BuildContext<S extends ParamSchema> {
  v: ValuesOf<S>;
  /** The manifold-3d toplevel: M.Manifold, M.CrossSection, ... */
  M: ManifoldToplevel;
}

export interface Template<S extends ParamSchema = ParamSchema> {
  id: string;
  name: string;
  description?: string;
  params: S;
  /** Return true when valid, or an error message for the panel. */
  validate?: (v: ValuesOf<S>) => true | string;
  /** Must be pure: same values → same geometry. */
  build: (ctx: BuildContext<S>) => { parts: Part[] };
}

export function defineTemplate<S extends ParamSchema>(t: Template<S>): Template<S> {
  return t;
}

/* ---------- Helpers shared by the UI and the worker ---------- */

export type Values = Record<string, ParamValue>;

export function defaultValues(schema: ParamSchema): Values {
  const out: Values = {};
  for (const [key, def] of Object.entries(schema)) out[key] = def.default;
  return out;
}

/** Fill missing keys with defaults and clamp numbers into range. */
export function normalizeValues(schema: ParamSchema, input: Partial<Values>): Values {
  const out: Values = {};
  for (const [key, def] of Object.entries(schema)) {
    const raw = input[key];
    switch (def.type) {
      case 'number':
      case 'integer': {
        let n = typeof raw === 'number' && Number.isFinite(raw) ? raw : def.default;
        n = Math.min(def.max, Math.max(def.min, n));
        if (def.type === 'integer') n = Math.round(n);
        out[key] = n;
        break;
      }
      case 'boolean':
        out[key] = typeof raw === 'boolean' ? raw : def.default;
        break;
      case 'select':
        out[key] = def.options.some((o) => o.value === raw) ? (raw as string) : def.default;
        break;
    }
  }
  return out;
}

export type { CrossSection, Manifold };
