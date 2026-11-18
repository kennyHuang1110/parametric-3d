import { defineTemplate, p } from '@/lib/template';

export default defineTemplate({
  id: 'pen-holder',
  name: '筆筒',
  description: '圓形或多邊形筆筒，可加扭轉與上寬下窄的錐度。',
  params: {
    shape: p.select({
      label: '截面',
      options: [
        { value: '0', label: '圓形' },
        { value: '5', label: '五角形' },
        { value: '6', label: '六角形' },
        { value: '8', label: '八角形' },
      ],
      default: '6',
      group: '外型',
    }),
    diameter: p.number({ label: '直徑', unit: 'mm', min: 30, max: 200, step: 1, default: 75, group: '外型' }),
    height: p.number({ label: '高', unit: 'mm', min: 20, max: 250, step: 1, default: 100, group: '外型' }),
    twist: p.number({
      label: '扭轉', unit: '°', min: 0, max: 180, step: 5, default: 30, group: '外型',
      help: '圓形截面扭轉沒有效果。',
    }),
    flare: p.number({ label: '頂部縮放', unit: '%', min: 70, max: 140, step: 1, default: 110, group: '外型' }),
    wall: p.number({ label: '壁厚', unit: 'mm', min: 0.8, max: 5, step: 0.2, default: 2, group: '結構' }),
    floor: p.number({ label: '底厚', unit: 'mm', min: 0.6, max: 6, step: 0.2, default: 2, group: '結構' }),
  },

  validate: (v) => {
    if (v.wall * 2 >= v.diameter - 10) return '壁厚太厚';
    if (v.floor >= v.height - 5) return '底厚不能接近總高';
    return true;
  },

  build: ({ v, M }) => {
    const { CrossSection } = M;
    const sides = Number(v.shape);
    const segments = sides === 0 ? 96 : sides;
    const twist = sides === 0 ? 0 : v.twist;
    // Pass scaleTop as [x, y]: manifold-3d 3.5 turns a single number into [n, 0].
    const scaleTop = v.flare / 100;
    const r = v.diameter / 2;
    // Inset the inner polygon by wall measured perpendicular to the sides.
    const innerR = sides === 0 ? r - v.wall : r - v.wall / Math.cos(Math.PI / sides);
    const divisions = twist > 0 ? Math.max(8, Math.round(v.height / 2)) : 0;

    const outer = CrossSection.circle(r, segments).extrude(v.height, divisions, twist, [scaleTop, scaleTop]);

    // The cavity is the exact same extrusion (same slices, twist and scale) with
    // the inner profile, so every wall facet stays parallel to its outer facet.
    // Trimming below the floor leaves the bottom solid; the shared top plane
    // opens the rim (Manifold handles the coplanar faces).
    const cavity = CrossSection.circle(innerR, segments)
      .extrude(v.height, divisions, twist, [scaleTop, scaleTop])
      .trimByPlane([0, 0, 1], v.floor);

    return { parts: [{ name: '筆筒', color: '#7fb3a8', solid: outer.subtract(cavity) }] };
  },
});
