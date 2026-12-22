import { defineTemplate, p, type Part } from '@/lib/template';
import type { NoteLike } from '@/lib/notes';

/**
 * A vented box for loose silica gel: slots in the four walls and the lid,
 * narrower than the beads, and a lid with a lip that presses in. Goes in a
 * filament dry box, a drawer or a camera case.
 */
export default defineTemplate({
  id: 'desiccant-box',
  name: '乾燥劑收納盒',
  description: '裝散裝矽膠乾燥劑的透氣盒：四面和上蓋都是比顆粒窄的透氣槽，上蓋壓入固定。',
  quick: ['width', 'depth', 'height', 'slot'],
  params: {
    width: p.number({ label: '寬（X）', unit: 'mm', min: 25, max: 200, step: 1, default: 60, group: '尺寸' }),
    depth: p.number({ label: '深（Y）', unit: 'mm', min: 25, max: 200, step: 1, default: 40, group: '尺寸' }),
    height: p.number({ label: '高', unit: 'mm', min: 12, max: 120, step: 1, default: 25, group: '尺寸', help: '不含上蓋。' }),
    wall: p.number({ label: '壁厚', unit: 'mm', min: 1.2, max: 3, step: 0.2, default: 1.6, group: '尺寸' }),
    radius: p.number({ label: '外圓角', unit: 'mm', min: 0, max: 15, step: 0.5, default: 5, group: '尺寸' }),
    slot: p.number({ label: '透氣槽寬', unit: 'mm', min: 0.8, max: 4, step: 0.1, default: 1.5, group: '透氣', help: '要比乾燥劑顆粒小：常見的 2–4 mm 矽膠珠用 1.5 mm。' }),
    pitch: p.number({ label: '槽距', unit: 'mm', min: 2.4, max: 10, step: 0.2, default: 3.6, group: '透氣', help: '相鄰兩條槽中心的距離。' }),
    lid: p.boolean({ label: '上蓋', default: true, group: '上蓋' }),
    tolerance: p.number({ label: '上蓋間隙', unit: 'mm', min: 0.05, max: 0.6, step: 0.05, default: 0.2, group: '上蓋', visibleIf: (v) => v.lid === true }),
    color: p.color({ label: '顏色', default: '#f2efe6', group: '顏色' }),
  },

  validate: (v) => (v.pitch - v.slot < 1.2 ? '槽距太小：兩條槽之間至少要留 1.2 mm，把槽距加大或槽寬縮小' : true),

  build: ({ v, M }) => {
    const { CrossSection, Manifold } = M;
    const rect = (w: number, d: number, r: number) => {
      const rr = Math.max(0, Math.min(r, w / 2 - 0.01, d / 2 - 0.01));
      return rr > 0 ? CrossSection.square([w - 2 * rr, d - 2 * rr], true).offset(rr, 'Round') : CrossSection.square([w, d], true);
    };
    const { width: W, depth: D, height: H, wall } = v;
    const ir = Math.max(0, v.radius - wall);
    let body = rect(W, D, v.radius).extrude(H).subtract(rect(W - 2 * wall, D - 2 * wall, ir).extrude(H).translate([0, 0, wall]));

    // Vertical slots on the straight part of each wall: they print without support, and stop below the lid's lip.
    const z0 = wall + 2, z1 = H - 6;
    const cutters: InstanceType<typeof Manifold>[] = [];
    let count = 0;
    if (z1 - z0 >= 3) {
      const side = (len: number, along: 'x' | 'y') => {
        const usable = len - 2 * Math.max(v.radius, wall + 2);
        const n = Math.floor((usable + (v.pitch - v.slot)) / v.pitch);
        for (let i = 0; i < n; i++) {
          const t = (i - (n - 1) / 2) * v.pitch;
          const c = along === 'x' ? Manifold.cube([v.slot, D + 2, z1 - z0], true).translate([t, 0, (z0 + z1) / 2]) : Manifold.cube([W + 2, v.slot, z1 - z0], true).translate([0, t, (z0 + z1) / 2]);
          cutters.push(c);
          count += 2;
        }
      };
      side(W, 'x');
      side(D, 'y');
    }
    // Only the walls are cut: keep the inside of the box out of the cutters.
    if (cutters.length) body = body.subtract(Manifold.union(cutters).subtract(rect(W - 2 * wall - 0.02, D - 2 * wall - 0.02, ir).extrude(H)));

    const notes: NoteLike[] = [];
    const parts: Part[] = [{ name: '盒身', color: v.color, object: '盒身', solid: body }];
    if (v.lid) {
      const lw = W - 2 * wall - 2 * v.tolerance, ld = D - 2 * wall - 2 * v.tolerance;
      let plate = rect(W, D, v.radius);
      // Slots across the lid, inside the lip.
      const usable = lw - 6, n = Math.floor((usable + (v.pitch - v.slot)) / v.pitch), len = ld - 6;
      if (n > 0 && len > 4) {
        const slots = [];
        for (let i = 0; i < n; i++) slots.push(CrossSection.square([v.slot, len], true).translate([(i - (n - 1) / 2) * v.pitch, 0]));
        plate = plate.subtract(CrossSection.compose(slots));
        count += n;
      }
      const lip = rect(lw, ld, Math.max(0, ir - v.tolerance)).subtract(rect(lw - 2.4, ld - 2.4, Math.max(0, ir - v.tolerance - 1.2))).extrude(4).translate([0, 0, wall]);
      parts.push({ name: '上蓋', color: v.color, object: '上蓋', solid: Manifold.union(plate.extrude(wall), lip).translate([0, D + 8, 0]) });
    }
    const inner = ((W - 2 * wall) * (D - 2 * wall) * (H - wall)) / 1000;
    notes.push({ code: 'desiccant.volume', level: 'info', text: `內容積約 ${inner.toFixed(0)} cm³（矽膠約 ${(inner * 0.7).toFixed(0)} g），共 ${count} 條透氣槽` });
    return { parts, notes };
  },
});
