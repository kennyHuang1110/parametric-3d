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
type Limb = { upper: Dir; lower: Dir };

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
  contact: 'feet' | 'floor' | 'seat' | 'grip';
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
};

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
  description: '藏在家裡角落的小人：大頭、圓滑四肢，五種姿勢；接觸面自動削平方便點膠。',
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
    let side = normalize(cross(up, [0, -1, 0]));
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

    const hands: V3[] = [];
    for (const [start, limb] of [[shoulderL, pose.armL], [shoulderR, pose.armR]] as const) {
      const elbow = add(start, scale(dir(limb.upper), P.upperArm));
      const hand = add(elbow, scale(dir(limb.lower), P.foreArm));
      pieces.push(capsule(start, elbow, lr), capsule(elbow, hand, lr * 0.92), sphere(hand, lr * 1.25));
      hands.push(hand);
    }

    // Legs: for standing poses, stretch the higher shin so both feet reach the floor.
    const legs = [[hipL, pose.legL], [hipR, pose.legR]] as const;
    const knees = legs.map(([hip, limb]) => add(hip, scale(dir(limb.upper), P.thigh)));
    const shinLen = legs.map(() => P.shin);
    if (pose.contact === 'feet') {
      const footZ = legs.map(([, limb], i) => knees[i][2] + dir(limb.lower)[2] * P.shin);
      const low = Math.min(...footZ);
      legs.forEach(([, limb], i) => {
        const dz = dir(limb.lower)[2];
        if (dz < -0.2) shinLen[i] += (footZ[i] - low) / -dz;
      });
    }
    const feet: V3[] = [];
    legs.forEach(([hip, limb], i) => {
      const knee = knees[i];
      const ankle = add(knee, scale(dir(limb.lower), shinLen[i]));
      pieces.push(capsule(hip, knee, lr * 1.15), capsule(knee, ankle, lr * 1.0));
      // Foot: a flattened ellipsoid pointing forward.
      pieces.push(
        Manifold.sphere(lr * 1.3 * s, 24)
          .scale([1, 1.7, 0.75])
          .translate(mm(add(ankle, [0, -lr * 0.8, -lr * 0.35]), s)),
      );
      feet.push(ankle);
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
      const shave = Manifold.cube([box.max[0] - box.min[0] + 2, box.max[1] - fromY + 1, cut + 1]).translate([
        box.min[0] - 1,
        fromY,
        seatZ - 1,
      ]);
      body = body.subtract(shave);
    } else {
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

    if (v.mirror) body = body.mirror([1, 0, 0]);
    return { parts: [{ name: '小人', color: v.color, solid: body }] };
  },
});

/* ---------- tiny vector helpers ---------- */

function dir([yaw, pitch]: Dir): V3 {
  const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180;
  return [Math.sin(p) * Math.sin(y), -Math.sin(p) * Math.cos(y), -Math.cos(p)];
}
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mm = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
