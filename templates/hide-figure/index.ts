import { defineTemplate, p } from '@/lib/template';
import type { Manifold } from 'manifold-3d';

/*
 * Little faceless figure for hiding around the house: big round head, smooth
 * capsule limbs, a handful of poses. Built in "figure units" (standing height
 * = 1), then scaled to mm. Z up, the figure faces -Y.
 *
 * Directions are [yaw, pitch] in degrees: yaw 0 = forward (-Y), 90 = +X,
 * 180 = back; pitch is measured from straight down (0 = down, 90 =
 * horizontal, 180 = up).
 */

type V3 = [number, number, number];
type Dir = [number, number];
/**
 * A limb is either two directions (upper, lower segment), or a target point
 * for the hand/foot plus a pole direction the elbow/knee bends toward (IK).
 */
type Limb = { upper: Dir; lower: Dir } | { target: V3; pole: V3 };

interface Pose {
  label: string;
  pelvis: V3;
  torso: Dir;
  head?: Dir; // defaults to the torso direction
  armL: Limb; // -X side
  armR: Limb; // +X side
  legL: Limb;
  legR: Limb;
  /**
   * Which surface to flatten for gluing: 'feet' levels both feet then flattens
   * the soles; 'floor' just flattens whatever is lowest (butt, belly, hands).
   */
  contact: 'feet' | 'floor' | 'seat' | 'grip' | 'none';
  /** Prop printed as a second part (own color in 3MF). */
  prop?: 'rope' | 'magnifier' | 'umbrella' | 'flag' | 'book' | 'rod' | 'box' | 'balloon';
}

