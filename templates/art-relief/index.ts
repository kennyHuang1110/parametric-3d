import { defineTemplate, p } from '@/lib/template';
import type { Note } from '@/lib/notes';
import { reliefField, sampleRelief, type FieldOptions } from '@/lib/relief/field';
import { changeNotes, nozzleProblem, planRelief, type ReliefPlan } from '@/lib/relief/plan';
import { buildRelief } from '@/lib/relief/build';
import { levelRows } from '@/lib/relief/complexity';
import { captionOn, reliefExtras, shapeProblem, stripHeight, type ShapeValues } from '@/lib/relief/shape';

/** Most grid cells a build will trace: finer than this the outline work grows without printing any better. */
export const MAX_CELLS = 420_000;

const COLOR_KEYS = ['color1', 'color2', 'color3', 'color4'] as const;
const mm = (v: number) => String(Math.round(v * 100) / 100);

/** The values the layout is worked out from (the editor's preview uses the same function as the build). */
export interface ReliefValues {
  width: number; height: number; detail: number; base: number; relief: number; levels: number;
  nozzle: string; layer: string; firstLayer: number;
  colors: number; color1: string; color2: string; color3: string; color4: string;
  split: string; change1: number; change2: number; change3: number;
  brightness: number; contrast: number; gamma: number; invert: boolean; smooth: number; sharpen: number; transparent: string;
}

/**
 * Size, grid, layer plan and picture options for a set of values. `maxCells`
 * lets the preview work on a smaller grid: the smoothing (given in mm) is
 * scaled to it, so the preview shows the same picture, only coarser.
 */
export function reliefSetup(v: ReliefValues, img: { width: number; height: number }, maxCells = MAX_CELLS): { W: number; H: number; plan: ReliefPlan; notes: Note[]; options: FieldOptions } {
  const notes: Note[] = [];
  const W = v.width;
  const H = v.height > 0 ? v.height : Math.max(10, Math.round(((W * img.height) / img.width) * 100) / 100);
  // Grid: one cell per `detail` mm, coarsened when that would be more cells than a build should trace.
  let cell = v.detail;
  if ((W / cell) * (H / cell) > maxCells) {
    cell = Math.sqrt((W * H) / maxCells);
    if (maxCells === MAX_CELLS) notes.push({ code: 'relief.detail-limited', level: 'info', field: 'detail', text: `這個尺寸用 ${mm(v.detail)} mm 取樣太細，改用 ${mm(cell)} mm`, data: { asked: v.detail, used: cell } });
  }
  const nx = Math.max(8, Math.round(W / cell)), ny = Math.max(8, Math.round(H / cell));
  const colors = COLOR_KEYS.slice(0, v.colors).map((k) => v[k]);
  const { plan, notes: planNotes } = planRelief({
    first: v.firstLayer,
    layer: Number(v.layer),
    base: v.base,
    relief: v.relief,
    levels: v.levels,
    colors,
    changes: v.split === 'manual' ? [v.change1, v.change2, v.change3].slice(0, v.colors - 1) : undefined,
  });
  notes.push(...planNotes);
  const options: FieldOptions = {
    nx, ny,
    brightness: v.brightness, contrast: v.contrast, gamma: v.gamma, invert: v.invert,
    smooth: v.smooth / (W / nx),
    sharpen: v.sharpen,
    transparent: v.transparent === 'cut' ? 'cut' : 'low',
  };
  return { W, H, plan, notes, options };
}

