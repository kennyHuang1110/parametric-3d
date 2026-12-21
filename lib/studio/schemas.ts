/*
 * Body fields as ordinary param schemas, so the inspector reuses ParamPanel
 * (number fields, sliders, selects, the model-file field).
 */
import { PROFILE_LABELS } from './sweep';
import { p, type ParamSchema, type Values } from '../template';
import { ROLE_LABELS } from './image-body';
import { FASTENER_LABELS, FIT_LABELS, METRIC_SIZES, type FastenerType, type Fit } from '../hardware';
import { SPLIT_JOIN_LABELS, type SplitJoin } from './split';
import { NO_FINISH, type Body, type Finish, type Pattern, type Shape, type ShapeKind, type Vec3 } from './types';

const len = (label: string, def: number, min = 0.2, max = 320) => p.number({ label, unit: 'mm', min, max, step: 0.5, default: def });

export const SHAPE_SCHEMAS: Record<ShapeKind, ParamSchema> = {
  box: { w: len('寬（X）', 30), d: len('深（Y）', 20), h: len('高（Z）', 10), r: p.number({ label: '直角圓角', unit: 'mm', min: 0, max: 100, step: 0.5, default: 0, help: '四個直立邊的圓角。' }) },
  cylinder: { d: len('直徑', 20), h: len('高', 20), sides: p.integer({ label: '邊數', min: 3, max: 256, default: 64, help: '3 = 三角柱、6 = 六角柱，越多越圓。' }) },
  cone: { d1: len('底部直徑', 20, 0), d2: len('頂部直徑', 0, 0), h: len('高', 20) },
  sphere: { d: len('直徑', 20) },
  torus: { D: len('外徑', 30), d: len('粗細', 6) },
  text: {
    text: p.text({ label: '文字', default: '你好', maxLength: 40 }),
    size: len('字級', 10, 1, 200),
    depth: len('厚度', 2, 0.2, 100),
    spacing: p.number({ label: '字距', unit: 'mm', min: -5, max: 20, step: 0.1, default: 0, help: '每個字之間多留（或少留）的距離。' }),
    bold: p.number({ label: '加粗', unit: 'mm', min: -2, max: 3, step: 0.05, default: 0, help: '筆畫往外長這麼多；負值變細。太粗會把口、O 的內孔填掉，時間軸會提醒。' }),
    arcR: p.number({ label: '弧形半徑', unit: 'mm', min: 0, max: 500, step: 0.5, default: 0, help: '0 = 直的。大於 0 時文字沿著以物件原點為圓心的圓排列，字的中線落在這個半徑上。' }),
    arcSide: { ...p.select({ label: '弧形位置', default: 'top', options: [{ value: 'top', label: '沿圓的上方（字朝外）' }, { value: 'bottom', label: '沿圓的下方（字朝內）' }] }), visibleIf: (v) => Number(v.arcR) > 0 },
    arcTurn: { ...p.number({ label: '弧形轉動', unit: '°', min: -180, max: 180, step: 1, default: 0, help: '把整段弧形繞圓心轉。' }), visibleIf: (v) => Number(v.arcR) > 0 },
    fitW: p.number({ label: '限寬（自動縮小）', unit: 'mm', min: 0, max: 500, step: 1, default: 0, help: '0 = 不限。超過時先縮字距、再縮字級；縮到最小字級還放不下會提醒差多少。弧形文字算的是弧長。' }),
    minSize: { ...len('最小字級', 4, 0.5, 200), visibleIf: (v) => Number(v.fitW) > 0 },
  },
  sketch: {
    mode: p.select({
      label: '做法', default: 'extrude',
      options: [
        { value: 'extrude', label: '擠出（拉高）' },
        { value: 'revolve', label: '旋轉（繞 Y 軸轉一圈）' },
        { value: 'sweep', label: '掃掠（截面沿輪廓走）' },
      ],
      help: '旋轉：草圖 Y 軸變成立起來的軸，只用 X > 0 那一半，適合做杯子、花瓶、把手。掃掠：把第一個輪廓當路徑，一個固定的截面沿著它走，適合理線槽、邊框、把手條。',
    }),
    profile: {
      ...p.select({ label: '截面', default: 'rect', options: (Object.keys(PROFILE_LABELS) as (keyof typeof PROFILE_LABELS)[]).map((value) => ({ value, label: PROFILE_LABELS[value] })) }),
      visibleIf: (v) => v.mode === 'sweep',
    },
    pw: { ...len('截面寬（或直徑）', 6, 0.4, 200), visibleIf: (v) => v.mode === 'sweep' },
    ph: { ...len('截面高', 4, 0.4, 200), visibleIf: (v) => v.mode === 'sweep' && (v.profile === 'rect' || v.profile === 'channel') },
    pwall: { ...len('壁厚', 1.2, 0.4, 20), visibleIf: (v) => v.mode === 'sweep' && (v.profile === 'channel' || v.profile === 'tube') },
    open: { ...p.boolean({ label: '不封閉（最後一點不接回第一點）', default: false, help: '打勾：路徑從第一點走到最後一點就停，兩端是平的。不打勾：繞輪廓一圈。' }), visibleIf: (v) => v.mode === 'sweep' },
    h: { ...len('高度', 10, 0.2, 500), visibleIf: (v) => v.mode === 'extrude' },
    dir: p.select({
      label: '方向', default: 'up',
      options: [
        { value: 'up', label: '往外（+Z）' },
        { value: 'down', label: '往內（−Z）' },
        { value: 'both', label: '兩邊各一半' },
      ],
      visibleIf: (v) => v.mode === 'extrude',
      help: '在面上畫的草圖，挖洞時選「往內」。',
    }),
    taper: p.number({ label: '頂端大小', unit: '%', min: 0, max: 400, step: 1, default: 100, visibleIf: (v) => v.mode === 'extrude', help: '小於 100 會越往上越小（以草圖原點為中心縮）。' }),
    twist: p.number({ label: '扭轉', unit: '°', min: -720, max: 720, step: 5, default: 0, visibleIf: (v) => v.mode === 'extrude' }),
    angle: p.number({ label: '旋轉角度', unit: '°', min: 1, max: 360, step: 1, default: 360, visibleIf: (v) => v.mode === 'revolve' }),
    grow: p.number({ label: '輪廓外擴', unit: 'mm', min: -20, max: 20, step: 0.1, default: 0, visibleIf: (v) => v.mode === 'extrude', help: '整圈往外（正）或往內（負）移動。挖工具槽時填間隙，例如 0.5。' }),
  },
  mesh: {
    ref: p.mesh({ label: '模型檔', help: '檔案只存在這個瀏覽器裡。' }),
    repair: p.select({
      label: '修復', default: 'auto',
      options: [
        { value: 'auto', label: '自動' },
        { value: 'rebuild', label: '一律重建' },
      ],
    }),
    detail: p.integer({ label: '重建細緻度', min: 60, max: 320, default: 160, help: '需要重建時，最長邊切成幾格；又大又方的模型會自動降一點，避免記憶體不足。' }),
  },
  template: {},
  fastener: {
    type: p.select({ label: '種類', default: 'through', options: (Object.keys(FASTENER_LABELS) as FastenerType[]).map((value) => ({ value, label: FASTENER_LABELS[value] })), help: '原點在孔口（放在要鑽的表面上），孔往下挖；沉孔、螺帽槽從表面往下。' }),
    size: { ...p.select({ label: '規格', default: 'M3', options: METRIC_SIZES.map((value) => ({ value, label: value })) }), visibleIf: (v) => v.type !== 'magnet' },
    fit: { ...p.select({ label: '間隙等級', default: 'medium', options: (Object.keys(FIT_LABELS) as Fit[]).map((value) => ({ value, label: FIT_LABELS[value] })), help: 'ISO 273 的通孔大小。' }), visibleIf: (v) => ['through', 'counterbore', 'countersink', 'nut'].includes(String(v.type)) },
    length: { ...len('孔深', 20, 0.5, 300), visibleIf: (v) => v.type !== 'magnet', help: '通孔要比零件厚；熱熔螺母下面是螺絲的導孔。' },
    extra: { ...p.number({ label: '槽再深', unit: 'mm', min: 0, max: 20, step: 0.1, default: 0, help: '沉孔／螺帽槽／螺母孔／磁鐵槽在表格值之外再深一點。' }), visibleIf: (v) => v.type !== 'through' },
    magnetD: { ...len('磁鐵直徑', 6, 1, 40), visibleIf: (v) => v.type === 'magnet' },
    magnetH: { ...len('磁鐵厚', 2, 0.2, 20), visibleIf: (v) => v.type === 'magnet' },
    clearance: p.number({ label: '列印補償（每邊）', unit: 'mm', min: 0, max: 1, step: 0.05, default: 0.1, help: '所有半徑都加上這個值；FDM 的孔通常會小 0.1–0.2 mm。用試片量過再調。' }),
    wall: p.number({ label: '孔邊至少', unit: 'mm', min: 0, max: 20, step: 0.1, default: 1.5, help: '孔和零件外緣之間剩不到這麼多時，時間軸會提醒；0 = 不檢查。' }),
  },
  split: {
    axis: p.select({ label: '切面', default: 'z', options: [{ value: 'z', label: '水平（上下兩半）' }, { value: 'x', label: '垂直，左右兩半（YZ 面）' }, { value: 'y', label: '垂直，前後兩半（XZ 面）' }], help: '切面通過這個物件的位置。' }),
    join: p.select({ label: '接合', default: 'pins', options: (Object.keys(SPLIT_JOIN_LABELS) as SplitJoin[]).map((value) => ({ value, label: SPLIT_JOIN_LABELS[value] })) }),
    count: { ...p.integer({ label: '數量', min: 1, max: 12, default: 2, help: '沿切面的長邊平均分布，離邊一段距離。' }), visibleIf: (v) => v.join !== 'none' },
    pinD: { ...len('定位柱直徑', 3, 1, 20), visibleIf: (v) => v.join === 'pins' },
    pinH: { ...len('定位柱高', 4, 0.5, 30), visibleIf: (v) => v.join === 'pins' },
    magnetD: { ...len('磁鐵直徑', 6, 1, 40), visibleIf: (v) => v.join === 'magnets' },
    magnetH: { ...len('磁鐵厚', 2, 0.2, 20), visibleIf: (v) => v.join === 'magnets' },
    clearance: { ...p.number({ label: '孔的間隙（每邊）', unit: 'mm', min: 0, max: 1, step: 0.05, default: 0.15, help: '對面的孔比柱／磁鐵大這麼多；鬆緊用試片調。' }), visibleIf: (v) => v.join !== 'none' },
    inset: { ...len('離邊', 4, 0, 50), visibleIf: (v) => v.join !== 'none' },
  },
  image: {
    src: p.image({ label: '圖片', color: true, help: '單色：深色（或不透明）的部分是圖形。分色：每個顏色一層。沒上傳時用內建的葉子。' }),
    colors: p.select({
      label: '分色', default: '0',
      options: [{ value: '0', label: '單色（依門檻描輪廓）' }, ...[2, 3, 4, 5, 6, 8].map((n) => ({ value: String(n), label: `最多 ${n} 色（彩色 Logo）` }))],
      help: '分色時把圖片歸成幾個平塗色，每個顏色一層，可各自設定要凸起（另一色）、凹刻、挖穿或不要；相近的顏色會自動併在一起。',
    }),
    minArea: { ...p.number({ label: '忽略小於', unit: 'mm²', min: 0, max: 50, step: 0.5, default: 1, help: '分色時比這個小的碎塊不要（雜點、抗鋸齒邊）。' }), visibleIf: (v) => Number(v.colors) >= 2 },
    threshold: { ...p.number({ label: '門檻', unit: '%', min: 5, max: 95, step: 1, default: 50, help: '深淺超過這個比例才算圖形。有雜點就調高，細線斷掉就調低。' }), visibleIf: (v) => Number(v.colors) < 2 },
    invert: { ...p.boolean({ label: '反相（淺色變圖形）', default: false }), visibleIf: (v) => Number(v.colors) < 2 },
    smooth: p.number({ label: '平滑', unit: 'mm', min: 0, max: 1, step: 0.05, default: 0.1, help: '輪廓的容許誤差，越大鋸齒越少、細節也越少。' }),
    width: len('寬度', 50, 5, 320),
    base: p.select({
      label: '底板', default: 'outline',
      options: [
        { value: 'outline', label: '沿外輪廓做底板' },
        { value: 'none', label: '不要底板（只有凸起的區塊）' },
      ],
    }),
    margin: { ...len('底板外擴', 2.5, 0, 20), visibleIf: (v) => v.base === 'outline', help: '底板比圖形多出來的寬度，也會把相鄰的小塊連起來。' },
    baseH: { ...len('底板厚', 2.4, 0.4, 50), visibleIf: (v) => v.base === 'outline' },
    reliefH: len('浮雕高度', 1.2, 0.2, 50),
    engraveD: { ...len('凹刻深度', 0.6, 0.2, 50), visibleIf: (v) => v.base === 'outline', help: '底板至少留 0.4 mm。' },
    hole: { ...p.number({ label: '吊環孔徑', unit: 'mm', min: 0, max: 20, step: 0.5, default: 4, help: '0 = 不要吊環。吊環接在外輪廓最上方。' }), visibleIf: (v) => v.base === 'outline' },
    inkRole: {
      ...p.select({
        label: '沒點選的深色區塊', default: 'part',
        options: (['part', 'raise', 'flat', 'engrave', 'cut'] as const).map((value) => ({ value, label: ROLE_LABELS[value] })),
        help: '淺色、被圖形圍起來的區塊（像葉脈、字的內圈）預設是平的。點下面的預覽可以一塊一塊改。',
      }),
      visibleIf: (v) => Number(v.colors) < 2,
    },
    reliefColor: { ...p.color({ label: '另一色', default: '#f2c14e' }), visibleIf: (v) => Number(v.colors) < 2 },
  },
};

