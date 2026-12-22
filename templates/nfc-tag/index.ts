import { defineTemplate, p, type Part } from '@/lib/template';
import { layoutNote, type NoteLike } from '@/lib/notes';

/**
 * An NFC tag holder: a body with a round pocket for an NFC sticker or coin,
 * and a cap that drops into a recess over it, flush with the top. The cap is
 * the face: it carries the text. Printed as two pieces side by side; glue or
 * press the cap in.
 */
export default defineTemplate({
  id: 'nfc-tag',
  name: 'NFC 吊牌',
  description: 'NFC 貼紙或晶片的吊牌：本體有晶片槽，封蓋嵌入後表面齊平，蓋上可以放字。',
  fonts: ['noto-sans-tc-bold'],
  quick: ['text', 'fontSize', 'shape', 'chipDiameter', 'bodyColor', 'textColor'],
  colorPair: ['bodyColor', 'textColor'],
  params: {
    text: p.text({ label: '蓋上的字', default: 'TAP', maxLength: 12, group: '文字', placeholder: '留空就沒有字' }),
    fontSize: p.number({ label: '字級', unit: 'mm', min: 4, max: 16, step: 0.5, default: 8, group: '文字', help: '太長會自動縮小到封蓋裡。' }),
    bold: p.number({ label: '加粗', unit: 'mm', min: 0, max: 0.6, step: 0.05, default: 0.15, group: '文字' }),
    shape: p.select({ label: '外形', default: 'round', group: '外形', options: [{ value: 'round', label: '圓形' }, { value: 'square', label: '圓角方形' }] }),
    chipDiameter: p.number({ label: '晶片直徑', unit: 'mm', min: 10, max: 50, step: 0.5, default: 25, group: '晶片', help: '常見的 NTAG 圓形貼紙是 25 mm；量一下你手上的。' }),
    chipThickness: p.number({ label: '晶片厚度', unit: 'mm', min: 0.2, max: 4, step: 0.1, default: 0.6, group: '晶片', help: '貼紙約 0.2–0.6 mm，硬幣型約 1 mm。' }),
    clearance: p.number({ label: '配合間隙', unit: 'mm', min: 0.05, max: 0.6, step: 0.05, default: 0.2, group: '晶片', help: '封蓋和凹槽之間每邊留的空隙；太緊壓不進去就調大。' }),
    border: p.number({ label: '外圈寬', unit: 'mm', min: 1.6, max: 8, step: 0.2, default: 3, group: '外形' }),
    floor: p.number({ label: '底厚', unit: 'mm', min: 0.6, max: 3, step: 0.2, default: 1, group: '外形', help: 'NFC 可以隔著塑膠感應，但越薄越好讀。' }),
    capThickness: p.number({ label: '封蓋厚', unit: 'mm', min: 0.6, max: 3, step: 0.2, default: 1, group: '外形' }),
    textRaise: p.number({ label: '文字凸起', unit: 'mm', min: 0.4, max: 2, step: 0.2, default: 0.8, group: '文字' }),
    hole: p.number({ label: '吊環孔徑', unit: 'mm', min: 0, max: 8, step: 0.5, default: 4.5, group: '外形', help: '0 = 不要吊環。' }),
    bodyColor: p.color({ label: '本體與封蓋顏色', default: '#1f2f4a', group: '顏色' }),
    textColor: p.color({ label: '文字顏色', default: '#f2efe6', group: '顏色' }),
  },

  build: ({ v, M, text }) => {
    const { CrossSection } = M;
    // The cap sits on a ledge 1.2 mm wider than the chip pocket all round.
    const pocketR = v.chipDiameter / 2 + 0.4;
    const recessR = pocketR + 1.2;
    const outerR = recessR + v.border;
    const H = v.floor + v.chipThickness + 0.2 + v.capThickness;
    const outline0 = v.shape === 'square' ? CrossSection.square([2 * outerR - 8, 2 * outerR - 8], true).offset(4, 'Round') : CrossSection.circle(outerR, 128);
    let outline = outline0;
    if (v.hole > 0) {
      const ro = v.hole / 2 + 2;
      const cy = outerR + v.hole / 2 - 0.5;
      outline = outline.add(CrossSection.hull([CrossSection.circle(ro, 48).translate([0, cy]), CrossSection.circle(ro, 48).translate([0, outerR - ro])])).subtract(CrossSection.circle(v.hole / 2, 48).translate([0, cy]));
    }
    const body = outline
      .extrude(H)
      .subtract(CrossSection.circle(recessR, 128).extrude(v.capThickness + 1).translate([0, 0, H - v.capThickness]))
      .subtract(CrossSection.circle(pocketR, 128).extrude(H).translate([0, 0, v.floor]));

    const capR = recessR - v.clearance;
    const notes: NoteLike[] = [];
    // Beside the body, face up.
    const dx = 2 * outerR + 8;
    const parts: Part[] = [
      { name: '本體', color: v.bodyColor, object: '本體', solid: body },
      { name: '封蓋', color: v.bodyColor, object: '封蓋', solid: CrossSection.circle(capR, 128).extrude(v.capThickness).translate([dx, 0, 0]) },
    ];
    if (v.text.trim()) {
      const label = text(v.text, { size: v.fontSize, bold: v.bold, fit: { width: capR * 1.6, minSize: 3.5 }, notes, field: 'text' });
      if (!label.isEmpty()) {
        const b = label.bounds();
        const glyphs = label.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]);
        const n = layoutNote(glyphs.subtract(CrossSection.circle(capR, 96)).area(), glyphs.subtract(CrossSection.circle(capR - 0.8, 96)).area(), 'text', '文字', '縮小字級或縮短文字');
        if (n) notes.push(n);
        parts.push({ name: '文字', color: v.textColor, object: '封蓋', solid: glyphs.extrude(v.textRaise).translate([dx, 0, v.capThickness]) });
      }
    }
    notes.push({ code: 'nfc.fit', level: 'info', text: `晶片槽 Ø${(2 * pocketR).toFixed(1)} × 深 ${(v.chipThickness + 0.2).toFixed(1)} mm；封蓋 Ø${(2 * capR).toFixed(1)} mm 嵌入後和表面齊平（可點膠固定）` });
    return { parts, notes };
  },
});
