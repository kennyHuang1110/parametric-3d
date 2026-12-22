import type { NoteLike } from '@/lib/notes';
import { defineTemplate, p } from '@/lib/template';

/**
 * A weight-plate coaster: a disc with a centre hole, a raised outer rim and
 * hub, and two lines of arc text (along the top and the bottom) in a second
 * colour. Long lines shrink to the arc available.
 */
export default defineTemplate({
  id: 'plate-coaster',
  name: '槓片杯墊',
  description: '槓片造型杯墊：外圈與中心凸起，上下兩段弧形文字另一色，太長的字自動縮小。',
  fonts: ['noto-sans-tc-bold'],
  quick: ['topText', 'bottomText', 'diameter', 'fontSize', 'plateColor', 'textColor'],
  colorPair: ['plateColor', 'textColor'],
  params: {
    topText: p.text({ label: '上方文字', default: 'STRONGER', maxLength: 30, group: '文字' }),
    bottomText: p.text({ label: '下方文字', default: 'EVERY DAY', maxLength: 30, group: '文字' }),
    fontSize: p.number({ label: '字級', unit: 'mm', min: 4, max: 20, step: 0.5, default: 8, group: '文字' }),
    spacing: p.number({ label: '字距', unit: 'mm', min: -1, max: 6, step: 0.1, default: 1, group: '文字' }),
    bold: p.number({ label: '加粗', unit: 'mm', min: -0.5, max: 1.5, step: 0.05, default: 0, group: '文字', help: '筆畫往外長；太粗會把 O、8 的內孔填掉。' }),
    arcSpan: p.number({ label: '弧形最多佔', unit: '°', min: 60, max: 180, step: 5, default: 150, group: '文字', help: '每段文字最多繞這麼多度，超過就縮字距、再縮字級。' }),
    textRaise: p.number({ label: '文字凸起', unit: 'mm', min: 0.4, max: 3, step: 0.2, default: 0.8, group: '文字' }),
    diameter: p.number({ label: '直徑', unit: 'mm', min: 60, max: 160, step: 1, default: 100, group: '杯墊' }),
    thickness: p.number({ label: '厚度', unit: 'mm', min: 2, max: 10, step: 0.2, default: 4, group: '杯墊' }),
    hole: p.number({ label: '中心孔徑', unit: 'mm', min: 0, max: 40, step: 1, default: 12, group: '杯墊', help: '0 = 不開孔。' }),
    rimWidth: p.number({ label: '外圈寬', unit: 'mm', min: 2, max: 15, step: 0.5, default: 5, group: '杯墊' }),
    hubWidth: p.number({ label: '中心圈寬', unit: 'mm', min: 0, max: 20, step: 0.5, default: 6, group: '杯墊', help: '0 = 中心不凸起。' }),
    rimHeight: p.number({ label: '凸起高度', unit: 'mm', min: 0, max: 3, step: 0.2, default: 1, group: '杯墊', help: '外圈和中心圈比底面高出的量；0 = 平的。' }),
    plateColor: p.color({ label: '杯墊顏色', default: '#2b2b2b', group: '顏色' }),
    textColor: p.color({ label: '文字顏色', default: '#e8c27c', group: '顏色' }),
  },

  validate: (v) => {
    const inner = v.hole / 2 + v.hubWidth;
    const textR = v.diameter / 2 - v.rimWidth - v.fontSize / 2 - 1.5;
    if (textR - v.fontSize / 2 - 1 < inner) return '直徑太小：外圈、文字和中心圈擠不下，加大直徑或縮小字級、中心圈';
    return true;
  },

  build: ({ v, M, text }) => {
    const { CrossSection } = M;
    const R = v.diameter / 2;
    const T = v.thickness;
    const ring = (ro: number, ri: number) => (ri > 0 ? CrossSection.circle(ro, 96).subtract(CrossSection.circle(ri, 96)) : CrossSection.circle(ro, 96));

    let plate = ring(R, v.hole / 2).extrude(T);
    if (v.rimHeight > 0) {
      plate = plate.add(ring(R, R - v.rimWidth).extrude(v.rimHeight).translate([0, 0, T]));
      if (v.hubWidth > 0) plate = plate.add(ring(v.hole / 2 + v.hubWidth, v.hole / 2).extrude(v.rimHeight).translate([0, 0, T]));
    }

    // The text's centre line sits just inside the rim.
    const textR = R - v.rimWidth - v.fontSize / 2 - 1.5;
    const maxLen = (textR * Math.PI * v.arcSpan) / 180;
    const notes: NoteLike[] = [];
    const line = (str: string, side: 'top' | 'bottom') =>
      text(str, { size: v.fontSize, spacing: v.spacing, bold: v.bold, arc: { radius: textR, side }, fit: { width: maxLen, minSize: 4, minSpacing: 0 }, notes, field: side === 'top' ? 'topText' : 'bottomText' });
    let glyphs = CrossSection.compose([]);
    if (v.topText.trim()) glyphs = glyphs.add(line(v.topText, 'top'));
    if (v.bottomText.trim()) glyphs = glyphs.add(line(v.bottomText, 'bottom'));

    const parts = [{ name: '杯墊', color: v.plateColor, object: '杯墊', solid: plate }];
    if (!glyphs.isEmpty()) parts.push({ name: '文字', color: v.textColor, object: '杯墊', solid: glyphs.extrude(v.textRaise).translate([0, 0, T]) });
    return { parts, notes };
  },
});