const POSES: Record<string, Pose> = {
  wave: {
    label: '揮手站立',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    armL: { upper: [-90, 18], lower: [-80, 12] },
    armR: { upper: [90, 135], lower: [60, 168] },
    legL: { upper: [-90, 6], lower: [-90, 3] },
    legR: { upper: [90, 6], lower: [90, 3] },
    contact: 'feet',
  },
  peek: {
    label: '探頭偷看',
    pelvis: [0, 0, 0.42],
    torso: [90, 155],
    head: [90, 145],
    armL: { upper: [10, 60], lower: [40, 100] },
    armR: { upper: [50, 70], lower: [20, 95] },
    legL: { upper: [-90, 8], lower: [-90, 3] },
    legR: { upper: [90, 14], lower: [90, 4] },
    contact: 'feet',
  },
  sit: {
    label: '坐在邊緣（腿垂下）',
    pelvis: [0, 0, 0.5],
    torso: [180, 172],
    armL: { upper: [-105, 22], lower: [-115, 25] },
    armR: { upper: [105, 22], lower: [115, 25] },
    legL: { upper: [-6, 90], lower: [0, 4] },
    legR: { upper: [6, 90], lower: [0, 8] },
    contact: 'seat',
  },
  hang: {
    label: '吊在邊緣（附黏貼片）',
    pelvis: [0, 0, 0.5],
    torso: [0, 180],
    armL: { upper: [-70, 166], lower: [-40, 176] },
    armR: { upper: [70, 166], lower: [40, 176] },
    legL: { upper: [-90, 6], lower: [180, 14] },
    legR: { upper: [90, 6], lower: [180, 22] },
    contact: 'grip',
  },
  push: {
    label: '推東西',
    pelvis: [0, 0, 0.4],
    torso: [0, 138],
    head: [0, 150],
    armL: { upper: [-12, 96], lower: [-4, 92] },
    armR: { upper: [12, 96], lower: [4, 92] },
    legL: { upper: [0, 32], lower: [180, 8] },
    legR: { upper: [180, 24], lower: [180, 34] },
    contact: 'feet',
  },
  crouch: {
    label: '抱頭蹲下',
    pelvis: [0, 0, 0.24],
    torso: [0, 155],
    head: [0, 160],
    armL: { upper: [-80, 150], lower: [60, 120] },
    armR: { upper: [80, 150], lower: [-60, 120] },
    legL: { upper: [-15, 100], lower: [180, 18] },
    legR: { upper: [15, 100], lower: [180, 18] },
    contact: 'feet',
  },
  hug: {
    label: '抱膝坐',
    pelvis: [0, 0, 0.075],
    torso: [180, 165],
    armL: { upper: [-25, 60], lower: [70, 95] },
    armR: { upper: [25, 60], lower: [-70, 95] },
    legL: { upper: [-10, 150], lower: [0, 30] },
    legR: { upper: [10, 150], lower: [0, 30] },
    contact: 'floor',
  },
  lie: {
    label: '趴著托腮',
    pelvis: [0, 0, 0.075],
    torso: [0, 100],
    head: [0, 155],
    armL: { upper: [-20, 40], lower: [10, 150] },
    armR: { upper: [20, 40], lower: [-10, 150] },
    legL: { upper: [180, 92], lower: [175, 140] },
    legR: { upper: [180, 92], lower: [185, 120] },
    contact: 'floor',
  },
  handstand: {
    label: '倒立',
    pelvis: [0, 0, 0.6],
    torso: [0, 0],
    armL: { upper: [-90, 30], lower: [-80, 2] },
    armR: { upper: [90, 30], lower: [80, 2] },
    legL: { upper: [-90, 172], lower: [-90, 178] },
    legR: { upper: [90, 160], lower: [0, 115] },
    contact: 'floor',
  },
  rope: {
    label: '爬繩子',
    pelvis: [0, 0.02, 0.6],
    torso: [0, 180],
    head: [180, 165],
    armL: { target: [-0.005, -0.17, 1.02], pole: [-1, 0, -0.2] },
    armR: { target: [0.005, -0.17, 0.86], pole: [1, 0, -0.4] },
    legL: { target: [-0.02, -0.17, 0.3], pole: [-0.5, -1, 0.3] },
    legR: { upper: [20, 15], lower: [5, 5] },
    contact: 'none',
    prop: 'rope',
  },
  magnifier: {
    label: '拿放大鏡',
    pelvis: [0, 0, 0.43],
    torso: [0, 165],
    head: [0, 145],
    armL: { target: [-0.06, 0.1, 0.5], pole: [-1, 0.3, 0] },
    armR: { upper: [0, 90], lower: [0, 90] }, // replaced: the hand holds the handle
    legL: { upper: [-90, 6], lower: [-90, 3] },
    legR: { upper: [90, 10], lower: [90, 3] },
    contact: 'feet',
    prop: 'magnifier',
  },
  wallsit: {
    label: '靠牆坐',
    pelvis: [0, 0, 0.075],
    torso: [180, 168],
    head: [0, 180],
    armL: { target: [-0.08, -0.14, 0.13], pole: [-1, 0, 0.2] },
    armR: { target: [0.08, -0.14, 0.13], pole: [1, 0, 0.2] },
    legL: { upper: [-6, 88], lower: [-3, 90] },
    legR: { upper: [6, 88], lower: [3, 92] },
    contact: 'floor',
  },
  supine: {
    label: '躺著翹腳',
    pelvis: [0, 0, 0.075],
    torso: [180, 90],
    head: [180, 120],
    armL: { target: [-0.07, 0.4, 0.05], pole: [-1, 0, 0.5] },
    armR: { target: [0.07, 0.4, 0.05], pole: [1, 0, 0.5] },
    legL: { target: [-0.05, -0.3, 0.04], pole: [0, 0, 1] },
    legR: { target: [0, -0.33, 0.3], pole: [0, 0, 1] },
    contact: 'floor',
  },
  akimbo: {
    label: '叉腰',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    head: [0, 172],
    armL: { target: [-0.1, 0.005, 0.47], pole: [-1, 0.2, 0] },
    armR: { target: [0.1, 0.005, 0.47], pole: [1, 0.2, 0] },
    legL: { upper: [-90, 9], lower: [-90, 4] },
    legR: { upper: [90, 9], lower: [90, 4] },
    contact: 'feet',
  },
  think: {
    label: '托腮思考',
    pelvis: [0, 0, 0.43],
    torso: [0, 176],
    head: [25, 160],
    armL: { target: [0.07, -0.07, 0.52], pole: [-0.4, -0.3, -1] },
    armR: { target: [0.05, -0.1, 0.74], pole: [0.5, -0.2, -1] },
    legL: { upper: [-90, 5], lower: [-90, 2] },
    legR: { upper: [70, 8], lower: [90, 4] },
    contact: 'feet',
  },
  stretch: {
    label: '伸懶腰',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    head: [180, 160],
    armL: { upper: [-90, 150], lower: [-80, 168] },
    armR: { upper: [90, 150], lower: [80, 168] },
    legL: { upper: [-90, 7], lower: [-90, 3] },
    legR: { upper: [90, 7], lower: [90, 3] },
    contact: 'feet',
  },
  run: {
    label: '奔跑',
    pelvis: [0, 0, 0.41],
    torso: [0, 162],
    head: [0, 170],
    armL: { upper: [190, 45], lower: [180, 100] },
    armR: { upper: [-10, 55], lower: [0, 140] },
    legL: { upper: [0, 75], lower: [0, 15] },
    legR: { upper: [180, 18], lower: [180, 6] },
    contact: 'floor',
  },
  crossleg: {
    label: '盤腿坐',
    pelvis: [0, 0, 0.075],
    torso: [0, 174],
    armL: { target: [-0.04, -0.13, 0.13], pole: [-1, 0, -0.3] },
    armR: { target: [0.04, -0.13, 0.13], pole: [1, 0, -0.3] },
    legL: { target: [0.07, -0.11, 0.035], pole: [-1, 0, 0] },
    legR: { target: [-0.07, -0.15, 0.065], pole: [1, 0, 0] },
    contact: 'floor',
  },
  bow: {
    label: '鞠躬',
    pelvis: [0, 0.03, 0.42],
    torso: [0, 130],
    head: [0, 120],
    // Hands on the front of the thighs, elbows tucked back along the body.
    armL: { target: [-0.075, -0.05, 0.33], pole: [-0.3, 0.6, 0.3] },
    armR: { target: [0.075, -0.05, 0.33], pole: [0.3, 0.6, 0.3] },
    legL: { upper: [-90, 4], lower: [-90, 2] },
    legR: { upper: [90, 4], lower: [90, 2] },
    contact: 'feet',
  },
  umbrella: {
    label: '撐傘',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    head: [180, 172],
    armL: { upper: [-90, 12], lower: [-80, 10] },
    armR: { target: [0.1, -0.13, 0.6], pole: [1, 0.3, -0.5] },
    legL: { upper: [-90, 6], lower: [-90, 3] },
    legR: { upper: [90, 6], lower: [90, 3] },
    contact: 'feet',
    prop: 'umbrella',
  },
  flag: {
    label: '拿旗子',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    head: [20, 172],
    armL: { target: [-0.1, 0.005, 0.47], pole: [-1, 0.2, 0] },
    armR: { target: [0.17, -0.05, 0.93], pole: [1, 0, -0.3] },
    legL: { upper: [-90, 8], lower: [-90, 3] },
    legR: { upper: [90, 8], lower: [90, 3] },
    contact: 'feet',
    prop: 'flag',
  },
  salute: {
    label: '敬禮',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    armL: { upper: [-90, 6], lower: [-90, 4] },
    armR: { target: [0.07, -0.1, 0.88], pole: [1, -0.2, 0] },
    legL: { upper: [-90, 3], lower: [-90, 2] },
    legR: { upper: [90, 3], lower: [90, 2] },
    contact: 'feet',
  },
  point: {
    label: '指向前方',
    pelvis: [0, 0, 0.43],
    torso: [0, 177],
    head: [0, 175],
    armL: { target: [-0.1, 0.005, 0.47], pole: [-1, 0.2, 0] },
    armR: { upper: [12, 100], lower: [8, 96] },
    legL: { upper: [-90, 6], lower: [-90, 3] },
    legR: { upper: [30, 12], lower: [90, 3] },
    contact: 'feet',
  },
  count: {
    label: '摀眼數數',
    pelvis: [0, 0, 0.43],
    torso: [0, 176],
    head: [0, 165],
    armL: { target: [-0.04, -0.16, 0.8], pole: [-1, -0.3, -0.8] },
    armR: { target: [0.04, -0.16, 0.8], pole: [1, -0.3, -0.8] },
    legL: { upper: [-90, 4], lower: [-90, 2] },
    legR: { upper: [90, 4], lower: [90, 2] },
    contact: 'feet',
  },
  kneel: {
    label: '跪坐',
    pelvis: [0, 0, 0.145],
    torso: [0, 180],
    armL: { target: [-0.06, -0.12, 0.13], pole: [-1, 0.3, -0.3] },
    armR: { target: [0.06, -0.12, 0.13], pole: [1, 0.3, -0.3] },
    legL: { target: [-0.05, 0.02, 0.04], pole: [0, -1, 0] },
    legR: { target: [0.05, 0.02, 0.04], pole: [0, -1, 0] },
    contact: 'floor',
  },
  crawl: {
    label: '爬行',
    pelvis: [0, 0.1, 0.26],
    torso: [0, 95],
    head: [0, 125],
    armL: { target: [-0.1, -0.14, 0.03], pole: [0, 1, 0] },
    armR: { target: [0.1, -0.14, 0.03], pole: [0, 1, 0] },
    legL: { upper: [-5, 3], lower: [180, 88] },
    legR: { upper: [5, 3], lower: [180, 88] },
    contact: 'floor',
  },
  read: {
    label: '坐著看書',
    pelvis: [0, 0, 0.075],
    torso: [180, 172],
    head: [0, 150],
    armL: { target: [-0.1, -0.165, 0.29], pole: [-1, 0, -0.5] },
    armR: { target: [0.1, -0.165, 0.29], pole: [1, 0, -0.5] },
    legL: { upper: [-6, 88], lower: [-3, 90] },
    legR: { upper: [6, 88], lower: [3, 90] },
    contact: 'floor',
    prop: 'book',
  },
  sneak: {
    label: '躡手躡腳',
    pelvis: [0, 0, 0.38],
    torso: [0, 160],
    head: [0, 165],
    armL: { target: [-0.06, -0.2, 0.6], pole: [-1, 0.3, 0.3] },
    armR: { target: [0.06, -0.2, 0.6], pole: [1, 0.3, 0.3] },
    legL: { upper: [0, 25], lower: [0, 3] },
    legR: { upper: [180, 20], lower: [180, 25] },
    contact: 'feet',
  },
  sleep: {
    label: '側躺睡覺',
    pelvis: [0, 0, 0.12],
    torso: [90, 92],
    armL: { target: [0.12, -0.2, 0.06], pole: [0, -1, 0.2] },
    armR: { target: [0.3, -0.15, 0.035], pole: [-1, -0.3, 0] },
    legL: { target: [-0.15, -0.15, 0.1], pole: [0, -1, 0.3] },
    legR: { target: [-0.2, -0.1, 0.04], pole: [0, -1, 0] },
    contact: 'floor',
  },
  balance: {
    label: '單腳平衡',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    armL: { upper: [-90, 95], lower: [-90, 92] },
    armR: { upper: [90, 95], lower: [90, 92] },
    legL: { upper: [-90, 3], lower: [-90, 2] },
    legR: { upper: [0, 95], lower: [0, 5] },
    contact: 'floor',
  },
  fishing: {
    label: '坐邊緣釣魚',
    pelvis: [0, 0, 0.5],
    torso: [180, 172],
    armL: { target: [-0.02, -0.15, 0.58], pole: [-1, 0, -0.5] },
    armR: { target: [0.03, -0.18, 0.61], pole: [1, 0, -0.5] },
    legL: { upper: [-6, 90], lower: [0, 4] },
    legR: { upper: [6, 90], lower: [0, 8] },
    contact: 'seat',
    prop: 'rod',
  },
  carry: {
    label: '搬箱子',
    pelvis: [0, 0, 0.43],
    torso: [180, 175],
    armL: { target: [-0.105, -0.17, 0.52], pole: [-1, 0.3, -0.5] },
    armR: { target: [0.105, -0.17, 0.52], pole: [1, 0.3, -0.5] },
    legL: { upper: [-90, 8], lower: [-90, 3] },
    legR: { upper: [90, 8], lower: [90, 3] },
    contact: 'feet',
    prop: 'box',
  },
  balloon: {
    label: '拿氣球',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    head: [180, 165],
    armL: { upper: [-90, 14], lower: [-80, 10] },
    armR: { target: [0.15, -0.05, 0.85], pole: [1, 0, -0.3] },
    legL: { upper: [-90, 6], lower: [-90, 3] },
    legR: { upper: [90, 6], lower: [90, 3] },
    contact: 'feet',
    prop: 'balloon',
  },
  hurdler: {
    label: '伸腿坐（手靠膝蓋）',
    pelvis: [0, 0, 0.075],
    torso: [0, 178],
    armL: { target: [-0.16, 0.02, 0.03], pole: [-1, 0.5, 0] },
    armR: { target: [0.12, -0.15, 0.22], pole: [1, 0.3, 0] },
    legL: { upper: [-35, 88], lower: [-35, 90] },
    legR: { target: [0.07, -0.17, 0.04], pole: [0.3, -0.2, 1] },
    contact: 'floor',
  },
  sumo: {
    label: '蹲馬步',
    pelvis: [0, 0, 0.2],
    torso: [0, 180],
    armL: { upper: [-90, 70], lower: [-90, 10] },
    armR: { upper: [90, 70], lower: [90, 10] },
    legL: { upper: [-90, 80], lower: [-90, 2] },
    legR: { upper: [90, 80], lower: [90, 2] },
    contact: 'feet',
  },
  sidekick: {
    label: '側踢',
    pelvis: [0, 0, 0.43],
    torso: [90, 155],
    armL: { upper: [-90, 125], lower: [-90, 130] },
    armR: { upper: [90, 100], lower: [90, 95] },
    legL: { upper: [-90, 95], lower: [-90, 92] },
    legR: { upper: [0, 3], lower: [0, 2] },
    contact: 'floor',
  },
  tpose: {
    label: '雙手平舉',
    pelvis: [0, 0, 0.43],
    torso: [0, 180],
    armL: { upper: [-90, 90], lower: [-90, 92] },
    armR: { upper: [90, 90], lower: [90, 92] },
    legL: { upper: [-90, 2], lower: [-90, 1] },
    legR: { upper: [90, 2], lower: [90, 1] },
    contact: 'feet',
  },
  bridge: {
    label: '下腰',
    pelvis: [0, 0, 0.33],
    torso: [180, 70],
    head: [180, 20],
    armL: { target: [-0.1, 0.36, 0.03], pole: [0, 1, 0] },
    armR: { target: [0.1, 0.36, 0.03], pole: [0, 1, 0] },
    legL: { target: [-0.08, -0.25, 0.035], pole: [0, -1, 1] },
    legR: { target: [0.08, -0.25, 0.035], pole: [0, -1, 1] },
    contact: 'floor',
  },
  fold: {
    label: '彎腰摸地',
    pelvis: [0, 0, 0.43],
    torso: [0, 45],
    head: [0, 25],
    armL: { target: [-0.07, -0.2, 0.03], pole: [-0.3, 0, 1] },
    armR: { target: [0.07, -0.2, 0.03], pole: [0.3, 0, 1] },
    legL: { upper: [-90, 3], lower: [-90, 2] },
    legR: { upper: [90, 3], lower: [90, 2] },
    contact: 'floor',
  },
  curl: {
    label: '縮成一團',
    pelvis: [0, 0, 0.12],
    torso: [90, 100],
    head: [60, 110],
    armL: { target: [0.06, -0.24, 0.17], pole: [0, -0.5, 1] },
    armR: { target: [0.06, -0.24, 0.07], pole: [0, -0.5, -1] },
    legL: { target: [-0.05, -0.18, 0.17], pole: [1, -0.5, 0] },
    legR: { target: [-0.05, -0.18, 0.05], pole: [1, -0.5, 0] },
    contact: 'floor',
  },
};