export function shapeValues(s: Shape): Values {
  const { kind: _kind, ...rest } = s as Shape & { values?: Values };
  void _kind;
  return rest as unknown as Values;
}

export function withShapeValue(s: Shape, key: string, value: unknown): Shape {
  return { ...s, [key]: value } as Shape;
}

/* ---------- Placement ---------- */

const coord = (label: string) => p.number({ label, unit: 'mm', min: -500, max: 500, step: 0.5, default: 0 });
const angle = (label: string) => p.number({ label, unit: '°', min: -180, max: 180, step: 1, default: 0 });
const pct = (label: string) => p.number({ label, unit: '%', min: 1, max: 2000, step: 1, default: 100 });

export const PLACE_SCHEMA: ParamSchema = {
  px: coord('X'),
  py: coord('Y'),
  pz: coord('Z'),
  rx: angle('繞 X 轉'),
  ry: angle('繞 Y 轉'),
  rz: angle('繞 Z 轉'),
  sx: pct('X 縮放'),
  sy: pct('Y 縮放'),
  sz: pct('Z 縮放'),
};

export function placeValues(b: Body): Values {
  return {
    px: b.pos[0], py: b.pos[1], pz: b.pos[2],
    rx: b.rot[0], ry: b.rot[1], rz: b.rot[2],
    sx: b.scale[0] * 100, sy: b.scale[1] * 100, sz: b.scale[2] * 100,
  };
}

