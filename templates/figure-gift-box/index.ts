import { defineTemplate, p } from '@/lib/template';
import type { Manifold } from 'manifold-3d';

/*
 * Gift box for a set of hide-and-seek figures: a grid of compartments sized
 * from the figure height, and a sliding lid with the recipient's name.
 *
 * The lid is a dovetail (45° edges) running in grooves cut into the side
 * walls just below the rim; the front wall is cut down so it slides in from
 * the front. Box and lid print as they lie in the preview, no supports.
 */
const WALL = 2.4;
const FLOOR = 1.6;
const DIVIDER = 1.2;
const LID = 1.6; // lid thickness = groove depth at the bottom (45° edges)
const LIP = 1.2; // wall above the groove that holds the lid down
const SLIDE = 0.3; // horizontal gap on each 45° lid edge = how far the lid can lift
const CLEAR = 0.25; // lid length short of the back wall
const R = 3; // outer corner radius

export default defineTemplate({
  id: 'figure-gift-box',
  name: '小人禮盒',
  description: '裝躲貓貓小人的分格禮盒，抽拉式盒蓋上有收禮人的名字，可雙色列印。',
  fonts: ['noto-sans-tc-bold'],
  params: {
    figureHeight: p.number({
      label: '小人身高', unit: 'mm', min: 20, max: 120, step: 1, default: 50, group: '格子',
      help: '和「躲貓貓小人」模板設的身高一樣。格子大小依身高自動算。',
    }),
    cols: p.integer({ label: '橫向格數', min: 1, max: 6, default: 3, group: '格子' }),
    rows: p.integer({ label: '縱向格數', min: 1, max: 4, default: 2, group: '格子' }),
    cellScale: p.number({
      label: '格子大小', unit: '%', min: 80, max: 180, step: 5, default: 100, group: '格子',
      help: '站姿 100% 放得下。推東西、趴著、躺著、爬行、側躺、下腰要 130%；雙手平舉、側踢、單腳平衡要 150%。',
    }),
    name: p.text({ label: '名字', default: '送給你', maxLength: 16, group: '盒蓋' }),
    fontSize: p.number({
      label: '字級', unit: 'mm', min: 5, max: 30, step: 0.5, default: 14, group: '盒蓋',
      help: '太長放不下會自動縮小。',
    }),
    boxColor: p.color({ label: '盒子顏色', default: '#c0392b', group: '顏色' }),
    lidColor: p.color({ label: '盒蓋顏色', default: '#1e8449', group: '顏色' }),
    textColor: p.color({ label: '文字顏色', default: '#f5f0e1', group: '顏色' }),
  },

  build: ({ v, M, text }) => {
    const { Manifold, CrossSection } = M;
    const h = v.figureHeight;
    const k = v.cellScale / 100;
    const cellW = (0.62 * h + 4) * k;
    const cellD = (0.5 * h + 4) * k;
    const innerW = v.cols * cellW + (v.cols - 1) * DIVIDER;
    const innerD = v.rows * cellD + (v.rows - 1) * DIVIDER;
    const W = innerW + 2 * WALL;
    const D = innerD + 2 * WALL;
    const cavityH = h * 1.03 + 3; // tallest pose (arms up) plus room to grab it
    const z0 = FLOOR + cavityH; // groove floor = underside of the lid
    const H = z0 + LID + LIP;

    const rounded = (w: number, d: number, r: number) =>
      CrossSection.square([w - 2 * r, d - 2 * r], true).offset(r, 'Round', 2, 32);

    // Box: shell, cavity, dividers.
    let box = rounded(W, D, R).extrude(H);
    box = box.subtract(rounded(innerW, innerD, 0.8).extrude(H).translate([0, 0, FLOOR]));
    const divs: Manifold[] = [];
    const divH = z0 - 0.4 - FLOOR;
    for (let i = 1; i < v.cols; i++) {
      const x = -innerW / 2 + i * cellW + (i - 0.5) * DIVIDER;
      divs.push(Manifold.cube([DIVIDER, innerD + 0.2, divH + 0.01]).translate([x - DIVIDER / 2, -innerD / 2 - 0.1, FLOOR - 0.01]));
    }
    for (let j = 1; j < v.rows; j++) {
      const y = -innerD / 2 + j * cellD + (j - 0.5) * DIVIDER;
      divs.push(Manifold.cube([innerW + 0.2, DIVIDER, divH + 0.01]).translate([-innerW / 2 - 0.1, y - DIVIDER / 2, FLOOR - 0.01]));
    }
    if (divs.length) box = box.add(Manifold.union(divs));

    // Dovetail groove: LID wider than the cavity on each side at the bottom,
    // flush with it at the top (45°). Runs from the front face to the back
    // inner wall.
    const dovetail = (wBottom: number, wTop: number, t: number, len: number) => {
      const slab = (w: number, z: number) => Manifold.cube([w, len, 0.001]).translate([-w / 2, 0, z]);
      return Manifold.hull([slab(wBottom, 0), slab(wTop, t - 0.001)]);
    };
    const groove = dovetail(innerW + 2 * LID, innerW, LID, D / 2 + innerD / 2 + 1).translate([0, -D / 2 - 1, z0]);
    // Front wall cut down to the groove so the lid can slide in.
    const slot = Manifold.cube([innerW + 2 * LID, WALL + 2, H]).translate([-(innerW + 2 * LID) / 2, -D / 2 - 1, z0]);
    box = box.subtract(groove).subtract(slot);

    // Lid: dovetail minus clearance, front edge flush with the box front.
    const lidLen = WALL + innerD - CLEAR;
    const lidT = LID - 0.2;
    const lidBottom = innerW + 2 * LID - 2 * SLIDE;
    let lid = dovetail(lidBottom, lidBottom - 2 * lidT, lidT, lidLen);
    // Finger ridge across the front edge to pull it open.
    const ridgeW = innerW * 0.5;
    lid = lid.add(
      Manifold.hull([
        Manifold.cube([ridgeW, 2.4, 0.001]).translate([-ridgeW / 2, 1, lidT]),
        Manifold.cube([ridgeW, 1, 0.001]).translate([-ridgeW / 2, 1.7, lidT + 1]),
      ]),
    );

    // Name, centred on the lid behind the ridge; shrinks to fit.
    const parts = [{ name: '禮盒', color: v.boxColor, object: '禮盒', solid: box }];
    const lidParts = [{ name: '盒蓋', color: v.lidColor, object: '盒蓋', solid: lid }];
    let label = text(v.name, { size: v.fontSize });
    if (!label.isEmpty()) {
      const b = label.bounds();
      const availW = innerW - 6, availD = lidLen - 4.4 - 4;
      const s = Math.min(1, availW / (b.max[0] - b.min[0]), availD / (b.max[1] - b.min[1]));
      label = label
        .translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2])
        .scale([s, s])
        // Letters read from the front edge (the side you pull).
        .translate([0, 4.4 + (lidLen - 4.4) / 2]);
      lidParts.push({ name: '文字', color: v.textColor, object: '盒蓋', solid: label.extrude(0.8).translate([0, 0, lidT]) });
    }

    // Layout: lid beside the box, front edge toward -Y like the box.
    const dx = W / 2 + 6 + innerW / 2 + LID;
    for (const lp of lidParts) parts.push({ ...lp, solid: lp.solid.translate([dx, -D / 2, 0]) });
    return { parts };
  },
});
