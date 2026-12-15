import { defineTemplate, p } from '@/lib/template';
import type { CrossSection } from 'manifold-3d';
import { paletteParams, resolvePalette } from '@/lib/palette';

/*
 * Phone / tablet stand. A side profile (y front→back, z up) extruded across
 * the width: front apron with raised text, a lip the phone rests against, a
 * back support leaning at the chosen angle, and a hollow triangular brace.
 * Printed upright: every slope is at least 45° and the brace hollow is open
 * at the sides, so no support is needed.
 *
 * Charging slot: the phone sits high enough for a straight plug, a slot follows
 * the phone's own direction down and forward through the lip to the desk, and
 * a low tunnel under the text lets the cable out the front.
 */
const BASE = 6; // base thickness
const LIP = 4; // lip thickness
const LIP_H = 10; // lip height above the seat
const PLANK = 5; // back support thickness
const WALL = 5; // brace wall
const TEXT_H = 0.8;
const SLOT_W = 14;
const PLUG = 27; // room along the phone for plug + strain relief
const TUNNEL = 4; // cable tunnel height under the apron

export default defineTemplate({
  id: 'phone-stand',
  name: '手機立架',
  description: '手機／平板立架，角度、厚度可調，可開充電線槽，前緣有字。直立列印免支撐。',
  fonts: ['noto-sans-tc-bold'],
  params: {
    thickness: p.number({ label: '手機厚度（含殼）', unit: 'mm', min: 6, max: 20, step: 0.5, default: 12, group: '尺寸' }),
    angle: p.number({ label: '傾斜角度', unit: '°', min: 50, max: 80, step: 1, default: 65, group: '尺寸', help: '和桌面的夾角。越大越直立。' }),
    width: p.number({ label: '寬度', unit: 'mm', min: 50, max: 160, step: 1, default: 80, group: '尺寸', help: '平板建議 120 以上。' }),
    support: p.number({ label: '背板長度', unit: 'mm', min: 40, max: 140, step: 1, default: 80, group: '尺寸', help: '沿著斜面量。平板建議 110 以上。' }),
    slot: p.boolean({ label: '充電線槽', default: true, group: '尺寸', help: '手機墊高，插頭往前下方穿過中間的槽，線從字的下面出來。' }),
    label: p.text({ label: '前緣的字', default: '專心工作中', maxLength: 16, group: '文字', placeholder: '留空就不加' }),
    fontSize: p.number({ label: '字級', unit: 'mm', min: 5, max: 16, step: 0.5, default: 8, group: '文字', help: '太長會自動縮小。' }),
    ...paletteParams,
  },

  build: ({ v, M, text }) => {
    const { CrossSection: CS } = M;
    const col = resolvePalette(v);
    const th = (v.angle * Math.PI) / 180;
    const d: [number, number] = [Math.cos(th), Math.sin(th)]; // up the support
    const n: [number, number] = [Math.sin(th), -Math.cos(th)]; // into the support (back)
    const cot = 1 / Math.tan(th);

    // Text on the apron, shrunk to fit the width.
    let label = text(v.label, { size: v.fontSize });
    const hasText = !label.isEmpty();
    let textD = 0;
    if (hasText) {
      const b = label.bounds();
      const k = Math.min(1, (v.width - 8) / (b.max[0] - b.min[0]));
      label = label.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]).scale([k, k]);
      textD = (b.max[1] - b.min[1]) * k;
    }
    const textZone = hasText ? textD + 8 : 2;

    const seat = v.slot ? Math.max(BASE, PLUG * d[1]) : BASE;
    const lipTop = seat + LIP_H;
    // With the slot, the apron reaches past where the slot meets the desk.
    const yLip = v.slot ? textZone + (lipTop + 1) * cot + 1 : textZone;
    const yGroove = yLip + LIP; // phone front
    const y0 = yGroove + v.thickness + 1; // support front at the seat
    const top: [number, number] = [y0 + v.support * d[0], seat + v.support * d[1]];
    const topBack: [number, number] = [top[0] + PLANK * n[0], top[1] + PLANK * n[1]];
    const yEnd = topBack[0] + 4;

    const poly = (pts: [number, number][]) => CS.ofPolygons([pts]);
    const front = poly([[0, 0], [y0, 0], [y0, seat], [yGroove, seat], [yGroove, lipTop], [yLip, lipTop], [yLip, BASE], [0, BASE]]);
    const brace = poly([[y0, 0], [yEnd, 0], topBack, top, [y0, seat]]);
    // Hollow the brace, keeping walls WALL thick and the base solid.
    const hollow = brace.offset(-WALL, 'Miter').intersect(CS.square([1000, 1000]).translate([0, BASE + 2]));
    const profile: CrossSection = CS.union([front, brace]).subtract(hollow);

    // Profile x→world y, profile y→world z, extrusion→world x; centred.
    const toWorld = (cs: CrossSection, w: number) => cs.extrude(w).rotate([90, 0, 90]).translate([-w / 2, 0, 0]);
    let body = toWorld(profile, v.width);

    if (v.slot) {
      // Between two lines along the phone's direction: one through the lip
      // front top, one through the phone's back edge at the seat.
      const far = (lipTop + 2) / d[1] + 2;
      // Counter-clockwise, or the outline counts as a hole and comes out empty.
      const slot = poly([
        [yLip - 0.5, lipTop + 1],
        [yLip - 0.5 - far * d[0], lipTop + 1 - far * d[1]],
        [y0 - far * d[0], seat - far * d[1]],
        [y0, seat],
        [y0, lipTop + 1],
      ]);
      body = body.subtract(toWorld(slot, SLOT_W));
      // Tunnel under the text, open to the desk.
      const tunnel = CS.square([yLip + 1, TUNNEL + 1]).translate([-1, -1]);
      body = body.subtract(toWorld(tunnel, SLOT_W));
    }

    const parts = [{ name: '立架', color: col.body, object: '立架', solid: body }];
    if (hasText) {
      // Text sits on the body colour, so it uses the accent.
      const cs = label.translate([0, textZone / 2]);
      parts.push({ name: '文字', color: col.accent, object: '立架', solid: cs.extrude(TEXT_H).translate([0, 0, BASE]) });
    }
    return { parts };
  },
});