export function withPlaceValue(b: Body, key: string, value: number): Partial<Body> {
  const axis = { x: 0, y: 1, z: 2 }[key[1] as 'x' | 'y' | 'z'];
  const set = (v: Vec3, x: number): Vec3 => v.map((c, i) => (i === axis ? x : c)) as Vec3;
  if (key[0] === 'p') return { pos: set(b.pos, value) };
  if (key[0] === 'r') return { rot: set(b.rot, value) };
  return { scale: set(b.scale, value / 100) };
}

/* ---------- Pattern & mirror ---------- */

export const COPY_SCHEMA: ParamSchema = {
  mirror: p.select({
    label: '鏡像', default: 'none',
    options: [
      { value: 'none', label: '不鏡像' },
      { value: 'x', label: '對 YZ 平面（左右）' },
      { value: 'y', label: '對 XZ 平面（前後）' },
      { value: 'z', label: '對 XY 平面（上下）' },
    ],
    help: '以原點為中心，多加一份鏡像。',
  }),
  pattern: p.select({
    label: '陣列', default: 'none',
    options: [
      { value: 'none', label: '不排列' },
      { value: 'linear', label: '直線排列' },
      { value: 'circular', label: '環形排列（繞 Z 軸）' },
      { value: 'grid', label: '格狀排列（X × Y）' },
    ],
  }),
  n: p.integer({ label: '數量', min: 1, max: 100, default: 3, visibleIf: (v) => v.pattern !== 'none', help: '格狀時是 X 方向的個數。' }),
  ny: p.integer({ label: 'Y 方向個數', min: 1, max: 50, default: 2, visibleIf: (v) => v.pattern === 'grid' }),
  dx: { ...coord('每份間隔 X'), default: 20, visibleIf: (v) => v.pattern === 'linear' || v.pattern === 'grid' },
  dy: { ...coord('每份間隔 Y'), visibleIf: (v) => v.pattern === 'linear' || v.pattern === 'grid' },
  dz: { ...coord('每份間隔 Z'), visibleIf: (v) => v.pattern === 'linear' },
  angle: p.number({ label: '總角度', unit: '°', min: -360, max: 360, step: 1, default: 360, visibleIf: (v) => v.pattern === 'circular', help: '360 = 平均繞一圈。' }),
  cx: { ...coord('中心 X'), visibleIf: (v) => v.pattern === 'circular' },
  cy: { ...coord('中心 Y'), visibleIf: (v) => v.pattern === 'circular' },
};

