import { layoutNote, type NoteLike } from '@/lib/notes';
import { defineTemplate, p, type Part } from '@/lib/template';

/**
 * A team souvenir: a jersey-shaped tag with a name and a back number, trim on
 * the collar and sleeves, and a ring tab at the collar. One CSV row per
 * player (name, number) makes a whole team.
 */
export default defineTemplate({
  id: 'team-jersey',
  name: '球隊紀念品（球衣吊牌）',
  description: '球衣造型吊牌：名字加背號，領口和袖口滾邊另一色。用批次匯出一次做整隊。',
  fonts: ['noto-sans-tc-bold'],
  quick: ['player', 'number', 'width', 'trim', 'jerseyColor', 'textColor'],
  colorPair: ['jerseyColor', 'textColor'],
  params: {
    // Not `name`: that is the file-name column of a batch CSV.
    player: p.text({ label: '名字', default: 'AMY', maxLength: 14, group: '文字' }),
    number: p.text({ label: '背號', default: '7', maxLength: 3, group: '文字' }),
    nameSize: p.number({ label: '名字字級', unit: 'mm', min: 3.5, max: 12, step: 0.5, default: 6.5, group: '文字', help: '太長會自動縮小。' }),
    bold: p.number({ label: '加粗', unit: 'mm', min: 0, max: 0.6, step: 0.05, default: 0.2, group: '文字', help: '小字的筆畫太細印不出來時加粗。' }),
    numberSize: p.number({ label: '背號字級', unit: 'mm', min: 8, max: 40, step: 0.5, default: 19, group: '文字' }),
    width: p.number({ label: '衣身寬', unit: 'mm', min: 30, max: 90, step: 1, default: 44, group: '球衣', help: '不含袖子；整體寬約 1.5 倍。' }),
    trim: p.boolean({ label: '領口與袖口滾邊', default: true, group: '球衣' }),
    thickness: p.number({ label: '厚度', unit: 'mm', min: 1.2, max: 6, step: 0.2, default: 2.4, group: '球衣' }),
    raise: p.number({ label: '凸起高度', unit: 'mm', min: 0.4, max: 2, step: 0.2, default: 1, group: '球衣' }),
    hole: p.number({ label: '吊環孔徑', unit: 'mm', min: 0, max: 8, step: 0.5, default: 4.5, group: '球衣', help: '0 = 不要吊環。' }),
    jerseyColor: p.color({ label: '球衣顏色', default: '#1f2f4a', group: '顏色' }),
    textColor: p.color({ label: '文字與滾邊顏色', default: '#f2efe6', group: '顏色' }),
  },

  build: ({ v, M, text }) => {
    const { CrossSection } = M;
    const W = v.width, H = W * 1.22;
    const top = H / 2, hem = -H / 2;
    // Right half, from the collar round to the hem; mirrored for the left.
    const right: [number, number][] = [
      [0.2 * W, top],
      [0.76 * W, top - 0.15 * W],
      [0.68 * W, top - 0.43 * W],
      [0.5 * W, top - 0.33 * W],
      [0.5 * W, hem],
    ];
    const poly: [number, number][] = [...right.map(([x, y]) => [x, y] as [number, number]).reverse(), ...right.map(([x, y]) => [-x, y] as [number, number])];
    const collarR = 0.2 * W;
    const collarC: [number, number] = [0, top + 0.06 * W];
    // Convex corners rounded, the neck scooped out.
    const body = CrossSection.ofPolygons([poly], 'NonZero').offset(-1.2, 'Round').offset(1.2, 'Round').subtract(CrossSection.circle(collarR, 64).translate(collarC));

    let outline = body;
    if (v.hole > 0) {
      // A tab bridging the neck, with the ring hole in it.
      const ro = v.hole / 2 + 1.8;
      const cy = top - 0.02 * W;
      const tab = CrossSection.hull([CrossSection.circle(ro, 48).translate([0, cy]), CrossSection.square([collarR * 2 + 2, 2], true).translate([0, top - collarR * 0.75])]);
      outline = outline.add(tab).subtract(CrossSection.circle(v.hole / 2, 48).translate([0, cy]));
    }

    const notes: NoteLike[] = [];
    const T = v.thickness;
    const parts: Part[] = [{ name: '球衣', color: v.jerseyColor, object: '球衣', solid: outline.extrude(T) }];

    let deco = CrossSection.compose([]);
    if (v.trim) {
      const band = 1.8;
      // Collar: a band round the neck scoop. Sleeves: a band along each sleeve end.
      const collar = CrossSection.circle(collarR + band, 64).translate(collarC).intersect(body);
      const a = right[1], b = right[2];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      const nx = dy / len, ny = -dx / len; // pointing in, toward the body
      const sleeve = CrossSection.ofPolygons([[[a[0] + 2 * dx, a[1] + 2 * dy], [a[0] - dx, a[1] - dy], [a[0] - dx + nx * band, a[1] - dy + ny * band], [a[0] + 2 * dx + nx * band, a[1] + 2 * dy + ny * band]]], 'NonZero');
      deco = collar.add(sleeve.intersect(body)).add(sleeve.mirror([1, 0]).intersect(body));
      if (v.hole > 0) deco = deco.subtract(CrossSection.circle(v.hole / 2 + 1.8 + 0.4, 48).translate([0, top - 0.02 * W]));
    }

    let glyphs = CrossSection.compose([]);
    let y = collarC[1] - collarR - (v.trim ? 1.6 : 0) - 1.6;
    if (v.player.trim()) {
      const n = text(v.player, { size: v.nameSize, bold: v.bold, fit: { width: W * 0.84, minSize: 3 }, notes, field: 'player' });
      if (!n.isEmpty()) {
        const nb = n.bounds();
        glyphs = glyphs.add(n.translate([-(nb.min[0] + nb.max[0]) / 2, y - nb.max[1]]));
        y -= nb.max[1] - nb.min[1] + 2;
      }
    }
    if (v.number.trim()) {
      const n = text(v.number, { size: v.numberSize, fit: { width: W * 0.8, minSize: 6 }, notes, field: 'number' });
      if (!n.isEmpty()) {
        const nb = n.bounds();
        const h = nb.max[1] - nb.min[1];
        // Centred in what is left of the body.
        const mid = Math.min(y - h / 2, (y + hem + 2) / 2);
        glyphs = glyphs.add(n.translate([-(nb.min[0] + nb.max[0]) / 2, mid - (nb.min[1] + nb.max[1]) / 2]));
        if (mid - h / 2 < hem + 1.5) notes.push({ code: 'layout.margin', level: 'warn', field: 'number', text: '背號太靠近下擺：縮小背號字級，或把球衣加寬' });
      }
    }
    if (!glyphs.isEmpty()) {
      // Beyond the jersey itself is one thing; inside it but within 0.8 mm of the edge another.
      const n = layoutNote(glyphs.subtract(body).area(), glyphs.subtract(body.offset(-0.8, 'Round')).area(), 'player', '文字', '縮小字級，或把球衣加寬');
      if (n) notes.push(n);
    }
    if (!deco.isEmpty() && !glyphs.isEmpty()) deco = deco.subtract(glyphs.offset(0.6, 'Round'));

    if (!deco.isEmpty()) parts.push({ name: '滾邊', color: v.textColor, object: '球衣', solid: deco.extrude(v.raise).translate([0, 0, T]) });
    if (!glyphs.isEmpty()) parts.push({ name: '文字', color: v.textColor, object: '球衣', solid: glyphs.extrude(v.raise).translate([0, 0, T]) });
    return { parts, notes };
  },
});
