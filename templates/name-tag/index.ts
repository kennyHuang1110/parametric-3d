import { defineTemplate, p } from '@/lib/template';

export default defineTemplate({
  id: 'name-tag',
  name: '名牌 / 鑰匙圈',
  description: '中英文字名牌，可做凸字、刻字或雙色嵌入，匯出 3MF 多色列印。',
  fonts: ['noto-sans-tc-bold'],
  quick: ['text', 'fontSize', 'style', 'plateColor', 'textColor', 'hole'],
  colorPair: ['plateColor', 'textColor'],
  params: {
    text: p.text({ label: '文字', default: '你好 Hello', maxLength: 24, group: '文字' }),
    fontSize: p.number({ label: '字級', unit: 'mm', min: 5, max: 40, step: 0.5, default: 12, group: '文字' }),
    spacing: p.number({ label: '字距', unit: 'mm', min: -1, max: 5, step: 0.1, default: 0, group: '文字' }),
    style: p.select({
      label: '文字效果',
      options: [
        { value: 'raised', label: '凸字（疊在底板上）' },
        { value: 'inlay', label: '嵌入（表面平整，多色）' },
        { value: 'engrave', label: '刻字（單色）' },
      ],
      default: 'raised',
      group: '文字',
    }),
    textDepth: p.number({
      label: '文字厚度', unit: 'mm', min: 0.2, max: 3, step: 0.1, default: 0.8, group: '文字',
      help: '凸字的高度，或嵌入／刻字的深度。建議是層高的倍數。',
    }),
    thickness: p.number({ label: '底板厚', unit: 'mm', min: 1, max: 8, step: 0.2, default: 2.4, group: '底板' }),
    padding: p.number({ label: '邊距', unit: 'mm', min: 1, max: 15, step: 0.5, default: 4, group: '底板' }),
    radius: p.number({ label: '圓角', unit: 'mm', min: 0, max: 15, step: 0.5, default: 3, group: '底板' }),
    hole: p.boolean({ label: '鑰匙圈孔', default: true, group: '底板' }),
    holeDiameter: p.number({
      label: '孔徑', unit: 'mm', min: 2, max: 10, step: 0.5, default: 4.5, group: '底板',
      visibleIf: (v) => v.hole === true,
    }),
    plateColor: p.color({ label: '底板顏色', default: '#2f3b52', group: '顏色' }),
    textColor: p.color({
      label: '文字顏色', default: '#f2f2f2', group: '顏色',
      visibleIf: (v) => v.style !== 'engrave',
    }),
  },

  validate: (v) => {
    if (v.style !== 'raised' && v.textDepth >= v.thickness - 0.4) {
      return '嵌入／刻字深度要比底板薄至少 0.4 mm';
    }
    return true;
  },

  build: ({ v, M, text }) => {
    const { CrossSection } = M;
    const rect = (w: number, d: number, r: number) => {
      const rr = Math.max(0, Math.min(r, w / 2 - 0.01, d / 2 - 0.01));
      return rr > 0
        ? CrossSection.square([w - 2 * rr, d - 2 * rr], true).offset(rr, 'Round')
        : CrossSection.square([w, d], true);
    };

    const label = text(v.text, { size: v.fontSize, spacing: v.spacing });
    const hasText = !label.isEmpty();
    const b = hasText ? label.bounds() : { min: [-15, -5], max: [15, 5] };
    // Centre the plate on the actual ink, not the em box.
    const cx = (b.min[0] + b.max[0]) / 2;
    const cy = (b.min[1] + b.max[1]) / 2;
    const glyphs = label.translate([-cx, -cy]);

    const holeWall = 1.6;
    const holeExtra = v.hole ? v.holeDiameter + holeWall * 2 : 0;
    const w = b.max[0] - b.min[0] + 2 * v.padding;
    const d = Math.max(b.max[1] - b.min[1] + 2 * v.padding, v.hole ? v.holeDiameter + 2 * holeWall + 2 : 0);

    // Plate grows to the left to make room for the hole.
    let outline = rect(w + holeExtra, d, v.radius).translate([-holeExtra / 2, 0]);
    if (v.hole) {
      const hx = -w / 2 - holeExtra / 2;
      outline = outline.subtract(CrossSection.circle(v.holeDiameter / 2, 48).translate([hx, 0]));
    }

    const T = v.thickness;
    let plate = outline.extrude(T);
    const parts = [];

    if (hasText && v.style === 'raised') {
      parts.push({ name: '底板', color: v.plateColor, object: '名牌', solid: plate });
      parts.push({
        name: '文字', color: v.textColor, object: '名牌',
        solid: glyphs.extrude(v.textDepth).translate([0, 0, T]),
      });
    } else if (hasText && v.style === 'inlay') {
      const ink = glyphs.extrude(v.textDepth).translate([0, 0, T - v.textDepth]);
      parts.push({ name: '底板', color: v.plateColor, object: '名牌', solid: plate.subtract(ink) });
      parts.push({ name: '文字', color: v.textColor, object: '名牌', solid: ink });
    } else {
      if (hasText) plate = plate.subtract(glyphs.extrude(v.textDepth).translate([0, 0, T - v.textDepth]));
      parts.push({ name: '底板', color: v.plateColor, object: '名牌', solid: plate });
    }

    return { parts };
  },
});
