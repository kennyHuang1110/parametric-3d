import { defineTemplate, p } from '@/lib/template';
import type { CrossSection, Manifold } from 'manifold-3d';
import { paletteParams, resolvePalette } from '@/lib/palette';

/*
 * Perpetual desk calendar: two digit cubes (0-5 and 0,1,2,6,7,8; the 6 turns
 * upside down for 9) spell 01-31; three square month bars carry four months
 * each. The stand holds a month bar in a front trough and the two cubes on a
 * step behind it, cube bottoms level with the bar top.
 */
const CHAMFER = 1.2;
const DEPTH = 1; // engraving / inlay depth
const FIT = 0.4; // clearance around the bar and cubes in the stand
const FLOOR = 3;
const RIM = 4;

const DIGITS = [
  ['0', '1', '2', '3', '4', '5'],
  ['0', '1', '2', '6', '7', '8'],
];
const MONTHS: Record<string, string[]> = {
  zh: ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'],
  num: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
  en: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
};

export default defineTemplate({
  id: 'desk-calendar',
  name: '萬年曆方塊',
  description: '兩顆數字方塊排出 1–31 日，三根月份條各四個月，附底座。可單色刻字或雙色嵌字。',
  fonts: ['noto-sans-tc-bold'],
  params: {
    cube: p.number({ label: '方塊邊長', unit: 'mm', min: 20, max: 50, step: 1, default: 30, group: '尺寸' }),
    months: p.select({
      label: '月份寫法', default: 'zh', group: '文字',
      options: [
        { value: 'zh', label: '一月、二月…' },
        { value: 'num', label: '1月、2月…' },
        { value: 'en', label: 'JAN、FEB…' },
      ],
    }),
    textStyle: p.select({
      label: '文字效果', default: 'engrave', group: '文字',
      options: [
        { value: 'engrave', label: '刻字（單色，最省料）' },
        { value: 'inlay', label: '嵌字（雙色，表面平整）' },
      ],
      help: '嵌字在方塊四個側面，幾乎每一層都要換色，換料時間和廢料會多很多。',
    }),
    name: p.text({ label: '底座正面的字', default: '', maxLength: 16, group: '文字', placeholder: '留空就不刻' }),
    layout: p.select({
      label: '顯示', default: 'print', group: '尺寸',
      options: [
        { value: 'print', label: '列印擺放（匯出用這個）' },
        { value: 'display', label: '擺好的樣子（預覽）' },
      ],
    }),
    ...paletteParams,
  },

  build: ({ v, M, text }) => {
    const { Manifold } = M;
    const col = resolvePalette(v);
    const a = v.cube;
    const b = Math.round(a * 0.55); // month bar side
    const L = 2 * a + 2; // month bar length = two cubes and a gap

    const chamfered = (x: number, y: number, z: number) => {
      const c = CHAMFER;
      return Manifold.hull([
        Manifold.cube([x, y - 2 * c, z - 2 * c], true),
        Manifold.cube([x - 2 * c, y, z - 2 * c], true),
        Manifold.cube([x - 2 * c, y - 2 * c, z], true),
      ]);
    };
    /** Centre a text outline and scale it down to fit w × h. */
    const fit = (cs: CrossSection, w: number, h: number) => {
      const bb = cs.bounds();
      const k = Math.min(w / (bb.max[0] - bb.min[0]), h / (bb.max[1] - bb.min[1]));
      return cs.translate([-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2]).scale([k, k]);
    };
    /** Text cut for the +Z face at height `at`, DEPTH deep. */
    const cutAt = (cs: CrossSection, at: number) => cs.extrude(DEPTH + 1).translate([0, 0, at - DEPTH]);

    type Obj = { body: Manifold; ink: Manifold[] };
    const mark = (o: Obj, cut: Manifold) => {
      if (v.textStyle === 'inlay') o.ink.push(cut.intersect(o.body));
      o.body = o.body.subtract(cut);
    };

    // Digit cubes. Face order: front, right, back, left, top, bottom.
    const faceRot = (m: Manifold, k: number) =>
      k === 4 ? m : k === 5 ? m.rotate([180, 0, 0]) : m.rotate([90, 0, 0]).rotate([0, 0, [0, 90, 180, -90][k]]);
    const cubes: Obj[] = DIGITS.map((digits) => {
      const o: Obj = { body: chamfered(a, a, a), ink: [] };
      const cuts = digits.map((d, k) => {
        const cs = fit(text(d, { size: a }), a * 0.62, a * 0.62);
        return faceRot(cutAt(cs, a / 2), k);
      });
      mark(o, Manifold.union(cuts));
      return o;
    });

    // Month bars: four faces around the long (X) axis; face k turns to the
    // front with rotate([-90k, 0, 0]).
    const names = MONTHS[v.months];
    const bars: Obj[] = [0, 1, 2].map((i) => {
      const o: Obj = { body: chamfered(L, b, b), ink: [] };
      const cuts = [0, 1, 2, 3].map((k) => {
        const cs = fit(text(names[i * 4 + k], { size: b }), L - 8, b * 0.6);
        return cutAt(cs, b / 2).rotate([90 + 90 * k, 0, 0]);
      });
      mark(o, Manifold.union(cuts));
      return o;
    });

    // Stand. Front at y = 0: a ledge (deeper when it carries the name), the
    // trough for one bar, then the step for the cubes, their bottoms level
    // with the bar top. The ledge stays low so the month text shows.
    const label = text(v.name, { size: 10 });
    const ledge = label.isEmpty() ? 3 : 16;
    const W = L + 2 * RIM;
    const troughD = b + FIT;
    const yStep = ledge + troughD;
    const frontH = FLOOR + Math.max(2.5, 0.15 * b);
    const stepH = FLOOR + b + 1.5; // 1.5 mm pocket for the cubes
    const D = yStep + a + FIT + 3;
    let stand = Manifold.union([
      Manifold.cube([W, yStep, frontH]),
      Manifold.cube([W, D - yStep, stepH]).translate([0, yStep, 0]),
    ]).translate([-W / 2, 0, 0]);
    stand = stand.subtract(Manifold.cube([L + FIT, troughD, 100]).translate([-(L + FIT) / 2, ledge, FLOOR]));
    stand = stand.subtract(Manifold.cube([2 * a + 1 + FIT, a + FIT, 10]).translate([-(2 * a + 1 + FIT) / 2, yStep + 1.5, stepH - 1.5]));
    const standObj: Obj = { body: stand, ink: [] };
    if (!label.isEmpty()) {
      // On top of the ledge, reading from the front.
      const cs = fit(label, W - 10, ledge - 6);
      mark(standObj, cutAt(cs.translate([0, ledge / 2]), frontH));
    }

    // Place everything.
    const parts: { name: string; color: string; object: string; solid: Manifold }[] = [];
    const add = (name: string, o: Obj, color: string, place: (m: Manifold) => Manifold) => {
      parts.push({ name, color, object: name, solid: place(o.body) });
      if (o.ink.length) parts.push({ name: `${name} 文字`, color: col.ink, object: name, solid: place(Manifold.union(o.ink)) });
    };
    add('底座', standObj, col.body, (m) => m);
    // Text on the stand sits on the body colour, so it uses the accent.
    const standInk = parts.find((pt) => pt.name === '底座 文字');
    if (standInk) standInk.color = col.accent;

    if (v.layout === 'display') {
      const cubeY = yStep + 1.5 + (a + FIT) / 2, cubeZ = FLOOR + b + a / 2;
      // Shows 十二月 12: cube A's right face (1) and cube B's back face (2) to the front.
      add('日期方塊 A', cubes[0], col.accent, (m) => m.rotate([0, 0, -90]).translate([-(a + 1) / 2, cubeY, cubeZ]));
      add('日期方塊 B', cubes[1], col.accent, (m) => m.rotate([0, 0, 180]).translate([(a + 1) / 2, cubeY, cubeZ]));
      add('月份條 3', bars[2], col.accent, (m) => m.rotate([90, 0, 0]).translate([0, ledge + troughD / 2, FLOOR + b / 2]));
      // The two spare bars lie behind the stand.
      add('月份條 1', bars[0], col.accent, (m) => m.translate([0, D + 6 + b / 2, b / 2]));
      add('月份條 2', bars[1], col.accent, (m) => m.translate([0, D + 12 + 1.5 * b, b / 2]));
    } else {
      let y = D + 8;
      add('日期方塊 A', cubes[0], col.accent, (m) => m.translate([-(a + 6) / 2, y + a / 2, a / 2]));
      add('日期方塊 B', cubes[1], col.accent, (m) => m.translate([(a + 6) / 2, y + a / 2, a / 2]));
      y += a + 8;
      for (let i = 0; i < 3; i++) {
        add(`月份條 ${i + 1}`, bars[i], col.accent, (m) => m.translate([0, y + b / 2, b / 2]));
        y += b + 6;
      }
    }
    return { parts };
  },
});
