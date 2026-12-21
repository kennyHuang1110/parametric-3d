/**
 * Showcase mode (UI-08): how the preview is dressed up for a picture.
 * Background, lighting and surface finish only; nothing here touches the
 * geometry, the print colours or the export. Pure: presets and validation.
 */
type V3 = [number, number, number];

export interface ShowcaseSettings {
  background: string;
  light: string;
  finish: string;
  /** Show the bed grid in the picture. */
  grid: boolean;
}

export const BACKGROUNDS: { id: string; label: string; color: string | null }[] = [
  { id: 'dark', label: '深灰', color: '#1b1d22' },
  { id: 'light', label: '淺灰', color: '#e6e8ec' },
  { id: 'warm', label: '暖白', color: '#f3ede2' },
  { id: 'blue', label: '霧藍', color: '#c9d8e6' },
  { id: 'black', label: '純黑', color: '#000000' },
  { id: 'none', label: '透明（去背 PNG）', color: null },
];

export interface LightRig {
  id: string;
  label: string;
  /** Sky colour, ground colour, strength. */
  hemi: [string, string, number];
  /** Directions in model coordinates (Z up, −Y toward the viewer). */
  key: { dir: V3; intensity: number };
  fill: { dir: V3; intensity: number };
}

export const LIGHTS: LightRig[] = [
  { id: 'soft', label: '柔光', hemi: ['#ffffff', '#3a3f48', 1.1], key: { dir: [200, -250, 400], intensity: 1.6 }, fill: { dir: [-300, 200, 150], intensity: 0.5 } },
  { id: 'side', label: '側光（立體感）', hemi: ['#ffffff', '#2a2f38', 0.75], key: { dir: [420, -120, 160], intensity: 2.4 }, fill: { dir: [-300, -200, 200], intensity: 0.5 } },
  { id: 'top', label: '頂光', hemi: ['#ffffff', '#4a4f58', 0.8], key: { dir: [0, -60, 500], intensity: 2.0 }, fill: { dir: [0, -400, 120], intensity: 0.45 } },
  { id: 'warm', label: '暖色', hemi: ['#fff1dc', '#3b3027', 1.0], key: { dir: [260, -260, 320], intensity: 1.7 }, fill: { dir: [-300, 100, 200], intensity: 0.5 } },
];

export const FINISHES: { id: string; label: string; roughness: number; metalness: number }[] = [
  { id: 'plain', label: '一般', roughness: 0.55, metalness: 0.05 },
  { id: 'matte', label: '霧面', roughness: 0.95, metalness: 0 },
  { id: 'silk', label: '絲綢亮面', roughness: 0.28, metalness: 0.35 },
  { id: 'gloss', label: '亮面', roughness: 0.15, metalness: 0.05 },
];

/** Showcase opens on a light backdrop without the grid: visibly a different mode from editing. */
export const DEFAULT_SHOWCASE: ShowcaseSettings = { background: 'light', light: 'soft', finish: 'plain', grid: false };

export function normalizeShowcase(x: unknown): ShowcaseSettings {
  const q = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const pick = (list: { id: string }[], v: unknown, d: string) => (typeof v === 'string' && list.some((i) => i.id === v) ? v : d);
  return {
    background: pick(BACKGROUNDS, q.background, DEFAULT_SHOWCASE.background),
    light: pick(LIGHTS, q.light, DEFAULT_SHOWCASE.light),
    finish: pick(FINISHES, q.finish, DEFAULT_SHOWCASE.finish),
    grid: q.grid === true,
  };
}

export interface Look {
  /** null = transparent. */
  background: string | null;
  light: LightRig;
  roughness: number;
  metalness: number;
  grid: boolean;
}

/** What editing looks like (the first of each list, grid on). */
export const EDIT_LOOK: Look = { background: BACKGROUNDS[0].color, light: LIGHTS[0], roughness: FINISHES[0].roughness, metalness: FINISHES[0].metalness, grid: true };

export function lookOf(s: ShowcaseSettings | null | undefined): Look {
  if (!s) return EDIT_LOOK;
  const n = normalizeShowcase(s);
  const f = FINISHES.find((i) => i.id === n.finish)!;
  return { background: BACKGROUNDS.find((i) => i.id === n.background)!.color, light: LIGHTS.find((i) => i.id === n.light)!, roughness: f.roughness, metalness: f.metalness, grid: n.grid };
}

/** File name for the picture: the design's name, safe for every OS. */
export function pictureName(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `${clean || '成品'}-成品圖.png`;
}
