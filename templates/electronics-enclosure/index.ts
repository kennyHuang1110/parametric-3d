import { defineTemplate, p, type Part } from '@/lib/template';
import type { NoteLike } from '@/lib/notes';

/**
 * An enclosure for a circuit board: a tray with four standoffs at the board's
 * mounting holes, an opening for a connector, optional vent slots, and a lid
 * with a lip that drops in. Sizes are the inside: the outside follows from
 * the wall.
 */
export default defineTemplate({
  id: 'electronics-enclosure',
  name: '電子設備外殼',
  description: '開發板、感測器的外殼：依電路板孔距長出四根固定柱，側面開接頭孔，可加散熱槽，附嵌入式上蓋。',
  quick: ['boardW', 'boardD', 'holeX', 'holeY', 'innerH', 'portW'],
  params: {
    boardW: p.number({ label: '電路板長（X）', unit: 'mm', min: 15, max: 200, step: 0.5, default: 85, group: '電路板' }),
    boardD: p.number({ label: '電路板寬（Y）', unit: 'mm', min: 15, max: 200, step: 0.5, default: 56, group: '電路板' }),
    holeX: p.number({ label: '孔距（X）', unit: 'mm', min: 5, max: 195, step: 0.5, default: 58, group: '電路板', help: '固定孔中心到中心的距離。' }),
    holeY: p.number({ label: '孔距（Y）', unit: 'mm', min: 5, max: 195, step: 0.5, default: 49, group: '電路板' }),
    holeOffsetX: p.number({ label: '孔組偏移（X）', unit: 'mm', min: -80, max: 80, step: 0.5, default: -10, group: '電路板', help: '四個孔的中心相對電路板中心往 +X 多少（孔不在正中央的板子用）。' }),
    screw: p.select({
      label: '螺絲', default: '2.5', group: '電路板',
      options: [{ value: '2', label: 'M2（導孔 1.7）' }, { value: '2.5', label: 'M2.5（導孔 2.1）' }, { value: '3', label: 'M3（導孔 2.6）' }],
      help: '柱子中間是自攻導孔；直接鎖螺絲進塑膠。',
    }),
    standoff: p.number({ label: '柱高', unit: 'mm', min: 2, max: 20, step: 0.5, default: 4, group: '電路板', help: '電路板底面離盒底的高度（讓背面的焊點有空間）。' }),
    gap: p.number({ label: '板邊間隙', unit: 'mm', min: 0.3, max: 10, step: 0.1, default: 1, group: '外殼', help: '電路板四周到內壁的距離。' }),
    innerH: p.number({ label: '內部高度', unit: 'mm', min: 8, max: 100, step: 0.5, default: 24, group: '外殼', help: '盒底到上蓋下緣；要放得下柱高＋板厚＋最高的零件。' }),
    wall: p.number({ label: '壁厚', unit: 'mm', min: 1.2, max: 4, step: 0.2, default: 2, group: '外殼' }),
    radius: p.number({ label: '外圓角', unit: 'mm', min: 0, max: 12, step: 0.5, default: 4, group: '外殼' }),
    portW: p.number({ label: '接頭孔寬', unit: 'mm', min: 0, max: 80, step: 0.5, default: 12, group: '開孔', help: '0 = 不開。開在 −X 那一面（USB 那一側）。' }),
    portH: p.number({ label: '接頭孔高', unit: 'mm', min: 2, max: 40, step: 0.5, default: 7, group: '開孔', visibleIf: (v) => Number(v.portW) > 0 }),
    portY: p.number({ label: '接頭孔位置（Y）', unit: 'mm', min: -90, max: 90, step: 0.5, default: 0, group: '開孔', visibleIf: (v) => Number(v.portW) > 0, help: '孔中心相對電路板中心。' }),
    portZ: p.number({ label: '接頭孔離板面', unit: 'mm', min: -5, max: 30, step: 0.5, default: 0, group: '開孔', visibleIf: (v) => Number(v.portW) > 0, help: '孔的下緣在電路板上表面（板厚算 1.6 mm）之上多少。' }),
    vents: p.boolean({ label: '上蓋散熱槽', default: true, group: '開孔' }),
    lid: p.boolean({ label: '上蓋', default: true, group: '外殼' }),
    tolerance: p.number({ label: '上蓋間隙', unit: 'mm', min: 0.05, max: 0.6, step: 0.05, default: 0.2, group: '外殼', visibleIf: (v) => v.lid === true }),
    color: p.color({ label: '顏色', default: '#3b4048', group: '顏色' }),
  },

  validate: (v) => {
    if (v.holeX + 6 > v.boardW + 2 * v.gap || v.holeY + 6 > v.boardD + 2 * v.gap) return '孔距比電路板還大：檢查孔距和電路板尺寸';
    if (Math.abs(v.holeOffsetX) + v.holeX / 2 + 3 > v.boardW / 2 + v.gap) return '孔組偏移太多，柱子跑到盒子外面了';
    if (v.standoff + 1.6 + 3 > v.innerH) return '內部高度不夠：至少要柱高＋板厚再加 3 mm';
    return true;
  },

  build: ({ v, M }) => {
    const { CrossSection, Manifold } = M;
    const rect = (w: number, d: number, r: number) => {
      const rr = Math.max(0, Math.min(r, w / 2 - 0.01, d / 2 - 0.01));
      return rr > 0 ? CrossSection.square([w - 2 * rr, d - 2 * rr], true).offset(rr, 'Round') : CrossSection.square([w, d], true);
    };
    const iw = v.boardW + 2 * v.gap, id = v.boardD + 2 * v.gap;
    const W = iw + 2 * v.wall, D = id + 2 * v.wall;
    const floor = v.wall, H = floor + v.innerH;
    const ir = Math.max(0, v.radius - v.wall);
    let body = rect(W, D, v.radius).extrude(H).subtract(rect(iw, id, ir).extrude(H).translate([0, 0, floor]));

    // Standoffs with a pilot hole for a self-tapping screw.
    const pilot = { '2': 1.7, '2.5': 2.1, '3': 2.6 }[v.screw] ?? 2.1;
    const postR = pilot / 2 + 1.6;
    const posts: InstanceType<typeof Manifold>[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const x = v.holeOffsetX + (sx * v.holeX) / 2, y = (sy * v.holeY) / 2;
      // A wider foot so the post does not snap off.
      const post = Manifold.cylinder(v.standoff, postR + 1, postR, 48).subtract(Manifold.cylinder(v.standoff + 1, pilot / 2, pilot / 2, 32).translate([0, 0, 0.8]));
      posts.push(post.translate([x, y, floor]));
    }
    body = Manifold.union([body, ...posts]);

    const notes: NoteLike[] = [];
    if (v.portW > 0) {
      const z0 = floor + v.standoff + 1.6 + v.portZ;
      const top = z0 + v.portH;
      if (top > H - 1) notes.push({ code: 'case.port-high', level: 'warn', field: 'portH', text: `接頭孔頂到上緣剩不到 1 mm（孔頂 Z ${top.toFixed(1)}、盒高 ${H.toFixed(1)}）：加高內部高度或把孔降低` });
      if (Math.abs(v.portY) + v.portW / 2 > id / 2 - 0.5) notes.push({ code: 'case.port-side', level: 'warn', field: 'portY', text: '接頭孔碰到側壁的轉角：調整位置或寬度' });
      body = body.subtract(Manifold.cube([v.wall + 2, v.portW, Math.min(v.portH, H - z0 + 1)], false).translate([-W / 2 - 1, v.portY - v.portW / 2, z0]));
    }

    const parts: Part[] = [{ name: '盒身', color: v.color, object: '盒身', solid: body }];
    if (v.lid) {
      // Printed upside down beside the tray: plate on the bed, lip up.
      const t = v.wall;
      const lipW = iw - 2 * v.tolerance, lipD = id - 2 * v.tolerance;
      let plate = rect(W, D, v.radius);
      if (v.vents) {
        // Slots across the middle third, 2 mm wide, 2 mm apart.
        const len = Math.max(6, id * 0.5), n = Math.max(1, Math.floor((iw * 0.5) / 4));
        const slots = [];
        for (let i = 0; i < n; i++) slots.push(CrossSection.square([2 - 2 * 0.9, len - 2 * 0.9], true).offset(0.9, 'Round').translate([(i - (n - 1) / 2) * 4, 0]));
        plate = plate.subtract(CrossSection.compose(slots));
      }
      const lip = rect(lipW, lipD, Math.max(0, ir - v.tolerance)).subtract(rect(lipW - 2.4, lipD - 2.4, Math.max(0, ir - v.tolerance - 1.2))).extrude(3).translate([0, 0, t]);
      parts.push({ name: '上蓋', color: v.color, object: '上蓋', solid: Manifold.union(plate.extrude(t), lip).translate([0, D + 8, 0]) });
    }
    notes.push({ code: 'case.size', level: 'info', text: `外尺寸 ${W.toFixed(1)} × ${D.toFixed(1)} × ${(H + (v.lid ? v.wall : 0)).toFixed(1)} mm；柱子導孔 Ø${pilot} mm` });
    return { parts, notes };
  },
});