export function copyValues(b: Body): Values {
  const pt = b.pattern;
  return {
    mirror: b.mirror,
    pattern: pt.kind,
    n: pt.kind === 'none' ? 3 : pt.kind === 'grid' ? pt.nx : pt.n,
    ny: pt.kind === 'grid' ? pt.ny : 2,
    dx: pt.kind === 'linear' ? pt.step[0] : pt.kind === 'grid' ? pt.dx : 20,
    dy: pt.kind === 'linear' ? pt.step[1] : pt.kind === 'grid' ? pt.dy : 0,
    dz: pt.kind === 'linear' ? pt.step[2] : 0,
    angle: pt.kind === 'circular' ? pt.angle : 360,
    cx: pt.kind === 'circular' ? pt.center[0] : 0,
    cy: pt.kind === 'circular' ? pt.center[1] : 0,
  };
}

export function withCopyValue(b: Body, key: string, value: unknown): Partial<Body> {
  if (key === 'mirror') return { mirror: value as Body['mirror'] };
  const v = { ...copyValues(b), [key]: value } as Record<string, number | string>;
  const n = Number(v.n);
  const pattern: Pattern =
    v.pattern === 'linear'
      ? { kind: 'linear', n, step: [Number(v.dx), Number(v.dy), Number(v.dz)] }
      : v.pattern === 'circular'
        ? { kind: 'circular', n, angle: Number(v.angle), center: [Number(v.cx), Number(v.cy)] }
        : v.pattern === 'grid'
          ? { kind: 'grid', nx: Math.max(1, n), ny: Math.max(1, Number(v.ny)), dx: Number(v.dx), dy: Number(v.dy) }
          : { kind: 'none' };
  return { pattern };
}

