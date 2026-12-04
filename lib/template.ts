import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import type { GrayImage } from './image';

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

export interface TextParam extends ParamBase {
  type: 'text';
  default: string;
  maxLength?: number;
  placeholder?: string;
}

export interface ColorParam extends ParamBase {
  type: 'color';
  /** #rrggbb */
  default: string;
}

export interface ImageParam extends ParamBase {
  type: 'image';
  /** Always '' (no image): templates fall back to a built-in sample. */
  default: '';
  /** Longest side in pixels after upload (default 600). */
  maxSize?: number;
}

export type ParamDef = NumberParam | BooleanParam | SelectParam | TextParam | ColorParam | ImageParam;
export type ParamValue = number | boolean | string;
export type ParamSchema = Record<string, ParamDef>;

export type ValuesOf<S extends ParamSchema> = {
  [K in keyof S]: S[K] extends BooleanParam ? boolean : S[K] extends NumberParam ? number : string;
};

/** Builders so templates read like a form definition. */
export const p = {
  number: (d: Omit<NumberParam, 'type'>): NumberParam => ({ type: 'number', ...d }),
  integer: (d: Omit<NumberParam, 'type'>): NumberParam => ({ type: 'integer', step: 1, ...d }),
  boolean: (d: Omit<BooleanParam, 'type'>): BooleanParam => ({ type: 'boolean', ...d }),
  select: (d: Omit<SelectParam, 'type'>): SelectParam => ({ type: 'select', ...d }),
  text: (d: Omit<TextParam, 'type'>): TextParam => ({ type: 'text', ...d }),
  color: (d: Omit<ColorParam, 'type'>): ColorParam => ({ type: 'color', ...d }),
  image: (d: Omit<ImageParam, 'type' | 'default'>): ImageParam => ({ type: 'image', default: '', ...d }),
};

/* ---------- Template definition ---------- */

export interface Part {
  name: string;
  /** #rrggbb, used for the preview and as the 3MF material color. */
  color?: string;
  /**
   * Parts with the same `object` are exported as one multi-part object in 3MF
   * (e.g. a plate and the text on it). Defaults to the part name, i.e. each
   * part is its own printable object.
   */
  object?: string;
  solid: Manifold;
}

export interface TextOptions {
  /** Font size (em height) in mm. */
  size: number;
  /** Font id from lib/fonts.ts. Defaults to the first font. */
  font?: string;
  /** Horizontal alignment around x = 0. Default 'center'. */
  align?: 'left' | 'center' | 'right';
  /** Extra space between characters, in mm. */
  spacing?: number;
}

export interface BuildContext<S extends ParamSchema> {
  v: ValuesOf<S>;
  /** The manifold-3d toplevel: M.Manifold, M.CrossSection, ... */
  M: ManifoldToplevel;
  /**
   * Text outline as a 2D CrossSection, vertically centred on y = 0.
   * Extrude it to get solid letters. Empty text gives an empty section.
   * The template must list the font in `fonts`.
   */
  text: (str: string, opts: TextOptions) => CrossSection;
  /** Decoded image params by key (only those with an uploaded image). */
  images: Record<string, GrayImage>;
}

export interface Template<S extends ParamSchema = ParamSchema> {
  id: string;
  name: string;
  description?: string;
  params: S;
  /** Fonts the worker must load before build (ids from lib/fonts.ts). */
  fonts?: string[];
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
      case 'text': {
        const s = typeof raw === 'string' ? raw : def.default;
        out[key] = def.maxLength ? [...s].slice(0, def.maxLength).join('') : s;
        break;
      }
      case 'color':
        out[key] = typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw : def.default;
        break;
      case 'image':
        out[key] = typeof raw === 'string' && isImageValue(raw) ? raw : def.default;
        break;
    }
  }
  return out;
}

export type { CrossSection, Manifold };

/** Image params hold a PNG data URL (see components/ParamPanel). */
export const MAX_IMAGE_VALUE = 4 * 1024 * 1024;
export function isImageValue(s: string) {
  return s.startsWith('data:image/png;base64,') && s.length <= MAX_IMAGE_VALUE;
}
