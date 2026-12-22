import { layoutNote, type NoteLike } from '@/lib/notes';
import { defineTemplate, p, type Part } from '@/lib/template';

/**
 * A leaf-shaped key ring: the leaf lies along X with the stem (and the ring)
 * on the left, raised veins and a name in a second colour. The veins make
 * room for the name.
 */
export default defineTemplate({
  id: 'leaf-keyring',
  name: '森林葉子鑰匙圈',
  description: '葉子造型鑰匙圈：葉脈和名字凸起另一色，葉脈會自動讓開名字。',
  fonts: ['noto-sans-tc-bold'],
  quick: ['text', 'fontSize', 'length', 'veins', 'leafColor', 'accentColor'],
  colorPair: ['leafColor', 'accentColor'],
  params: {
    text: p.text({ label: '名字', default: 'FOREST', maxLength: 16, group: '文字', placeholder: '留空就只有葉脈' }),
    fontSize: p.number({ label: '字級', unit: 'mm', min: 4, max: 16, step: 0.5, default: 8, group: '文字', help: '太長的名字會自動縮小到葉子裡。' }),
    bold: p.number({ label: '加粗', unit: 'mm', min: 0, max: 0.6, step: 0.05, default: 0.2, group: '文字', help: '小字的筆畫太細印不出來時加粗。' }),
    length: p.number({ label: '葉子長度', unit: 'mm', min: 40, max: 120, step: 1, default: 70, group: '葉子' }),
    widthRatio: p.number({ label: '胖瘦', unit: '%', min: 35, max: 75, step: 1, default: 50, group: '葉子', help: '寬度佔長度的比例。' }),
    veins: p.boolean({ label: '葉脈', default: true, group: '葉子' }),
    veinWidth: p.number({ label: '葉脈寬', unit: 'mm', min: 0.6, max: 2, step: 0.1, default: 1, group: '葉子', visibleIf: (v) => v.veins === true }),
    thickness: p.number({ label: '葉片厚', unit: 'mm', min: 1.2, max: 6, step: 0.2, default: 2.4, group: '葉子' }),
    raise: p.number({ label: '凸起高度', unit: 'mm', min: 0.4, max: 2, step: 0.2, default: 1, group: '葉子' }),
    hole: p.number({ label: '吊環孔徑', unit: 'mm', min: 0, max: 8, step: 0.5, default: 4.5, group: '葉子', help: '0 = 不要吊環。' }),
    leafColor: p.color({ label: '葉片顏色', default: '#1f3a2a', group: '顏色' }),
    accentColor: p.color({ label: '葉脈與名字顏色', default: '#e6cba0', group: '顏色' }),
  },

  build: ({ v, M, text }) => {
    const { CrossSection } = M;
    const L = v.length, W = (L * v.widthRatio) / 100;
    // Half width along the leaf: pointed at both ends, widest a little toward the stem.
    const half = (t: number) => (W / 2) * Math.pow(Math.max(0, Math.cos((t * Math.PI) / 2)), 0.8) * (1 - 0.22 * t) / 1.04;
    const N = 48;
    const up: [number, number][] = [], down: [number, number][] = [];
    for (let i = 0; i <= N; i++) {
      const t = -1 + (2 * i) / N;
      up.push([(t * L) / 2, half(t)]);
      if (i > 0 && i < N) down.unshift([(t * L) / 2, -half(t)]);
    }
    // Counter-clockwise: along the bottom left to right, back along the top.
    const leaf = CrossSection.ofPolygons([[...down.reverse(), ...up.reverse()]], 'NonZero');

    let outline = leaf;
    if (v.hole > 0) {
      const ro = v.hole / 2 + 1.8;
      const lug = CrossSection.circle(ro, 48).translate([-L / 2 - v.hole / 2, 0]);
      // The stem: from the ring into the leaf.
      const neck = CrossSection.circle(Math.min(ro, 2.2), 24).translate([-L / 2 + 5, 0]);
      outline = outline.add(CrossSection.hull([lug, neck])).subtract(CrossSection.circle(v.hole / 2, 48).translate([-L / 2 - v.hole / 2, 0]));
    }

    const notes: NoteLike[] = [];
    const inner = leaf.offset(-1.6, 'Round');
    let glyphs = CrossSection.compose([]);
    if (v.text.trim()) {
      const label = text(v.text, { size: v.fontSize, bold: v.bold, fit: { width: L * 0.56, minSize: 4 }, notes, field: 'text' });
      if (!label.isEmpty()) {
        const b = label.bounds();
        // On the wide part of the leaf, a little toward the stem.
        glyphs = label.translate([-(b.min[0] + b.max[0]) / 2 - L * 0.06, -(b.min[1] + b.max[1]) / 2]);
        const n = layoutNote(glyphs.subtract(leaf).area(), glyphs.subtract(inner).area(), 'text', '名字', '縮小字級，或把葉子加長、加胖');
        if (n) notes.push(n);
      }
    }

    let veins = CrossSection.compose([]);
    if (v.veins) {
      const vw = v.veinWidth;
      const bars = [CrossSection.square([L - 9, vw], false).translate([-L / 2 + 4, -vw / 2])];
      for (const t of [-0.62, -0.38, -0.14, 0.1, 0.34, 0.56]) {
        const len = half(t) * 1.25;
        for (const s of [1, -1]) bars.push(CrossSection.square([len, vw], false).translate([0, -vw / 2]).rotate(s * 52).translate([(t * L) / 2, 0]));
      }
      veins = CrossSection.compose(bars).intersect(inner);
      if (!glyphs.isEmpty()) {
        const b = glyphs.bounds();
        const halo = CrossSection.square([b.max[0] - b.min[0], b.max[1] - b.min[1]], false).translate([b.min[0], b.min[1]]).offset(1.6, 'Round');
        veins = veins.subtract(halo);
      }
      // Drop the slivers left where a vein is cut by the leaf edge or the name's clearing.
      const open = Math.min(0.38, vw / 2 - 0.06);
      veins = veins.offset(-open, 'Round').offset(open, 'Round');
    }

    const T = v.thickness;
    const parts: Part[] = [{ name: '葉片', color: v.leafColor, object: '葉子', solid: outline.extrude(T) }];
    if (!veins.isEmpty()) parts.push({ name: '葉脈', color: v.accentColor, object: '葉子', solid: veins.extrude(v.raise).translate([0, 0, T]) });
    if (!glyphs.isEmpty()) parts.push({ name: '文字', color: v.accentColor, object: '葉子', solid: glyphs.extrude(v.raise).translate([0, 0, T]) });
    return { parts, notes };
  },
});