export default defineTemplate({
  id: 'art-relief',
  name: '藝術浮雕',
  description: '圖片做成分層的多色浮雕：越亮的地方越高，每一層只用一個顏色，照高度換色。',
  params: {
    image: p.image({ label: '圖片', group: '圖片', maxSize: 800, help: '會轉成灰階、長邊縮到 800 px；原圖不會被改動。白色最高、黑色最低，透明處理方式可在下面選。' }),
    invert: p.boolean({ label: '反轉明暗', default: false, group: '圖片', help: '白底黑線的圖勾這個，線條就會凸起。' }),
    brightness: p.number({ label: '亮度', min: -100, max: 100, step: 1, default: 0, group: '影像調整' }),
    contrast: p.number({ label: '對比', min: -100, max: 100, step: 1, default: 0, group: '影像調整' }),
    gamma: p.number({ label: 'Gamma', min: 0.3, max: 3, step: 0.05, default: 1, group: '影像調整', help: '大於 1 把中間調拉高，小於 1 壓低。' }),
    smooth: p.number({ label: '平滑', unit: 'mm', min: 0, max: 3, step: 0.05, default: 0.2, group: '影像調整', help: '抹掉雜點和太細的紋路；0 是不平滑。' }),
    sharpen: p.number({ label: '銳化', min: 0, max: 2, step: 0.1, default: 0, group: '影像調整' }),
    transparent: p.select({
      label: '透明的地方', group: '影像調整', default: 'low',
      options: [{ value: 'low', label: '當成最低（保留底板）' }, { value: 'cut', label: '挖掉（底板照圖形裁切）' }],
    }),
    clean: p.number({ label: '去除細線', unit: 'mm', min: 0, max: 2, step: 0.02, default: 0, group: '影像調整', help: '比這個寬度細的線條會拿掉、比這個寬度窄的縫隙會填起來；0 是不處理。' }),
    speck: p.number({ label: '小區域過濾', unit: 'mm²', min: 0, max: 20, step: 0.1, default: 0, group: '影像調整', help: '比這個面積小的孤島和小孔會合併到周圍；0 是全部保留。' }),

    shape: p.select({ label: '外形', group: '外形', default: 'rect', options: [{ value: 'rect', label: '方形' }, { value: 'round', label: '圓角' }, { value: 'circle', label: '圓形（寬高不同是橢圓）' }] }),
    corner: p.number({ label: '圓角半徑', unit: 'mm', min: 0.5, max: 30, step: 0.5, default: 4, group: '外形', visibleIf: (v) => v.shape === 'round' }),
    frame: p.number({ label: '邊框寬', unit: 'mm', min: 0, max: 10, step: 0.2, default: 0, group: '外形', help: '沿著外緣凸起一圈，和圖案最高處一樣高；0 是不要。' }),
    ring: p.select({ label: '吊孔', group: '外形', default: 'none', options: [{ value: 'none', label: '不要' }, { value: 'tab', label: '上方凸耳' }, { value: 'in', label: '板內上方' }] }),
    ringD: p.number({ label: '吊孔直徑', unit: 'mm', min: 2, max: 8, step: 0.5, default: 4, group: '外形', visibleIf: (v) => v.ring !== 'none' }),
    caption: p.text({ label: '下方文字', default: '', maxLength: 24, group: '外形', help: '在圖片下方加一行凸起的字（名牌、鑰匙圈）；留空就不加。', visibleIf: (v) => v.shape !== 'circle' }),
    captionSize: p.number({ label: '字級', unit: 'mm', min: 4, max: 24, step: 0.5, default: 8, group: '外形', help: '太長的字會自動縮小。', visibleIf: (v) => v.shape !== 'circle' && String(v.caption).trim() !== '' }),

    width: p.number({ label: '寬度', unit: 'mm', min: 40, max: 300, step: 1, default: 90, group: '尺寸' }),
    height: p.number({ label: '高度', unit: 'mm', min: 0, max: 300, step: 1, default: 0, group: '尺寸', help: '0 是照圖片比例；填數字會置中裁切圖片。' }),
    base: p.number({ label: '底板厚度', unit: 'mm', min: 0.8, max: 3.2, step: 0.04, default: 1.2, group: '尺寸' }),
    relief: p.number({ label: '浮雕深度', unit: 'mm', min: 0.4, max: 4, step: 0.04, default: 1.6, group: '尺寸' }),
    levels: p.integer({ label: '色階', unit: '級', min: 2, max: 32, default: 8, group: '尺寸', help: '高度分成幾級（含底板面）。2 級就是底板加一層凸起的圖案。最多是浮雕層數加 1。' }),
    detail: p.number({ label: '取樣間距', unit: 'mm', min: 0.15, max: 1, step: 0.05, default: 0.3, group: '尺寸', help: '越小輪廓越細，生成越慢。比噴嘴寬度小一點即可。' }),

    nozzle: p.select({ label: '噴嘴', group: '列印', default: '0.4', options: [{ value: '0.2', label: '0.2 mm' }, { value: '0.4', label: '0.4 mm' }, { value: '0.6', label: '0.6 mm' }] }),
    layer: p.select({ label: '層高', group: '列印', default: '0.2', options: [{ value: '0.08', label: '0.08 mm' }, { value: '0.12', label: '0.12 mm' }, { value: '0.16', label: '0.16 mm' }, { value: '0.2', label: '0.20 mm' }], help: '要和切片軟體的設定一樣，換色才會落在層的交界。' }),
    minFeature: p.number({ label: '最小特徵', unit: 'mm', min: 0, max: 2, step: 0.02, default: 0, group: '列印', help: '印得清楚的最小寬度。0 是自動（噴嘴 × 1.2）；照實際線寬可以自己改。' }),
    firstLayer: p.number({ label: '首層高度', unit: 'mm', min: 0.08, max: 0.4, step: 0.02, default: 0.2, group: '列印', help: '要和切片軟體的首層高度一樣。' }),

    colors: p.integer({ label: '顏色數', unit: '色', min: 2, max: 4, default: 2, group: '顏色' }),
    color1: p.color({ label: '第 1 色（最底）', default: '#1f2d3d', group: '顏色' }),
    color2: p.color({ label: '第 2 色', default: '#f4f1de', group: '顏色' }),
    color3: p.color({ label: '第 3 色', default: '#e9b44c', group: '顏色', visibleIf: (v) => Number(v.colors) >= 3 }),
    color4: p.color({ label: '第 4 色', default: '#c8553d', group: '顏色', visibleIf: (v) => Number(v.colors) >= 4 }),
    split: p.select({ label: '換色高度', group: '顏色', default: 'auto', options: [{ value: 'auto', label: '自動（底板一色，浮雕平均分）' }, { value: 'manual', label: '自己指定' }] }),
    change1: p.number({ label: '第 1 次換色', unit: 'mm', min: 0.1, max: 7.2, step: 0.02, default: 1.2, group: '顏色', help: '從列印面算起的高度。不在層的交界上時會提醒，不會自動改掉。', visibleIf: (v) => v.split === 'manual' }),
    change2: p.number({ label: '第 2 次換色', unit: 'mm', min: 0.1, max: 7.2, step: 0.02, default: 2, group: '顏色', visibleIf: (v) => v.split === 'manual' && Number(v.colors) >= 3 }),
    change3: p.number({ label: '第 3 次換色', unit: 'mm', min: 0.1, max: 7.2, step: 0.02, default: 2.4, group: '顏色', visibleIf: (v) => v.split === 'manual' && Number(v.colors) >= 4 }),
  },
  quick: ['image', 'invert', 'width', 'relief', 'levels', 'colors', 'color1', 'color2', 'color3', 'color4'],
  colorPair: ['color1', 'color2'],
  mergeStl: true,
  fonts: ['noto-sans-tc-bold'],
  fontsIf: (v) => captionOn(v as unknown as ShapeValues),

  validate: (v) => {
    const problem = nozzleProblem(Number(v.nozzle), { first: v.firstLayer, layer: Number(v.layer) });
    if (problem) return problem;
    // A height of 0 follows the picture, which is not known here: judged by the width alone.
    return shapeProblem(v as unknown as ShapeValues, v.width, v.height > 0 ? v.height : v.width) ?? true;
  },

  build: ({ v, M, images, text }) => {
    const img = images.image ?? sampleRelief();
    const { W, H, plan, notes, options } = reliefSetup(v as unknown as ReliefValues, img);
    const field = reliefField(img, options);

    // Smallest thing the nozzle draws cleanly: a line 1.2 nozzles wide (the spec's starting value).
    const feature = v.minFeature > 0 ? v.minFeature : Number(v.nozzle) * 1.2;
    const sv = v as unknown as ShapeValues;
    const problem = shapeProblem(sv, W, H);
    if (problem) throw new Error(problem);
    const extras = reliefExtras(M, sv, W, H, options.transparent === 'cut', (width) => text(v.caption, { size: v.captionSize, fit: { width, minSize: 3 }, notes, field: 'caption' }));
    if (extras) notes.push({ code: 'relief.shape', level: 'info', text: `外形 ${mm(W)} × ${mm(H + stripHeight(sv))} mm${stripHeight(sv) ? `（圖片 ${mm(H)} mm 加文字 ${mm(stripHeight(sv))} mm）` : ''}${v.ring === 'tab' ? '，吊孔凸耳另外高出 ' + mm(v.ringD + 2) + ' mm' : ''}`, data: { w: W, h: H + stripHeight(sv) } });
    const built = buildRelief(M, field, { w: W, h: H }, plan, v.speck, feature * feature, v.clean, feature, extras);
    if (!built.parts.length) throw new Error('這張圖沒有留下任何實體：透明處選「當成最低」，或換一張圖');
    if (built.dropped > 0) notes.push({ code: 'relief.specks-merged', level: 'info', field: 'speck', text: `小區域過濾合併了 ${built.dropped} 個小於 ${mm(v.speck)} mm² 的孤島或小孔`, data: { count: built.dropped, area: v.speck } });
    if (built.tiny > 0) {
      notes.push({
        code: 'relief.tiny',
        level: 'warn',
        field: 'speck',
        text: `有 ${built.tiny} 處孤島或小孔比 ${mm(feature)} × ${mm(feature)} mm 還小，${v.nozzle} mm 噴嘴印不清楚：可以調高「平滑」或「小區域過濾」`,
        data: { count: built.tiny, feature },
      });
    }
    if (built.emptyLevels > 0 && built.emptyLevels >= plan.levels - 1) notes.push({ code: 'relief.flat', level: 'warn', field: 'contrast', text: '調整後整張圖幾乎都在最低一級，沒有浮雕：調亮一點、加對比，或勾「反轉明暗」' });
    const c = built.stats.total;
    if (c.thin > 1) notes.push({ code: 'relief.thin-lines', level: 'warn', field: 'clean', text: `有線條比 ${mm(feature)} mm 細（最多的一級約 ${c.thin.toFixed(1)} mm²），可能印成斷續的細絲：可以調高「去除細線」或「平滑」`, data: { area: c.thin, feature } });
    if (c.gaps > 1) notes.push({ code: 'relief.narrow-gaps', level: 'warn', field: 'clean', text: `有縫隙比 ${mm(feature)} mm 窄（最多的一級約 ${c.gaps.toFixed(1)} mm²），切片時可能填不滿或黏在一起：可以調高「去除細線」`, data: { area: c.gaps, feature } });
    notes.push({
      code: 'relief.complexity',
      level: 'info',
      text: `輪廓總長 ${(c.length / 1000).toFixed(1)} m、單層最多 ${c.maxIslands} 個孤島、${c.levels} 級、換色 ${c.changes} 次`,
      data: { ...c, feature },
      rows: levelRows(built.stats.levels),
    });
    notes.push(...changeNotes(plan));

    return {
      parts: built.parts.map((b) => ({
        name: `第 ${b.index + 1} 色（Z ${b.z0.toFixed(2)}–${b.z1.toFixed(2)}）`,
        color: b.color,
        object: '藝術浮雕',
        solid: b.solid,
      })),
      notes,
    };
  },
});
