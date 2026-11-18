import { defineTemplate, p } from '@/lib/template';

export default defineTemplate({
  id: 'storage-box',
  name: '收納盒',
  description: '圓角收納盒，可加隔板與嵌入式盒蓋。',
  params: {
    width: p.number({ label: '寬', unit: 'mm', min: 20, max: 250, step: 1, default: 80, group: '外型' }),
    depth: p.number({ label: '深', unit: 'mm', min: 20, max: 250, step: 1, default: 60, group: '外型' }),
    height: p.number({ label: '高', unit: 'mm', min: 10, max: 200, step: 1, default: 40, group: '外型' }),
    radius: p.number({ label: '圓角', unit: 'mm', min: 0, max: 20, step: 0.5, default: 4, group: '外型' }),
    wall: p.number({ label: '壁厚', unit: 'mm', min: 0.8, max: 5, step: 0.2, default: 1.6, group: '結構' }),
    floor: p.number({ label: '底厚', unit: 'mm', min: 0.6, max: 5, step: 0.2, default: 1.2, group: '結構' }),
    dividers: p.integer({ label: '隔板數', min: 0, max: 8, default: 0, group: '結構' }),
    lid: p.boolean({ label: '加盒蓋', default: false, group: '盒蓋' }),
    lidThickness: p.number({
      label: '蓋板厚', unit: 'mm', min: 0.8, max: 4, step: 0.2, default: 1.6, group: '盒蓋',
      visibleIf: (v) => v.lid === true,
    }),
    lipHeight: p.number({
      label: '卡榫高', unit: 'mm', min: 2, max: 10, step: 0.5, default: 4, group: '盒蓋',
      visibleIf: (v) => v.lid === true,
    }),
    tolerance: p.number({
      label: '公差', unit: 'mm', min: 0, max: 0.6, step: 0.05, default: 0.2, group: '盒蓋',
      help: '卡榫與盒內壁的單邊間隙；太緊就加大。',
      visibleIf: (v) => v.lid === true,
    }),
  },

  validate: (v) => {
    if (v.wall * 2 >= Math.min(v.width, v.depth) - 4) return '壁厚太厚，盒內沒有空間';
    if (v.floor >= v.height - 2) return '底厚不能接近總高';
    return true;
  },

  build: ({ v, M }) => {
    const { CrossSection, Manifold } = M;

    // Rounded rectangle centred on the origin.
    const rect = (w: number, d: number, r: number) => {
      const rr = Math.max(0, Math.min(r, w / 2 - 0.01, d / 2 - 0.01));
      return rr > 0
        ? CrossSection.square([w - 2 * rr, d - 2 * rr], true).offset(rr, 'Round')
        : CrossSection.square([w, d], true);
    };

    const innerW = v.width - 2 * v.wall;
    const innerD = v.depth - 2 * v.wall;
    const innerR = Math.max(0, v.radius - v.wall);

    const outer = rect(v.width, v.depth, v.radius).extrude(v.height);
    const cavity = rect(innerW, innerD, innerR)
      .extrude(v.height)
      .translate([0, 0, v.floor]);
    let body = outer.subtract(cavity);

    if (v.dividers > 0) {
      const slabH = v.height - v.floor;
      const slabs = [];
      for (let i = 1; i <= v.dividers; i++) {
        const x = -innerW / 2 + (i * innerW) / (v.dividers + 1);
        slabs.push(
          Manifold.cube([v.wall, innerD + 0.02, slabH], true).translate([x, 0, v.floor + slabH / 2]),
        );
      }
      body = Manifold.union([body, ...slabs]);
    }

    const parts = [{ name: '盒身', color: '#9aa4b2', solid: body }];

    if (v.lid) {
      // Printed upside down: plate on the bed, lip pointing up.
      const plate = rect(v.width, v.depth, v.radius).extrude(v.lidThickness);
      const lipW = innerW - 2 * v.tolerance;
      const lipD = innerD - 2 * v.tolerance;
      const lipR = Math.max(0, innerR - v.tolerance);
      const lipWall = Math.min(1.2, lipW / 4, lipD / 4);
      const lip = rect(lipW, lipD, lipR)
        .subtract(rect(lipW - 2 * lipWall, lipD - 2 * lipWall, Math.max(0, lipR - lipWall)))
        .extrude(v.lipHeight)
        .translate([0, 0, v.lidThickness]);
      const lid = Manifold.union(plate, lip).translate([v.width + 10, 0, 0]);
      parts.push({ name: '盒蓋', color: '#e0a458', solid: lid });
    }

    return { parts };
  },
});
