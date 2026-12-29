import type { NoteLike } from './notes';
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
  /** Keep the colours (default: converted to greyscale, which is smaller). */
  color?: boolean;
}

/**
 * An imported 3D model (STL / OBJ / GLB). The file itself is kept in the
 * browser's IndexedDB (lib/mesh-store.ts); the value is a short reference
 * "mesh:<sha256>/<file name>", so presets and localStorage stay small.
 */
export interface MeshParam extends ParamBase {
  type: 'mesh';
  /** Always '' (no model): templates fall back to a built-in sample. */
  default: '';
}

export type ParamDef = NumberParam | BooleanParam | SelectParam | TextParam | ColorParam | ImageParam | MeshParam;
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
  mesh: (d: Omit<MeshParam, 'type' | 'default'>): MeshParam => ({ type: 'mesh', default: '', ...d }),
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
  /** Thicken the strokes by this many mm after layout (negative thins). */
  bold?: number;
  /**
   * Bend the line along a circle of this radius (mm) centred on the origin:
   * the glyphs' vertical centre line lies on the circle. 'top' reads along the
   * top of the circle, 'bottom' along the bottom, upright either way; 'turn'
   * rotates the whole arc (degrees, counter-clockwise).
   */
  arc?: { radius: number; side?: 'top' | 'bottom'; turn?: number };
  /** Shrink to fit a width (mm): spacing down to minSpacing first, then size down to minSize. */
  fit?: { width: number; minSize?: number; minSpacing?: number };
  /** If given, layout remarks are pushed here: missing glyphs, what shrink-to-fit did, what bold merged (structured, see lib/notes.ts). */
  notes?: NoteLike[];
  /** The param this text comes from: attached to its remarks so the editor can go to the field. */
  field?: string;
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
  /** Parsed mesh params by key (only those with an imported model). */
  meshes: Record<string, RawMesh>;
}

/** Triangle soup as read from a file: may be open, inverted or self-intersecting. */
export interface RawMesh {
  /** File name, for messages. */
  name: string;
  /** Content hash: same file, same id (for caching repaired results). */
  id: string;
  /** xyz triplets, vertices welded by exact position. */
  positions: Float32Array;
  indices: Uint32Array;
}

export interface Template<S extends ParamSchema = ParamSchema> {
  id: string;
  name: string;
  description?: string;
  params: S;
  /** Fonts the worker must load before build (ids from lib/fonts.ts). */
  fonts?: string[];
  /** When given and false for the values, the fonts are not loaded (and `text` must not be called). */
  fontsIf?: (v: ValuesOf<S>) => boolean;
  /**
   * Quick customising: the params shown first (in this order); the rest go
   * under 進階設定. Without it every param shows in its group as before.
   */
  quick?: (keyof S & string)[];
  /** Two colour params that are usually changed together (plate + text): offers two-colour swatches. */
  colorPair?: [keyof S & string, keyof S & string];
  /** The parts stack on shared faces (colour bands): a single-colour STL joins them into one solid first, and wall thickness is measured through the neighbouring part. */
  mergeStl?: boolean;
  /** Return true when valid, or an error message for the panel. */
  validate?: (v: ValuesOf<S>) => true | string;
  /** Must be pure: same values → same geometry. */
  /** notes: short remarks shown above the preview (e.g. "the model was rebuilt"). */
  build: (ctx: BuildContext<S>) => { parts: Part[]; notes?: NoteLike[] };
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
      case 'mesh':
        out[key] = typeof raw === 'string' && parseMeshValue(raw) ? raw : def.default;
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

/** Mesh params hold "mesh:<64 hex sha256>/<file name>". */
export function parseMeshValue(s: string): { hash: string; name: string } | null {
  const m = /^mesh:([0-9a-f]{64})\/(.{1,200})$/.exec(s);
  return m ? { hash: m[1], name: m[2] } : null;
}
