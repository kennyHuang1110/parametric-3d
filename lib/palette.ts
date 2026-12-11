import type { ColorParam, SelectParam } from './template';

/*
 * Shared colour sets for the office templates (desk calendar, phone stand,
 * desk nameplate), so a set printed from all three matches. Three roles:
 *   body   the main structure (stand, base, holder)
 *   accent the pieces that move or stand out (cubes, month bars, name plate);
 *          also text sitting on the body colour
 *   ink    text sitting on the accent colour
 * Three colours fit the AMS Lite's four slots with one to spare.
 */
export const PALETTES: Record<string, { label: string; body: string; accent: string; ink: string }> = {
  graphite: { label: '石墨（深灰＋白＋橘）', body: '#3b4048', accent: '#f5f5f5', ink: '#e67e22' },
  nordic: { label: '北歐（木色＋米白＋深灰）', body: '#c8a27a', accent: '#f2ede4', ink: '#2f3437' },
  navy: { label: '海軍（深藍＋白）', body: '#1f3a5f', accent: '#f5f5f5', ink: '#1f3a5f' },
  mint: { label: '薄荷（薄荷綠＋白＋深灰）', body: '#7fc8b0', accent: '#fafafa', ink: '#33403d' },
  xmas: { label: '聖誕（紅＋白＋綠）', body: '#c0392b', accent: '#f5f5f5', ink: '#1e8449' },
};

const custom = (v: Record<string, unknown>) => v.palette === 'custom';

/** Spread into a template's params. */
export const paletteParams = {
  palette: {
    type: 'select',
    label: '配色',
    group: '顏色',
    default: 'graphite',
    help: '辦公室三件組（萬年曆、手機架、桌上名牌）用同一組配色就會搭在一起。',
    options: [
      ...Object.entries(PALETTES).map(([value, p]) => ({ value, label: p.label })),
      { value: 'custom', label: '自訂' },
    ],
  } as SelectParam,
  bodyColor: { type: 'color', label: '主體', default: PALETTES.graphite.body, group: '顏色', visibleIf: custom } as ColorParam,
  accentColor: { type: 'color', label: '點綴色', default: PALETTES.graphite.accent, group: '顏色', visibleIf: custom } as ColorParam,
  inkColor: { type: 'color', label: '文字', default: PALETTES.graphite.ink, group: '顏色', visibleIf: custom } as ColorParam,
};

export function resolvePalette(v: { palette: string; bodyColor: string; accentColor: string; inkColor: string }) {
  const p = PALETTES[v.palette];
  return p ? { body: p.body, accent: p.accent, ink: p.ink } : { body: v.bodyColor, accent: v.accentColor, ink: v.inkColor };
}
