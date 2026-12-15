import { defineTemplate, p } from '@/lib/template';
import type { CrossSection } from 'manifold-3d';
import { paletteParams, resolvePalette } from '@/lib/palette';

/*
 * Desk nameplate in two pieces: a flat plate with raised name and title,
 * printed face up so a second colour only covers the top layers, and a
 * holder bar with a slot leaning back that the plate slides into.
 */
const PLATE_T = 3;
const TEXT_H = 0.8;
const INSERT = 10; // plate depth hidden in the slot
const PAD = 6;
const SLOT_FIT = 0.4; // slot wider than the plate, total
const HOLDER_D = 30;
const HOLDER_H = 16;

export default defineTemplate({
  id: 'desk-nameplate',
  name: '桌上名牌',
  description: '名字＋職稱的桌上立牌。牌子平放印、雙色凸字只在最上面幾層換色，插進斜槽底座。',
  fonts: ['noto-sans-tc-bold'],
  params: {
    name: p.text({ label: '名字', default: '王小明', maxLength: 16, group: '文字' }),
    nameSize: p.number({ label: '名字字級', unit: 'mm', min: 8, max: 40, step: 0.5, default: 20, group: '文字' }),
    title: p.text({ label: '職稱', default: '專案經理', maxLength: 24, group: '文字', placeholder: '留空就只有名字' }),
    titleSize: p.number({ label: '職稱字級', unit: 'mm', min: 4, max: 20, step: 0.5, default: 9, group: '文字' }),
    width: p.number({ label: '寬度', unit: 'mm', min: 0, max: 250, step: 1, default: 0, group: '尺寸', help: '0 = 依文字自動。文字太長會自動縮小。' }),
    tilt: p.number({ label: '後傾角度', unit: '°', min: 0, max: 30, step: 1, default: 15, group: '尺寸' }),
    ...paletteParams,
  },

  validate: (v) => {
    if (!v.name.trim() && !v.title.trim()) return '名字和職稱至少要有一個';
    // Narrower than this leaves no room for the text margins or the holder.
    if (v.width > 0 && v.width < 40) return '寬度要填 0（自動）或至少 40 mm';
    return true;
  },

  build: ({ v, M, text }) => {
    const { CrossSection: CS } = M;
    const col = resolvePalette(v);

    const lines: CrossSection[] = [];
    for (const [s, size] of [[v.name, v.nameSize], [v.title, v.titleSize]] as const) {
      const cs = text(s, { size });
      if (!cs.isEmpty()) lines.push(cs);
    }
    const wOf = (cs: CrossSection) => cs.bounds().max[0] - cs.bounds().min[0];
    const hOf = (cs: CrossSection) => cs.bounds().max[1] - cs.bounds().min[1];
    const natural = Math.max(...lines.map(wOf));
    const W = v.width > 0 ? v.width : Math.min(250, Math.max(80, natural + 2 * PAD));
    const k = Math.min(1, (W - 2 * PAD) / natural);
    const gap = lines.length > 1 ? v.titleSize * 0.5 * k : 0;
    const textH = lines.reduce((s, cs) => s + hOf(cs) * k, 0) + gap;
    const H = INSERT + PAD + textH + PAD; // plate height (y on the bed)

    // Stack the lines from the top down, centred.
    let y = H - PAD;
    const placed = lines.map((cs) => {
      const b = cs.bounds();
      const out = cs.translate([-(b.min[0] + b.max[0]) / 2, -b.max[1]]).scale([k, k]).translate([0, y]);
      y -= hOf(cs) * k + gap;
      return out;
    });

    const r = 3;
    const plate = CS.square([W - 2 * r, H - 2 * r], true).offset(r, 'Round', 2, 24).translate([0, H / 2]).extrude(PLATE_T);
    const ink = CS.union(placed).extrude(TEXT_H).translate([0, 0, PLATE_T]);

    // Holder: trapezoid bar along x with a slot leaning back by `tilt`. The
    // profile is drawn in (y, z) and extruded along x.
    const L = W - 10;
    const slotW = PLATE_T + SLOT_FIT;
    const t = (v.tilt * Math.PI) / 180;
    const prof = CS.ofPolygons([[[0, 0], [HOLDER_D, 0], [HOLDER_D - 6, HOLDER_H], [6, HOLDER_H]]]);
    // Slot: centred at the top, INSERT deep along the lean, leaning toward +y (back).
    const base: [number, number] = [HOLDER_D / 2 - (INSERT * Math.sin(t)) / 2, HOLDER_H - INSERT * Math.cos(t)];
    const along: [number, number] = [Math.sin(t), Math.cos(t)];
    const across: [number, number] = [Math.cos(t), -Math.sin(t)];
    const corner = (s: number, a: number): [number, number] => [
      base[0] + along[0] * s + across[0] * a,
      base[1] + along[1] * s + across[1] * a,
    ];
    const slot = CS.ofPolygons([[corner(0, -slotW / 2), corner(0, slotW / 2), corner(INSERT + 10, slotW / 2), corner(INSERT + 10, -slotW / 2)]]);
    const holder = prof
      .subtract(slot)
      .extrude(L)
      .rotate([90, 0, 90])
      .translate([-L / 2, 0, 0]);

    // Layout: holder in front, plate behind it, both flat on the bed.
    const plateY = HOLDER_D + 8;
    return {
      parts: [
        { name: '底座', color: col.body, object: '底座', solid: holder },
        { name: '名牌', color: col.accent, object: '名牌', solid: plate.translate([0, plateY, 0]) },
        { name: '文字', color: col.ink, object: '名牌', solid: ink.translate([0, plateY, 0]) },
      ],
    };
  },
});

