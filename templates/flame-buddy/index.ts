import type { Manifold } from 'manifold-3d';
import { defineTemplate, p, type Part } from '@/lib/template';
import type { NoteLike } from '@/lib/notes';

type V3 = [number, number, number];

/** Small seeded generator: the same shape number always gives the same flame. */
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
 * 小火苗: an original little flame companion for the hide-and-seek figures.
 * One teardrop body, a few large curved tongues of flame rising behind it, a
 * glowing patch of the inner colour on its belly, and a sleepy face of two
 * arcs and a small round mouth. Prints upright without support: the body only
 * narrows on the way up, and the tongues lean less than 40°.
 */
export default defineTemplate({
  id: 'flame-buddy',
  name: '小火苗',
  description: '原創的小火焰夥伴：水滴形身體、幾片彎彎的大火舌、肚子上一塊內焰亮斑，表情和配色可以換。直立列印、不用支撐。',
  quick: ['height', 'seed', 'tongues', 'face', 'outerColor', 'innerColor'],
  colorPair: ['outerColor', 'innerColor'],
  params: {
    height: p.number({ label: '身高', unit: 'mm', min: 25, max: 150, step: 1, default: 60, group: '造型', help: '到最高那片火舌的頂端。' }),
    seed: p.integer({ label: '形狀編號', min: 1, max: 999, default: 5, group: '造型', help: '每個編號的火舌彎向和高低都不一樣。' }),
    tongues: p.integer({ label: '火舌數', min: 3, max: 7, default: 5, group: '造型' }),
    plump: p.number({ label: '胖瘦', unit: '%', min: 70, max: 130, step: 5, default: 100, group: '造型' }),
    face: p.select({
      label: '表情', default: 'smile', group: '臉',
      options: [
        { value: 'smile', label: '瞇眼笑（兩道上弧）' },
        { value: 'sleepy', label: '想睡（兩道下弧）' },
        { value: 'dots', label: '小圓點眼' },
        { value: 'none', label: '沒有臉' },
      ],
    }),
    mouth: p.boolean({ label: '小圓嘴', default: true, group: '臉', visibleIf: (v) => v.face !== 'none' }),
    glow: p.boolean({ label: '肚子上的內焰亮斑', default: true, group: '造型' }),
    dish: p.boolean({ label: '小碟子底座', default: false, group: '造型', help: '一個淺碟，小火苗坐在裡面；另一個顏色。' }),
    outerColor: p.color({ label: '外焰顏色', default: '#ff7a59', group: '顏色' }),
    innerColor: p.color({ label: '內焰顏色', default: '#ffe08a', group: '顏色' }),
    faceColor: p.color({ label: '臉的顏色', default: '#4a2f27', group: '顏色', visibleIf: (v) => v.face !== 'none' }),
    dishColor: p.color({ label: '碟子顏色', default: '#6b7280', group: '顏色', visibleIf: (v) => v.dish === true }),
  },

  build: ({ v, M }) => {
    const { Manifold, CrossSection } = M;
    const H = v.height;
    const bodyH = H * 0.66;
    const R = H * 0.27 * (v.plump / 100);
    const z0 = v.dish ? 2.4 : 0;

    // Teardrop: a flat foot, widest a third of the way up, then a long taper to a point.
    const f = (t: number) => (t <= 0.3 ? 0.78 + 0.22 * Math.sin((Math.PI / 2) * (t / 0.3)) : Math.pow(Math.cos((Math.PI / 2) * Math.pow((t - 0.3) / 0.7, 1.25)), 0.85));
    const profile = (r: number, h: number, n = 40) => {
      const pts: [number, number][] = [[0, 0]];
      for (let i = 0; i <= n; i++) pts.push([Math.max(0, r * f(i / n)), (h * i) / n]);
      return CrossSection.ofPolygons([pts], 'NonZero').revolve(72);
    };
    const rOuter = (z: number) => (z < 0 || z > bodyH ? 0 : R * f(z / bodyH));
    let outer: Manifold = profile(R, bodyH);

    // Tongues of flame: tapering, curling arms rising from the upper back half, the middle one tallest.
    const rand = rng(v.seed);
    const sphere = (c: V3, r: number) => Manifold.sphere(Math.max(0.45, r), 20).translate(c);
    const n = v.tongues;
    const tongues: Manifold[] = [];
    for (let i = 0; i < n; i++) {
      const k = n === 1 ? 0 : i / (n - 1) - 0.5; // −0.5 … 0.5 across the back
      const ang = Math.PI / 2 + k * Math.PI * 0.95 + (rand() - 0.5) * 0.2; // behind (+Y), fanned left to right
      const centre = 1 - Math.abs(k) * 2; // 1 in the middle, 0 at the ends
      const baseZ = bodyH * (0.42 + 0.2 * centre + 0.06 * rand());
      const start: V3 = [Math.cos(ang) * rOuter(baseZ) * 0.55, Math.sin(ang) * rOuter(baseZ) * 0.55, baseZ];
      const top = H * (0.72 + 0.28 * centre - 0.05 * rand() * (1 - centre));
      const len = Math.max(H * 0.16, top - baseZ);
      const lean = 0.22 + 0.2 * (1 - centre); // outward lean, in mm per mm of rise (under 40°)
      const curl = (rand() - 0.5) * 0.5 + k * 0.5;
      const r0 = R * (0.34 + 0.12 * centre);
      const steps = 7;
      let prev: Manifold | null = null;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const out = lean * len * u;
        const side = curl * len * 0.22 * Math.sin(Math.PI * u);
        const c: V3 = [start[0] + Math.cos(ang) * out - Math.sin(ang) * side, start[1] + Math.sin(ang) * out + Math.cos(ang) * side, baseZ + len * u];
        // Rounded tips (never thinner than a couple of extrusion widths), so they print and do not snap off.
        const ball = sphere(c, r0 * Math.pow(1 - u, 0.75) + Math.max(0.9, H * 0.016));
        if (prev) tongues.push(Manifold.hull([prev, ball]));
        prev = ball;
      }
    }
    outer = Manifold.union([outer, ...tongues]);
    // Nothing below the foot, nothing above the asked height.
    outer = outer.intersect(Manifold.cube([H * 3, H * 3, H], true).translate([0, 0, H / 2]));

    // The glow: a smaller teardrop pushed forward so a patch of it shows on the belly, 0.8 mm proud.
    const gR = R * 0.7, gH = bodyH * 0.72, gY = -(R * 0.3 + 0.8);
    const rGlow = (z: number) => (z < 0 || z > gH ? 0 : gR * f(z / gH));
    const parts: Part[] = [];
    let inner: Manifold | null = null;
    if (v.glow) {
      inner = profile(gR, gH).translate([0, gY, 0]);
      outer = outer.subtract(inner);
    }
    // The front surface (the most forward of body and glow) at a given x and z.
    const front = (x: number, z: number) => {
      const ro = rOuter(z), ri = v.glow ? rGlow(z) : 0;
      const a = Math.abs(x) < ro ? -Math.sqrt(ro * ro - x * x) : 0;
      const b = Math.abs(x) < ri ? gY - Math.sqrt(ri * ri - x * x) : 0;
      return Math.min(a, b);
    };

    const notes: NoteLike[] = [];
    let face: Manifold | null = null;
    if (v.face !== 'none') {
      const fr = Math.max(0.6, H * 0.018); // stroke radius
      const eyeZ = bodyH * 0.4, eyeX = R * 0.36, eyeW = R * 0.2;
      const dots: Manifold[] = [];
      const bead = (x: number, z: number, r = fr) => Manifold.sphere(r, 16).translate([x, front(x, z), z]);
      for (const sx of [-1, 1]) {
        if (v.face === 'dots') dots.push(bead(sx * eyeX, eyeZ, fr * 1.5));
        else {
          // An arc of beads: up-curved for the smile, down-curved for sleepy.
          const up = v.face === 'smile' ? 1 : -1;
          let prev: Manifold | null = null;
          for (let i = 0; i <= 8; i++) {
            const u = i / 8 - 0.5;
            const ball = bead(sx * eyeX + u * 2 * eyeW, eyeZ + up * eyeW * 0.55 * Math.cos(Math.PI * u));
            if (prev) dots.push(Manifold.hull([prev, ball]));
            prev = ball;
          }
        }
      }
      if (v.mouth) dots.push(bead(0, bodyH * 0.27, fr * 1.25));
      const body = inner ? outer.add(inner) : outer;
      // Where a stroke crosses the edge of the glow it can leave a crumb: keep only real pieces.
      const pieces = Manifold.union(dots).subtract(body).decompose().filter((m) => m.volume() > 0.3);
      face = pieces.length ? Manifold.union(pieces) : null;
      if (fr < 0.8) notes.push({ code: 'flame.small-face', level: 'warn', field: 'height', text: '這個身高的五官很細（線寬不到 1.4 mm），可能印不清楚：把身高調大，或選「沒有臉」' });
    }

    const lift = (m: Manifold) => (z0 ? m.translate([0, 0, z0]) : m);
    parts.push({ name: '外焰', color: v.outerColor, object: '小火苗', solid: lift(outer) });
    if (inner) parts.push({ name: '內焰', color: v.innerColor, object: '小火苗', solid: lift(inner) });
    if (face) parts.push({ name: '臉', color: v.faceColor, object: '小火苗', solid: lift(face) });
    if (v.dish) {
      // A shallow saucer with a low rim; the flame's foot sits on its floor.
      const rd = R * 1.25;
      const dish = Manifold.cylinder(z0, rd, rd, 72).add(Manifold.cylinder(2, rd, rd + 1, 72).subtract(Manifold.cylinder(3, rd - 1.6, rd - 0.6, 72)).translate([0, 0, z0]));
      const all = parts.map((q) => q.solid);
      parts.push({ name: '碟子', color: v.dishColor, object: '小火苗', solid: dish.subtract(Manifold.union(all)) });
    }
    return { parts, notes };
  },
});