/* ---------- Shell & edges ---------- */

export const FINISH_SCHEMA: ParamSchema = {
  shell: p.number({ label: '抽殼壁厚', unit: 'mm', min: 0, max: 50, step: 0.2, default: 0, help: '0 = 實心。大於 0 就把裡面挖空，只留這個厚度的殼。' }),
  open: p.select({
    label: '開口', default: 'none',
    options: [
      { value: 'none', label: '全封閉' },
      { value: 'top', label: '頂面開口（杯子、盒子）' },
      { value: 'bottom', label: '底面開口（蓋子）' },
    ],
    visibleIf: (v) => Number(v.shell) > 0,
  }),
  edge: p.select({
    label: '邊緣', default: 'none',
    options: [
      { value: 'none', label: '直角' },
      { value: 'round', label: '圓角' },
      { value: 'chamfer', label: '倒角（45°）' },
    ],
    help: '上下兩圈邊。只用在直的擠出：方塊、圓柱、文字、沒有斜度或扭轉的草圖。',
  }),
  edgeSize: p.number({ label: '圓角／倒角大小', unit: 'mm', min: 0.1, max: 100, step: 0.1, default: 1, visibleIf: (v) => v.edge !== 'none' }),
  edgeWhere: p.select({
    label: '哪一圈', default: 'top',
    options: [
      { value: 'top', label: '頂面' },
      { value: 'bottom', label: '底面（貼床那面倒角可防象腳）' },
      { value: 'both', label: '上下都要' },
    ],
    visibleIf: (v) => v.edge !== 'none',
  }),
};

export function finishValues(b: Body): Values {
  return { ...(b.finish ?? NO_FINISH) } as unknown as Values;
}

export function withFinishValue(b: Body, key: string, value: unknown): Partial<Body> {
  return { finish: { ...(b.finish ?? NO_FINISH), [key]: value } as Finish };
}
