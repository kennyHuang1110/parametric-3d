import { defineTemplate, p } from '@/lib/template';

/**
 * Side profile (x = away from the wall, y = up) extruded by the hook width.
 * It prints lying on its side: no supports, and the layers run along the
 * hook's curve, so it doesn't snap at the bend.
 */
export default defineTemplate({
  id: 'wall-hook',
  name: '壁掛掛勾',
  description: 'J 形掛勾，背板有沉頭螺絲孔；側躺列印不需要支撐。',
  params: {
    width: p.number({ label: '寬度', unit: 'mm', min: 8, max: 60, step: 1, default: 20, group: '外型' }),
    plateHeight: p.number({ label: '背板高', unit: 'mm', min: 25, max: 150, step: 1, default: 60, group: '外型' }),
    thickness: p.number({ label: '厚度', unit: 'mm', min: 3, max: 10, step: 0.5, default: 5, group: '外型', help: '背板與勾身的厚度。' }),
    gap: p.number({ label: '勾內寬', unit: 'mm', min: 6, max: 60, step: 1, default: 20, group: '外型', help: '背板到勾尖之間的空間，掛東西的地方。' }),
    tipHeight: p.number({ label: '勾尖高', unit: 'mm', min: 3, max: 60, step: 1, default: 12, group: '外型' }),
    holes: p.select({
      label: '螺絲孔',
      options: [
        { value: '0', label: '不要（用雙面膠）' },
        { value: '1', label: '1 個' },
        { value: '2', label: '2 個' },
      ],
      default: '2',
      group: '固定',
    }),
    screw: p.number({ label: '螺絲孔徑', unit: 'mm', min: 2.5, max: 6, step: 0.1, default: 4, group: '固定', visibleIf: (v) => v.holes !== '0' }),
    head: p.number({
      label: '螺絲頭徑', unit: 'mm', min: 5, max: 12, step: 0.5, default: 8, group: '固定',
      help: '沉頭孔的最大直徑（90° 平頭螺絲）。',
      visibleIf: (v) => v.holes !== '0',
    }),
    color: p.color({ label: '顏色', default: '#c9d1d9', group: '顏色' }),
  },

  validate: (v) => {
    if (v.holes === '0') return true;
    const { bottom, top } = holeRange(v);
    if (top < bottom) return '背板太矮，放不下螺絲孔（加高背板或降低勾尖）';
    if (v.head > v.width - 2) return '螺絲頭比掛勾寬度還大';
    if (v.head / 2 - v.screw / 2 >= v.thickness) return '沉頭深度超過厚度，請加厚或用較小的螺絲頭';
    return true;
  },

  build: ({ v, M }) => {
    const { CrossSection, Manifold } = M;
    const t = v.thickness;
    const ri = v.gap / 2;
    const ro = ri + t;
    const cx = t + ri, cy = ro; // bend centre: its outside touches x = 0 and y = 0

    const plate = CrossSection.square([t, v.plateHeight]);
    const bend = CrossSection.circle(ro, 96)
      .subtract(CrossSection.circle(ri, 96))
      .translate([cx, cy])
      .intersect(CrossSection.square([2 * ro, ro]).translate([cx - ro, cy - ro]));
    const leg = CrossSection.square([t, v.tipHeight]).translate([t + v.gap, cy]);
    const tip = CrossSection.circle(t / 2, 48).translate([t + v.gap + t / 2, cy + v.tipHeight]);

    // Round every convex corner a little (plate top, leg) without thinning walls.
    const r = Math.min(1.5, t * 0.3);
    const profile = CrossSection.union([plate, bend, leg, tip]).offset(-r, 'Round').offset(r, 'Round');
    let solid = profile.extrude(v.width);

    // Countersunk screw holes through the back plate (x axis), head on the hook side.
    const n = Number(v.holes);
    if (n > 0) {
      const { bottom, top } = holeRange(v);
      const ys = n === 1 ? [top] : [bottom, top];
      const sink = (v.head - v.screw) / 2; // 90° countersink depth
      for (const y of ys) {
        // Teardrop shaft: the hole lies horizontal when printed, so give it a
        // 45° pointed roof instead of a flat ceiling. The point is at -x here,
        // which the rotation below turns into +Z (up on the bed).
        const rs = v.screw / 2;
        const roof = CrossSection.ofPolygons([
          [
            [-rs * Math.SQRT2, 0],
            [-rs * Math.SQRT1_2, -rs * Math.SQRT1_2],
            [-rs * Math.SQRT1_2, rs * Math.SQRT1_2],
          ],
        ]);
        const shaft = CrossSection.circle(rs, 48).add(roof).extrude(t + 2).translate([0, 0, -1]);
        const cone = Manifold.cylinder(sink + 0.01, v.screw / 2, v.head / 2, 48).translate([0, 0, t - sink]);
        const cap = Manifold.cylinder(1, v.head / 2, v.head / 2, 48).translate([0, 0, t]);
        // Rotate the +Z drill onto +X, then move to the hole position.
        const drill = shaft.add(cone).add(cap).rotate([0, 90, 0]).translate([0, y, v.width / 2]);
        solid = solid.subtract(drill);
      }
    }

    return { parts: [{ name: '掛勾', color: v.color, solid }] };
  },
});

/** Where screw holes fit: above the tip (screwdriver access) and below the plate top. */
function holeRange(v: { thickness: number; gap: number; tipHeight: number; plateHeight: number; head: number }) {
  const cy = v.gap / 2 + v.thickness;
  return {
    bottom: cy + v.tipHeight + v.thickness / 2 + v.head / 2 + 3,
    top: v.plateHeight - v.head / 2 - 3,
  };
}
