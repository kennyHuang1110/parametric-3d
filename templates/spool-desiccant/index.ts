import { defineTemplate, p, type Part } from '@/lib/template';
import type { NoteLike } from '@/lib/notes';

/**
 * A desiccant canister that sits in the centre hole of a filament spool: a
 * slotted cylinder with a flange that rests on the spool's rim, and a cap
 * that presses in. The cap can have a hole for a round mini hygrometer.
 */
export default defineTemplate({
  id: 'spool-desiccant',
  name: '線材盤乾燥劑盒',
  description: '放進線材盤中心孔的乾燥劑筒：筒身有透氣槽，上緣卡在線盤上，上蓋可以開孔裝圓形濕度計。',
  quick: ['bore', 'height', 'hygrometer', 'slot'],
  params: {
    bore: p.number({ label: '線盤中心孔徑', unit: 'mm', min: 30, max: 90, step: 0.5, default: 53, group: '線盤', help: '量你的線盤：常見 1 kg 線盤約 52–56 mm。筒身會比它小 1 mm。' }),
    height: p.number({ label: '筒高', unit: 'mm', min: 20, max: 90, step: 1, default: 60, group: '線盤', help: '不超過線盤寬度（常見約 60–67 mm）。' }),
    flange: p.number({ label: '上緣外擴', unit: 'mm', min: 0, max: 10, step: 0.5, default: 3, group: '線盤', help: '卡在線盤邊上、不讓筒子掉下去的那一圈。0 = 不要。' }),
    wall: p.number({ label: '壁厚', unit: 'mm', min: 1.2, max: 3, step: 0.2, default: 1.6, group: '筒身' }),
    slot: p.number({ label: '透氣槽寬', unit: 'mm', min: 0.8, max: 4, step: 0.1, default: 1.5, group: '筒身', help: '要比乾燥劑顆粒小。' }),
    slots: p.integer({ label: '透氣槽數', min: 6, max: 60, default: 24, group: '筒身' }),
    hygrometer: p.number({ label: '濕度計孔徑', unit: 'mm', min: 0, max: 60, step: 0.5, default: 0, group: '上蓋', help: '0 = 上蓋不開孔。常見的圓形迷你濕度計表身約 40.5 mm（量一下）。' }),
    tolerance: p.number({ label: '上蓋間隙', unit: 'mm', min: 0.05, max: 0.6, step: 0.05, default: 0.2, group: '上蓋' }),
    color: p.color({ label: '顏色', default: '#f2efe6', group: '顏色' }),
  },

  validate: (v) => {
    const r = (v.bore - 1) / 2;
    if ((2 * Math.PI * r) / v.slots - v.slot < 1.2) return '透氣槽太多或太寬：相鄰兩條之間至少要留 1.2 mm';
    if (v.hygrometer > 0 && v.hygrometer + 6 > v.bore - 1 - 2 * v.wall) return '濕度計比筒子的內徑還大：這個線盤孔徑放不下';
    return true;
  },

  build: ({ v, M }) => {
    const { CrossSection, Manifold } = M;
    const R = (v.bore - 1) / 2, ri = R - v.wall, H = v.height, wall = v.wall;
    let body = Manifold.cylinder(H, R, R, 128).subtract(Manifold.cylinder(H, ri, ri, 128).translate([0, 0, wall]));
    if (v.flange > 0) {
      // Under the flange a 45° chamfer, so it prints without support.
      const f = v.flange;
      body = body.add(Manifold.cylinder(f, R, R + f, 128).translate([0, 0, H - f - 1.2]).add(Manifold.cylinder(1.2, R + f, R + f, 128).translate([0, 0, H - 1.2])).subtract(Manifold.cylinder(H + 2, ri, ri, 128).translate([0, 0, wall])));
    }
    // Vertical slots round the wall, clear of the floor and of the cap's lip.
    const z0 = wall + 2, z1 = H - Math.max(7, v.flange + 4);
    if (z1 - z0 >= 4) {
      const cut = Manifold.cube([R + 2, v.slot, z1 - z0], false).translate([ri - 1, -v.slot / 2, z0]);
      const all = [];
      for (let i = 0; i < v.slots; i++) all.push(cut.rotate([0, 0, (360 * i) / v.slots]));
      body = body.subtract(Manifold.union(all));
    }

    const notes: NoteLike[] = [];
    // Cap: a plate on the flange with a lip that presses into the bore. Printed lip up, beside the canister.
    const capR = R + v.flange, lipR = ri - v.tolerance;
    let plate = CrossSection.circle(capR, 128);
    if (v.hygrometer > 0) plate = plate.subtract(CrossSection.circle(v.hygrometer / 2, 96));
    else {
      // No gauge: vent slots in the cap instead.
      const n = Math.max(1, Math.floor((lipR * 1.2) / 3.6));
      const slots = [];
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 3.6;
        const len = 2 * Math.sqrt(Math.max(0, (lipR - 3) ** 2 - x * x));
        if (len > 4) slots.push(CrossSection.square([v.slot, len], true).translate([x, 0]));
      }
      if (slots.length) plate = plate.subtract(CrossSection.compose(slots));
    }
    const lip = CrossSection.circle(lipR, 128).subtract(CrossSection.circle(lipR - 1.6, 128)).extrude(4).translate([0, 0, wall]);
    const cap = Manifold.union(plate.extrude(wall), lip).translate([2 * capR + 8, 0, 0]);
    const inner = (Math.PI * ri * ri * (H - wall)) / 1000;
    notes.push({ code: 'desiccant.volume', level: 'info', text: `筒身外徑 ${(2 * R).toFixed(1)} mm（線盤孔 ${v.bore} mm）；內容積約 ${inner.toFixed(0)} cm³（矽膠約 ${(inner * 0.7).toFixed(0)} g）` });
    if (v.hygrometer > 0) notes.push({ code: 'desiccant.gauge', level: 'info', field: 'hygrometer', text: `上蓋開 Ø${v.hygrometer} mm 的孔裝濕度計；表身會伸進筒內，乾燥劑不要裝滿` });
    const parts: Part[] = [
      { name: '筒身', color: v.color, object: '筒身', solid: body },
      { name: '上蓋', color: v.color, object: '上蓋', solid: cap },
    ];
    return { parts, notes };
  },
});
