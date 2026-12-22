import { layoutNote, type NoteLike } from '@/lib/notes';
import { defineTemplate, p, type Part } from '@/lib/template';

/**
 * A medal: a disc with a raised rim, the event along the top, a rank (or any
 * short text) in the middle, the date along the bottom, and a slot for the
 * ribbon. Long lines shrink to the arc available.
 */
export default defineTemplate({
  id: 'sports-medal',
  name: '運動獎牌',
  description: '圓形獎牌：上方弧形寫比賽名稱、中間大字寫名次、下方弧形寫日期，上面有掛帶孔。',
  fonts: ['noto-sans-tc-bold'],
  quick: ['topText', 'centerText', 'bottomText', 'diameter', 'medalColor', 'textColor'],
  colorPair: ['medalColor', 'textColor'],
  params: {
    topText: p.text({ label: '上方文字（比賽）', default: 'CITY MARATHON', maxLength: 30, group: '文字' }),
    centerText: p.text({ label: '中間文字（名次）', default: '1', maxLength: 6, group: '文字' }),
    bottomText: p.text({ label: '下方文字（日期）', default: '2026.12.20', maxLength: 30, group: '文字' }),
    fontSize: p.number({ label: '弧形字級', unit: 'mm', min: 3.5, max: 12, step: 0.5, default: 5.5, group: '文字' }),
    bold: p.number({ label: '加粗', unit: 'mm', min: 0, max: 0.6, step: 0.05, default: 0.2, group: '文字', help: '小字的筆畫太細印不出來時加粗。' }),
    centerSize: p.number({ label: '中間字級', unit: 'mm', min: 6, max: 50, step: 0.5, default: 24, group: '文字', help: '太寬會自動縮小。' }),
    textRaise: p.number({ label: '文字凸起', unit: 'mm', min: 0.4, max: 2, step: 0.2, default: 1, group: '文字' }),
    diameter: p.number({ label: '直徑', unit: 'mm', min: 40, max: 100, step: 1, default: 60, group: '獎牌' }),
    thickness: p.number({ label: '厚度', unit: 'mm', min: 2, max: 8, step: 0.2, default: 3, group: '獎牌' }),
    rimWidth: p.number({ label: '外圈寬', unit: 'mm', min: 1.5, max: 8, step: 0.5, default: 3, group: '獎牌' }),
    rimHeight: p.number({ label: '外圈凸起', unit: 'mm', min: 0, max: 2, step: 0.2, default: 1, group: '獎牌', help: '0 = 平的。' }),
    ring: p.boolean({ label: '內圈線', default: true, group: '獎牌', help: '弧形文字和中間文字之間的一圈細線。' }),
    slot: p.boolean({ label: '掛帶孔', default: true, group: '獎牌' }),
    slotWidth: p.number({ label: '掛帶寬', unit: 'mm', min: 8, max: 40, step: 1, default: 20, group: '獎牌', visibleIf: (v) => v.slot === true, help: '緞帶的寬度；孔會多留 2 mm。' }),
    medalColor: p.color({ label: '獎牌顏色', default: '#d4a93a', group: '顏色' }),
    textColor: p.color({ label: '文字顏色', default: '#3b4048', group: '顏色' }),
  },

  validate: (v) => {
    const inner = v.diameter / 2 - v.rimWidth - v.fontSize - 3;
    if (inner < 8) return '直徑太小：外圈和弧形文字之後中間沒有位置，加大直徑或縮小字級';
    if (v.slot && v.slotWidth + 2 > v.diameter * 0.8) return '掛帶比獎牌還寬：縮小掛帶寬或加大直徑';
    return true;
  },

  build: ({ v, M, text }) => {
    const { CrossSection } = M;
    const R = v.diameter / 2, T = v.thickness;
    const ring = (ro: number, ri: number) => CrossSection.circle(ro, 128).subtract(CrossSection.circle(ri, 128));

    let outline = CrossSection.circle(R, 128);
    if (v.slot) {
      // A tab on top with a slot for the ribbon: 3 mm of material round the slot.
      const sw = v.slotWidth + 2, sh = 3.2, wall = 3;
      const cy = R + sh / 2 + 0.5;
      const tab = CrossSection.square([sw + 2 * wall - 2 * 2.5, sh + 2 * wall - 2 * 2.5], true).offset(2.5, 'Round').translate([0, cy]);
      // Down into the disc so the join is as wide as the tab.
      const root = CrossSection.square([sw + 2 * wall, R * 0.5], true).translate([0, cy - R * 0.25]);
      outline = outline.add(tab).add(root.intersect(CrossSection.circle(R + sh + wall, 128)).subtract(CrossSection.square([sw + 2 * wall + 2, sh + wall + 2], false).translate([-(sw + 2 * wall + 2) / 2, cy])));
      outline = outline.subtract(CrossSection.square([sw - 2 * 1.4, sh - 2 * 1.4], true).offset(1.4, 'Round').translate([0, cy]));
    }
    let medal = outline.extrude(T);
    if (v.rimHeight > 0) medal = medal.add(ring(R, R - v.rimWidth).extrude(v.rimHeight).translate([0, 0, T]));

    const notes: NoteLike[] = [];
    const textR = R - v.rimWidth - v.fontSize / 2 - 1.4;
    const maxLen = (textR * Math.PI * 150) / 180;
    const arc = (str: string, side: 'top' | 'bottom') => text(str, { size: v.fontSize, spacing: 0.8, bold: v.bold, arc: { radius: textR, side }, fit: { width: maxLen, minSize: 3, minSpacing: 0 }, notes, field: side === 'top' ? 'topText' : 'bottomText' });
    let glyphs = CrossSection.compose([]);
    if (v.topText.trim()) glyphs = glyphs.add(arc(v.topText, 'top'));
    if (v.bottomText.trim()) glyphs = glyphs.add(arc(v.bottomText, 'bottom'));
    const innerR = textR - v.fontSize / 2 - 1.4;
    if (v.ring) glyphs = glyphs.add(ring(innerR, innerR - 1));
    if (v.centerText.trim()) {
      const room = innerR - (v.ring ? 1 : 0) - 1.5;
      const c = text(v.centerText, { size: v.centerSize, fit: { width: room * 1.7, minSize: 5 }, notes, field: 'centerText' });
      if (!c.isEmpty()) {
        const b = c.bounds();
        const placed = c.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]);
        const n = layoutNote(placed.subtract(CrossSection.circle(R - v.rimWidth, 96)).area(), placed.subtract(CrossSection.circle(room, 96)).area(), 'centerText', '中間文字', '縮小中間字級，或把獎牌加大');
        if (n) notes.push(n);
        glyphs = glyphs.add(placed);
      }
    }

    const parts: Part[] = [{ name: '獎牌', color: v.medalColor, object: '獎牌', solid: medal }];
    if (!glyphs.isEmpty()) parts.push({ name: '文字', color: v.textColor, object: '獎牌', solid: glyphs.extrude(v.textRaise).translate([0, 0, T]) });
    return { parts, notes };
  },
});
