/** Fonts served from public/fonts. The first one is the default for text(). */
export const FONTS = [
  { id: 'noto-sans-tc-bold', label: 'Noto Sans TC 粗體', url: '/fonts/NotoSansTC-Bold.otf' },
] as const;

export const DEFAULT_FONT = FONTS[0].id;

/** Font files a text body can import (kept in this browser's IndexedDB like model files). */
export const FONT_EXTENSIONS = ['.ttf', '.otf'];
export const MAX_FONT_BYTES = 40 * 1024 * 1024;

/** An imported font's value: `font:<sha256>/<file name>`. */
export function parseFontValue(s: unknown): { hash: string; name: string } | null {
  if (typeof s !== 'string') return null;
  const m = /^font:([0-9a-f]{64})\/(.{1,200})$/.exec(s);
  return m ? { hash: m[1], name: m[2] } : null;
}

/** Display name of a font id or imported-font value. */
export function fontLabel(id: string | undefined): string {
  const builtIn = FONTS.find((f) => f.id === id);
  if (builtIn) return builtIn.label;
  const ref = parseFontValue(id);
  return ref ? ref.name : FONTS[0].label;
}

/** A font id is either built in or an imported-font value. */
export function isFontId(id: unknown): id is string {
  return typeof id === 'string' && (FONTS.some((f) => f.id === id) || !!parseFontValue(id));
}
