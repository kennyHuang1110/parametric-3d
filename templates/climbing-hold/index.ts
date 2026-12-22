import { layoutNote, type NoteLike } from '@/lib/notes';
import { defineTemplate, p, type Part } from '@/lib/template';

/** Small seeded generator: the same shape number always gives the same hold. */
function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A climbing-hold key ring: an irregular rounded blob (each shape number is a
 * different hold) built up in terraces like a hold's volume, a bolt hole that
 * doubles as the ring hole, and a short text on the top terrace.
 */
export default defineTemplate({
  id: 'climbing-hold',
  name: '攀岩岩點鑰匙圈',
  description: '岩點造型鑰匙圈：每個形狀編號是不同的岩點，一層層疊出立體感，螺絲孔就是吊環孔，頂面可以放字。',
  fonts: ['noto-sans-tc-bold'],
  quick: ['text', 'fontSize', 'seed', 'size', 'holdColor', 'textColor'],
  colorPair: ['holdColor', 'textColor'],
  params: {
    text: p.text({ label: '文字', default: 'SEND', maxLength: 12, group: '文字', placeholder: '留空就沒有字' }),
    fontSize: p.number({ label: '字級', unit: 'mm', min: 4, max: 14, step: 0.5, default: 7, group: '文字', help: '太長會自動縮小到最上層裡。' }),
    bold: p.number({ label: '加粗', unit: 'mm', min: 0, max: 0.6, step: 0.05, default: 0.2, group: '文字', help: '小字的筆畫太細印不出來時加粗。' }),
    seed: p.integer({ label: '形狀編號', min: 1, max: 999, default: 7, group: '岩點', help: '每個編號是不同的岩點形狀。' }),
    size: p.number({ label: '大小', unit: 'mm', min: 30, max: 90, step: 1, default: 50, group: '岩點', help: '最長的方向。' }),
    bumpy: p.number({ label: '不規則程度', unit: '%', min: 0, max: 30, step: 1, default: 18, group: '岩點', help: '0 = 圓的。' }),
    layers: p.integer({ label: '立體層數', min: 1, max: 5, default: 3, group: '岩點', help: '1 = 平的一片。' }),
    layerHeight: p.number({ label: '每層高', unit: 'mm', min: 0.6, max: 3, step: 0.2, default: 1.2, group: '岩點', visibleIf: (v) => Number(v.layers) > 1 }),
    step: p.number({ label: '每層內縮', unit: 'mm', min: 1, max: 6, step: 0.2, default: 2.4, group: '岩點', visibleIf: (v) => Number(v.layers) > 1 }),
    thickness: p.number({ label: '底層厚', unit: 'mm', min: 1.2, max: 6, step: 0.2, default: 2.4, group: '岩點' }),
    hole: p.number({ label: '螺絲孔（吊環孔）', unit: 'mm', min: 0, max: 8, step: 0.5, default: 5, group: '岩點', help: '0 = 不開孔。' }),
    textRaise: p.number({ label: '文字凸起', unit: 'mm', min: 0.4, max: 2, step: 0.2, default: 1, group: '文字' }),
    holdColor: p.color({ label: '岩點顏色', default: '#e67e22', group: '顏色' }),
    textColor: p.color({ label: '文字顏色', default: '#1a1a1a', group: '顏色' }),
  },

  build: ({ v, M, text }) => {
    const { CrossSection } = M;
    const rand = rng(v.seed);
    const waves = [2, 3, 4, 5].map((k) => ({ k, a: (0.5 + 0.5 * rand()) / (k - 0.6), ph: rand() * Math.PI * 2 }));
    const norm = waves.reduce((s, w) => s + w.a, 0);
    const b = v.bumpy / 100;
    const pts: [number, number][] = [];
    for (let i = 0; i < 120; i++) {
      const th = (i / 120) * Math.PI * 2;
      const r = 1 + (b * 2.2 * waves.reduce((s, w) => s + w.a * Math.cos(w.k * th + w.ph), 0)) / norm;
      pts.push([r * Math.cos(th), r * Math.sin(th)]);
    }
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const w0 = Math.max(...xs) - Math.min(...xs), h0 = Math.max(...ys) - Math.min(...ys);
    const k = v.size / Math.max(w0, h0);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    // Rounded both ways so no layer has a sharp dent or tip.
    const outline = CrossSection.ofPolygons([pts.map(([x, y]) => [(x - cx) * k, (y - cy) * k] as [number, number])], 'NonZero')
      .offset(-1.5, 'Round')
      .offset(3, 'Round')
      .offset(-1.5, 'Round');

    const notes: NoteLike[] = [];
    const T = v.thickness;
    let solid = outline.extrude(T);
    let top = outline, topZ = T, made = 1;
    for (let i = 1; i < v.layers; i++) {
      const sec = outline.offset(-v.step * i, 'Round');
      if (sec.isEmpty() || sec.area() < 60) break;
      solid = solid.add(sec.extrude(v.layerHeight).translate([0, 0, topZ]));
      top = sec;
      topZ += v.layerHeight;
      made++;
    }
    if (made < v.layers) notes.push({ code: 'hold.layers', level: 'info', field: 'layers', text: `這個大小只疊得出 ${made} 層：加大岩點，或把「每層內縮」調小` });

    const tb = top.bounds();
    let holeX = 0, holeY = 0;
    if (v.hole > 0) {
      // At the highest point of the top terrace that still leaves 1.6 mm round the hole: a key ring hangs it upright.
      let safe = top.offset(-(v.hole / 2 + 1.6), 'Round');
      if (safe.isEmpty()) safe = outline.offset(-(v.hole / 2 + 1.6), 'Round');
      if (safe.isEmpty()) notes.push({ code: 'hold.hole', level: 'error', field: 'hole', text: '螺絲孔太大，岩點放不下：把孔縮小或把岩點加大' });
      else {
        const sb = safe.bounds();
        const slice = safe.intersect(CrossSection.square([1000, 0.4], true).translate([0, sb.max[1] - 0.2]));
        const xb = slice.isEmpty() ? sb : slice.bounds();
        holeX = (xb.min[0] + xb.max[0]) / 2;
        holeY = sb.max[1] - 0.2;
      }
      const cutter = CrossSection.circle(v.hole / 2, 48).translate([holeX, holeY]);
      solid = solid.subtract(cutter.extrude(topZ + 2).translate([0, 0, -1]));
    }

    const parts: Part[] = [{ name: '岩點', color: v.holdColor, object: '岩點', solid }];
    if (v.text.trim()) {
      // The row the text goes in: between the hole and the bottom edge. Its width is what the top terrace has there, not the bounding box.
      const room = v.hole > 0 ? holeY - v.hole / 2 - 1.2 : tb.max[1] - 1.5;
      const y = (tb.min[1] + 1.5 + room) / 2;
      const rowH = Math.min(v.fontSize * 0.8, Math.max(2, room - tb.min[1] - 1.5));
      const row = top.offset(-0.8, 'Round').intersect(CrossSection.square([1000, rowH], true).translate([0, y]));
      const rb = row.isEmpty() ? tb : row.bounds();
      // The narrowest the row gets over the text's height.
      const edge = (yy: number) => { const s = top.offset(-0.8, 'Round').intersect(CrossSection.square([1000, 0.2], true).translate([0, yy])); return s.isEmpty() ? null : s.bounds(); };
      const e1 = edge(y - rowH / 2), e2 = edge(y + rowH / 2);
      const x0 = Math.max(rb.min[0], e1?.min[0] ?? rb.min[0], e2?.min[0] ?? rb.min[0]), x1 = Math.min(rb.max[0], e1?.max[0] ?? rb.max[0], e2?.max[0] ?? rb.max[0]);
      const label = text(v.text, { size: v.fontSize, bold: v.bold, fit: { width: Math.max(4, (x1 - x0) * 0.94), minSize: 3 }, notes, field: 'text' });
      if (!label.isEmpty()) {
        const lb = label.bounds();
        const glyphs = label.translate([(x0 + x1) / 2 - (lb.min[0] + lb.max[0]) / 2, y - (lb.min[1] + lb.max[1]) / 2]);
        const n = layoutNote(glyphs.subtract(top).area(), glyphs.subtract(top.offset(-0.6, 'Round')).area(), 'text', '文字', '縮小字級、減少層數，或把岩點加大');
        if (n) notes.push(n);
        parts.push({ name: '文字', color: v.textColor, object: '岩點', solid: glyphs.extrude(v.textRaise).translate([0, 0, topZ]) });
      }
    }
    return { parts, notes };
  },
});
