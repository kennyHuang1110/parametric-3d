import { defineTemplate, p } from '@/lib/template';

/**
 * Cross-section perpendicular to the cables (x across, y up), extruded along
 * the cable direction. Prints base-down; the C-rings stand up. With the
 * opening at least ~71 % of the cable diameter, the remaining arc never
 * leans past 45°, so no supports are needed.
 */
export default defineTemplate({
  id: 'cable-clip',
  name: '理線夾',
  description: '一排 C 形卡槽，電線直接壓進去；螺絲或雙面膠固定。',
  params: {
    cable: p.number({ label: '線徑', unit: 'mm', min: 2, max: 20, step: 0.1, default: 6, group: '卡槽' }),
    count: p.integer({ label: '槽數', min: 1, max: 10, default: 3, group: '卡槽' }),
    clearance: p.number({ label: '間隙', unit: 'mm', min: 0, max: 1.5, step: 0.05, default: 0.3, group: '卡槽', help: '卡槽內徑比線徑多出的量。' }),
    opening: p.number({
      label: '開口', unit: '%', min: 50, max: 95, step: 1, default: 78, group: '卡槽',
      help: '開口寬度佔卡槽內徑的比例。越小越卡得緊；低於約 71% 時卡槽頂部會有懸空。',
    }),
    wall: p.number({ label: '卡槽壁厚', unit: 'mm', min: 1, max: 4, step: 0.1, default: 1.8, group: '卡槽' }),
    spacing: p.number({ label: '槽距', unit: 'mm', min: 0.5, max: 20, step: 0.5, default: 2, group: '卡槽', help: '相鄰卡槽外緣之間的距離。' }),
    length: p.number({ label: '長度', unit: 'mm', min: 5, max: 40, step: 1, default: 12, group: '底座', help: '沿電線方向的長度。' }),
    base: p.number({ label: '底座厚', unit: 'mm', min: 1.2, max: 5, step: 0.2, default: 2.4, group: '底座' }),
    mount: p.select({
      label: '固定方式',
      options: [
        { value: 'screw', label: '螺絲（兩側耳片）' },
        { value: 'tape', label: '雙面膠' },
      ],
      default: 'screw',
      group: '底座',
    }),
    screw: p.number({ label: '螺絲孔徑', unit: 'mm', min: 2.5, max: 5, step: 0.1, default: 3.5, group: '底座', visibleIf: (v) => v.mount === 'screw' }),
    head: p.number({ label: '螺絲頭徑', unit: 'mm', min: 5, max: 10, step: 0.5, default: 7, group: '底座', visibleIf: (v) => v.mount === 'screw' }),
    color: p.color({ label: '顏色', default: '#e8e4da', group: '顏色' }),
  },

  validate: (v) => {
    if (v.mount === 'screw' && (v.head - v.screw) / 2 >= v.base) return '底座太薄，放不下沉頭；請加厚底座或用較小的螺絲頭';
    return true;
  },

  build: ({ v, M }) => {
    const { CrossSection, Manifold } = M;
    const ri = v.cable / 2 + v.clearance;
    const ro = ri + v.wall;
    const pitch = 2 * ro + v.spacing;
    const rowWidth = v.count * 2 * ro + (v.count - 1) * v.spacing;
    const tab = v.mount === 'screw' ? v.head + 4 : 2; // ear per side for the screw, or a small lip
    const totalWidth = rowWidth + 2 * tab;
    const cy = v.base + ri; // cable rests on the base top
    const gap = 2 * ri * (v.opening / 100);

    const centres = Array.from({ length: v.count }, (_, i) => -rowWidth / 2 + ro + i * pitch);
    const rings = centres.map((x) => CrossSection.circle(ro, 96).translate([x, cy]));
    const holes = centres.map((x) => CrossSection.circle(ri, 96).translate([x, cy]));
    const slots = centres.map((x) => CrossSection.square([gap, ro + 1]).translate([x - gap / 2, cy]));

    const baseRect = CrossSection.square([totalWidth, v.base]).translate([-totalWidth / 2, 0]);
    // Soften the snap-in lips and outer corners. The radius must stay well under
    // half the thinnest feature, or shrinking first erases it (a thin base
    // would vanish between the rings).
    const r = Math.min(0.6, v.wall / 3, v.base / 3);
    const profile = CrossSection.union([baseRect, ...rings])
      .subtract(CrossSection.union([...holes, ...slots]))
      .offset(-r, 'Round')
      .offset(r, 'Round')
      // Rings with thick walls reach below the bed: cut them flat (after rounding,
      // so the bottom stays a flat first layer).
      .intersect(CrossSection.square([totalWidth + 2 * ro, cy + ro + 1]).translate([-(totalWidth + 2 * ro) / 2, 0]));

    // Stand the profile up: profile y → world Z, extrusion → world Y.
    let solid = profile.extrude(v.length).rotate([90, 0, 0]).translate([0, v.length / 2, 0]);

    if (v.mount === 'screw') {
      const sink = (v.head - v.screw) / 2;
      for (const side of [-1, 1]) {
        const x = side * (rowWidth / 2 + tab / 2);
        const drill = Manifold.cylinder(v.base + 2, v.screw / 2, v.screw / 2, 48)
          .translate([0, 0, -1])
          .add(Manifold.cylinder(sink + 0.01, v.screw / 2, v.head / 2, 48).translate([0, 0, v.base - sink]))
          .add(Manifold.cylinder(1, v.head / 2, v.head / 2, 48).translate([0, 0, v.base]))
          .translate([x, 0, 0]);
        solid = solid.subtract(drill);
      }
    }

    return { parts: [{ name: '理線夾', color: v.color, solid }] };
  },
});