const PROP_NAMES = { rope: '繩子', magnifier: '放大鏡', umbrella: '雨傘', flag: '旗子', book: '書', rod: '釣竿', box: '箱子', balloon: '氣球' } as const;

// Proportions (figure units): chibi-ish, big head.
const P = {
  head: 0.125,
  chest: 0.085,
  pelvisR: 0.075,
  torsoLen: 0.22,
  shoulder: 0.1,
  hip: 0.05,
  upperArm: 0.15,
  foreArm: 0.14,
  thigh: 0.2,
  shin: 0.2,
  limb: 0.034,
};

export default defineTemplate({
  id: 'hide-figure',
  name: '躲貓貓小人',
  description: '藏在家裡角落的小人：大頭、圓滑四肢，多種姿勢（含繩子、放大鏡、雨傘、旗子、書等道具）；接觸面自動削平方便點膠。',
  params: {
    pose: p.select({
      label: '姿勢',
      options: Object.entries(POSES).map(([value, pose]) => ({ value, label: pose.label })),
      default: 'peek',
      group: '姿勢',
    }),
    mirror: p.boolean({ label: '左右反轉', default: false, group: '姿勢' }),
    height: p.number({ label: '身高', unit: 'mm', min: 20, max: 120, step: 1, default: 50, group: '尺寸', help: '站直時的高度。' }),
    headSize: p.number({ label: '頭的大小', unit: '%', min: 70, max: 150, step: 5, default: 100, group: '尺寸' }),
    limbs: p.number({
      label: '四肢粗細', unit: '%', min: 70, max: 160, step: 5, default: 100, group: '尺寸',
      help: '身高 40 mm 以下建議調粗，太細的手腳不好印。',
    }),
    color: p.color({ label: '顏色', default: '#f4f4f2', group: '顏色' }),
    propColor: p.color({
      label: '道具顏色', default: '#a0714f', group: '顏色',
      help: '道具（繩子、雨傘、書、氣球等）是另一個零件，3MF 可指定另一色線材。',
      visibleIf: (v) => !!POSES[v.pose as string]?.prop,
    }),
  },

  build: ({ v, M }) => {
    const pose = POSES[v.pose] ?? POSES.peek;
    const s = v.height; // mm per figure unit
    const lr = P.limb * (v.limbs / 100);
    const hr = P.head * (v.headSize / 100);
    const { Manifold } = M;
    const pieces: Manifold[] = [];
    const sphere = (c: V3, r: number) => Manifold.sphere(r * s, 24).translate(mm(c, s));
    const capsule = (a: V3, b: V3, r: number) => Manifold.hull([sphere(a, r), sphere(b, r)]);

    // Torso, head.
    const up = dir(pose.torso);
    // Shoulder/hip axis. Keep it pointing to +X: upside down (handstand) the
    // cross product flips, which would hang the left arm on the right shoulder.
    const c = cross(up, [0, -1, 0]);
    let side: V3 = Math.hypot(...c) < 1e-6 ? [1, 0, 0] : normalize(c);
    if (side[0] < 0) side = scale(side, -1);
    const pelvis = pose.pelvis;
    const chest = add(pelvis, scale(up, P.torsoLen));
    pieces.push(Manifold.hull([sphere(pelvis, P.pelvisR), sphere(chest, P.chest)]));
    const headDir = pose.head ? dir(pose.head) : up;
    const neck = add(chest, scale(up, P.chest * 0.7));
    const head = add(neck, scale(headDir, hr * 0.95));
    pieces.push(capsule(chest, neck, lr * 1.2));
    pieces.push(sphere(head, hr));

    // Limbs.
    const shoulderL = add(add(chest, scale(side, -P.shoulder)), scale(up, 0.02));
    const shoulderR = add(add(chest, scale(side, P.shoulder)), scale(up, 0.02));
    const hipL = add(add(pelvis, scale(side, -P.hip)), scale(up, -0.03));
    const hipR = add(add(pelvis, scale(side, P.hip)), scale(up, -0.03));

    // Magnifier: ring in front of the face, handle down to the right hand.
    const lens = { r: 0.075, wire: 0.024, depth: 0.03 };
    const lensC: V3 = add(head, [0.02, -(hr + 0.08), -0.03]);
    const handleEnd: V3 = add(lensC, [0.02, 0.03, -lens.r - 0.1]);
    const armR: Limb = pose.prop === 'magnifier' ? { target: handleEnd, pole: [1, 0.3, -0.5] } : pose.armR;

    const hands: V3[] = [];
    for (const [start, limb] of [[shoulderL, pose.armL], [shoulderR, armR]] as const) {
      const [elbow, hand] = solveLimb(start, limb, P.upperArm, P.foreArm);
      pieces.push(capsule(start, elbow, lr), capsule(elbow, hand, lr * 0.92), sphere(hand, lr * 1.25));
      hands.push(hand);
    }

    // Legs: for standing poses, stretch the higher shin so both feet reach the floor.
    const legs = [[hipL, pose.legL], [hipR, pose.legR]] as const;
    const solved = legs.map(([hip, limb]) => solveLimb(hip, limb, P.thigh, P.shin));
    const knees = solved.map(([k]) => k);
    const ankles = solved.map(([, a]) => a);
    if (pose.contact === 'feet') {
      // Direction-defined legs: stretch the higher shin so both feet reach the floor.
      const low = Math.min(...ankles.map((a) => a[2]));
      legs.forEach(([, limb], i) => {
        if (!('lower' in limb)) return;
        const d = dir(limb.lower);
        if (d[2] < -0.2) ankles[i] = add(ankles[i], scale(d, (ankles[i][2] - low) / -d[2]));
      });
    }
    legs.forEach(([hip], i) => {
      const knee = knees[i], ankle = ankles[i];
      pieces.push(capsule(hip, knee, lr * 1.15), capsule(knee, ankle, lr * 1.0));
      const shin = normalize(sub(ankle, knee));
      if (shin[2] < -0.5) {
        // Standing-ish: a flattened ellipsoid pointing forward.
        pieces.push(
          Manifold.sphere(lr * 1.3 * s, 24)
            .scale([1, 1.7, 0.75])
            .translate(mm(add(ankle, [0, -lr * 0.8, -lr * 0.35]), s)),
        );
      } else {
        // Leg stretched out or raised: toes point up, square to the shin.
        const up: V3 = [0, 0, 1];
        const toes = normalize(sub(up, scale(shin, dot(up, shin))));
        pieces.push(Manifold.hull([sphere(ankle, lr * 1.15), sphere(add(ankle, scale(toes, lr * 1.3)), lr * 0.95)]));
      }
    });

    let body = Manifold.union(pieces);

    // Flatten the contact surface for glue.
    const box = body.boundingBox();
    const cut = lr * 0.35 * s;
    if (pose.contact === 'feet' || pose.contact === 'floor') {
      body = body.trimByPlane([0, 0, 1], box.min[2] + cut);
    } else if (pose.contact === 'seat') {
      // Seat = bottom of the pelvis. Shave a thin slice flat from just behind
      // the knees (clear of the hanging shins) to the back.
      const seatZ = (pelvis[2] - P.pelvisR) * s;
      const fromY = Math.max(knees[0][1], knees[1][1]) * s + lr * s * 1.2;
      // Everything under the seat plane behind the knees goes, not just a thin
      // slice: thick limbs put the hands below it, and a slice would cut the
      // wrists and leave the hands floating.
      const below = seatZ + cut - box.min[2] + 1;
      const shave = Manifold.cube([box.max[0] - box.min[0] + 2, box.max[1] - fromY + 1, below]).translate([
        box.min[0] - 1,
        fromY,
        box.min[2] - 1,
      ]);
      body = body.subtract(shave);
    } else if (pose.contact === 'grip') {
      // Grip tab: a flat strip under the hands reaching back over the shelf.
      const top = Math.max(...hands.map((h) => h[2])) * s;
      const xs = hands.map((h) => h[0] * s);
      const w = Math.max(...xs) - Math.min(...xs) + lr * 3 * s;
      const t = Math.max(1.2, lr * s * 0.9);
      const depth = Math.max(6, s * 0.15);
      const tab = Manifold.cube([w, depth, t]).translate([
        (Math.min(...xs) + Math.max(...xs)) / 2 - w / 2,
        hands[0][1] * s - lr * s,
        top - lr * 1.25 * s - t * 0.2,
      ]);
      body = body.add(tab);
    }

    // Props: separate part. The figure is cut around the prop (not the other
    // way round), so a gripping hand never slices the rope or handle apart.
    let prop: Manifold | null = null;
    if (pose.prop === 'rope') {
      const top = Math.max(...hands.map((h) => h[2])) + 0.14;
      const x = hands[0][0] / 2 + hands[1][0] / 2, y = hands[0][1];
      const r = Math.max(0.8, 0.026 * s); // mm; stays printable on small figures
      const rope = Manifold.cylinder(top * s, r, r, 32).translate([x * s, y * s, 0]);
      const foot = Manifold.cylinder(0.03 * s, 0.13 * s, 0.13 * s, 48).translate([x * s, y * s, 0]);
      prop = rope.add(foot);
    } else if (pose.prop === 'magnifier') {
      const { CrossSection } = M;
      // Minimum sizes in mm so the lens stays printable on small figures.
      const R = lens.r * s, wire = Math.max(1, lens.wire * s), depth = Math.max(1.2, lens.depth * s);
      const ring = CrossSection.circle(R, 48)
        .subtract(CrossSection.circle(R - wire, 48))
        .extrude(depth)
        .rotate([90, 0, 0]) // ring faces forward (-Y)
        .translate(add(mm(lensC, s), [0, depth / 2, 0]));
      const hr2 = Math.max(0.7, 0.018 * s);
      const a = add(mm(lensC, s), [0, 0, -R + wire / 2]);
      const b = mm(add(handleEnd, [0.01, 0.005, -0.03]), s);
      const handle = Manifold.hull([Manifold.sphere(hr2, 20).translate(a), Manifold.sphere(hr2, 20).translate(b)]);
      prop = ring.add(handle);
    } else if (pose.prop === 'umbrella') {
      // Shaft through the right hand, dome canopy clear of the head, J handle.
      const hand = hands[1];
      const r = Math.max(0.8, 0.018 * s); // mm
      const t = Math.max(1, 0.025 * s); // canopy shell, mm
      const apexZ = head[2] + hr + 0.17;
      const a = 0.32, depth = 0.12; // canopy radius and height (figure units)
      const Rs = (a * a + depth * depth) / (2 * depth);
      const centre: V3 = [hand[0], hand[1], apexZ - Rs];
      const canopy = Manifold.sphere(Rs * s, 96)
        .subtract(Manifold.sphere(Rs * s - t, 96))
        .translate(mm(centre, s))
        .trimByPlane([0, 0, 1], (apexZ - depth) * s)
        // Rounded bead on the rim instead of a knife edge.
        .add(
          M.CrossSection.circle(t * 0.75, 16)
            .translate([a * s - t * 0.4, 0])
            .revolve(96)
            .translate(mm([hand[0], hand[1], apexZ - depth], s)),
        );
      const bottom = hand[2] - 0.08;
      const rod = (p: V3, q: V3) => Manifold.hull([Manifold.sphere(r, 16).translate(p), Manifold.sphere(r, 16).translate(q)]);
      const pieces2 = [canopy, rod(mm([hand[0], hand[1], bottom], s), mm([hand[0], hand[1], apexZ + 0.015], s))];
      // J hook: half circle curling out to +X under the shaft.
      const hookR = 0.035, hc: V3 = [hand[0] + hookR, hand[1], bottom];
      const pts: V3[] = [];
      for (let k = 0; k <= 8; k++) {
        const ang = Math.PI + (Math.PI * k) / 8;
        pts.push(mm(add(hc, [hookR * Math.cos(ang), 0, hookR * Math.sin(ang)]), s));
      }
      for (let k = 0; k + 1 < pts.length; k++) pieces2.push(rod(pts[k], pts[k + 1]));
      prop = Manifold.union(pieces2);
    } else if (pose.prop === 'flag') {
      // Pole through the raised right hand, waving cloth at the top.
      const hand = hands[1];
      const r = Math.max(0.8, 0.016 * s);
      const t = Math.max(1, 0.02 * s);
      const top = hand[2] + 0.36;
      const pole = Manifold.hull([
        Manifold.sphere(r, 16).translate(mm([hand[0], hand[1], hand[2] - 0.22], s)),
        Manifold.sphere(r * 1.6, 16).translate(mm([hand[0], hand[1], top + 0.02], s)),
      ]);
      const w = 0.26, h = 0.17, n = 12;
      const slab = (k: number) => {
        const u = k / n;
        const y = 0.025 * Math.sin(u * 2 * Math.PI) * u; // wave grows toward the free edge
        return Manifold.cube([0.001 * s, t, h * s], true).translate(mm([hand[0] + u * w, hand[1] + y, top - h / 2 - 0.01], s));
      };
      const cloth: Manifold[] = [];
      for (let k = 0; k < n; k++) cloth.push(Manifold.hull([slab(k), slab(k + 1)]));
      prop = Manifold.union([pole, ...cloth]);
    } else if (pose.prop === 'book') {
      // Open book held up in both hands: two pages in a shallow V around a
      // vertical spine, tilted back toward the face.
      const t = Math.max(1, 0.02 * s);
      const pw = 0.11 * s, ph = 0.15 * s;
      const page = Manifold.cube([pw + t / 2, t, ph]).translate([-t / 2, -t / 2, 0]).rotate([0, 0, 18]);
      prop = page
        .add(page.mirror([1, 0, 0]))
        .rotate([20, 0, 0]) // top leans away from the reader
        .translate(mm([0, -0.19, 0.26], s));
    } else if (pose.prop === 'rod') {
      // Rod through both hands, angled up and forward; line straight down
      // from the tip to a bobber.
      const r = Math.max(0.8, 0.014 * s), lineR = Math.max(0.7, 0.008 * s);
      const grip = scale(add(hands[0], hands[1]), 0.5);
      const along = normalize([0, -0.8, 0.6]);
      const butt = add(grip, scale(along, -0.1));
      const tip = add(grip, scale(along, 0.45));
      const ball = (c: V3, rr: number) => Manifold.sphere(rr, 16).translate(mm(c, s));
      const rod = Manifold.hull([ball(butt, r * 1.3), ball(tip, r * 0.8)]);
      const bob: V3 = [tip[0], tip[1], 0.12];
      const line = Manifold.hull([ball(tip, lineR), ball(bob, lineR)]);
      prop = Manifold.union([rod, line, Manifold.sphere(0.028 * s, 24).translate(mm(bob, s))]);
    } else if (pose.prop === 'box') {
      // Cardboard box held against the chest, hands on its sides.
      const bw = Math.abs(hands[1][0] - hands[0][0]) - P.limb;
      prop = Manifold.cube([bw * s, 0.16 * s, 0.16 * s], true).translate(mm([0, -0.17, 0.52], s));
    } else if (pose.prop === 'balloon') {
      const hand = hands[1];
      const lineR = Math.max(0.7, 0.008 * s);
      const knotZ = hand[2] + 0.4;
      const ball = (c: V3, rr: number) => Manifold.sphere(rr, 16).translate(mm(c, s));
      const string = Manifold.hull([ball(add(hand, [0, 0, -0.06]), lineR), ball([hand[0], hand[1], knotZ], lineR)]);
      const knot = Manifold.cylinder(0.035 * s, 0.012 * s, 0.025 * s, 24).translate(mm([hand[0], hand[1], knotZ - 0.01], s));
      const body2 = Manifold.sphere(0.13 * s, 64).scale([1, 1, 1.2]).translate(mm([hand[0], hand[1], knotZ + 0.02 + 0.13 * 1.2], s));
      prop = Manifold.union([string, knot, body2]);
    }
    if (prop) body = body.subtract(prop);
    // Drop numerical slivers (hulls of exactly collinear capsules can leave
    // a speck of a few µm³ floating next to the joint).
    const bits = body.decompose();
    if (bits.length > 1) body = Manifold.union(bits.filter((b) => b.volume() > 0.01));

    if (v.mirror) {
      body = body.mirror([1, 0, 0]);
      prop = prop?.mirror([1, 0, 0]) ?? null;
    }
    const parts = [{ name: '小人', color: v.color, object: '躲貓貓小人', solid: body }];
    if (prop) parts.push({ name: PROP_NAMES[pose.prop!], color: v.propColor, object: '躲貓貓小人', solid: prop });
    return { parts };
  },
});

/* ---------- tiny vector helpers ---------- */

function dir([yaw, pitch]: Dir): V3 {
  const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180;
  return [Math.sin(p) * Math.sin(y), -Math.sin(p) * Math.cos(y), -Math.cos(p)];
}
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mm = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];

/**
 * Joint and end positions of a two-segment limb. Direction limbs just chain;
 * target limbs use two-bone IK: the end reaches the target (or as close as the
 * limb allows) and the middle joint bends toward the pole direction.
 */
function solveLimb(start: V3, limb: Limb, l1: number, l2: number): [V3, V3] {
  if ('upper' in limb) {
    const mid = add(start, scale(dir(limb.upper), l1));
    return [mid, add(mid, scale(dir(limb.lower), l2))];
  }
  const toTarget = sub(limb.target, start);
  const d = Math.min(Math.hypot(...toTarget), l1 + l2 - 1e-4, Infinity);
  const axis = normalize(toTarget);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  let bend = sub(limb.pole, scale(axis, dot(limb.pole, axis)));
  bend = Math.hypot(...bend) < 1e-6 ? [0, 0, 1] : normalize(bend);
  const mid = add(add(start, scale(axis, a)), scale(bend, h));
  return [mid, add(start, scale(axis, d))];
}
