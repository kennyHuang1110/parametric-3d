/** Fonts served from public/fonts. The first one is the default for text(). */
export const FONTS = [
  { id: 'noto-sans-tc-bold', label: 'Noto Sans TC 粗體', url: '/fonts/NotoSansTC-Bold.otf' },
] as const;

export const DEFAULT_FONT = FONTS[0].id;
