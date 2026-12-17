import * as THREE from 'three';
import type { Body, Vec3 } from './types';

/**
 * Aligning several bodies: their world-space boxes (from the unplaced shape
 * mesh and the body's placement), and the new positions that line them up.
 * Pure functions, so the maths can be tested without a browser.
 */
export type Box3 = { min: Vec3; max: Vec3 };
export type Axis = 0 | 1 | 2;
export type Edge = 'min' | 'center' | 'max';

/** World-space bounding box of a body's own shape (pattern copies not included). */
export function worldBox(b: Body, positions: Float32Array | number[] | undefined): Box3 | null {
  if (!positions || positions.length < 3) return null;
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...b.pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler((b.rot[0] * Math.PI) / 180, (b.rot[1] * Math.PI) / 180, (b.rot[2] * Math.PI) / 180, 'ZYX')),
    new THREE.Vector3(...b.scale),
  );
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const v = new THREE.Vector3();
  const take = (x: number, y: number, z: number) => {
    v.set(x, y, z).applyMatrix4(m);
    const w: Vec3 = [v.x, v.y, v.z];
    for (let k = 0; k < 3; k++) {
      if (w[k] < min[k]) min[k] = w[k];
      if (w[k] > max[k]) max[k] = w[k];
    }
  };
  for (let i = 0; i < positions.length; i += 3) take(positions[i], positions[i + 1], positions[i + 2]);
  // A mirror across a plane through the origin adds the reflected copy.
  if (b.mirror !== 'none') {
    const k = { x: 0, y: 1, z: 2 }[b.mirror];
    for (let i = 0; i < positions.length; i += 3) {
      const p = [positions[i], positions[i + 1], positions[i + 2]];
      p[k] = -p[k];
      // The mirror applies in world space about the origin: reflect the placed point.
      v.set(positions[i], positions[i + 1], positions[i + 2]).applyMatrix4(m);
      const w: Vec3 = [v.x, v.y, v.z];
      w[k] = -w[k];
      for (let j = 0; j < 3; j++) {
        if (w[j] < min[j]) min[j] = w[j];
        if (w[j] > max[j]) max[j] = w[j];
      }
    }
  }
  return { min, max };
}

const edge = (box: Box3, axis: Axis, e: Edge) => (e === 'min' ? box.min[axis] : e === 'max' ? box.max[axis] : (box.min[axis] + box.max[axis]) / 2);
const round = (x: number) => Math.round(x * 1000) / 1000;
const moved = (b: Body, axis: Axis, delta: number): Vec3 => {
  const pos: Vec3 = [...b.pos] as Vec3;
  pos[axis] = round(pos[axis] + delta);
  return pos;
};

/** Line the others up with the anchor's edge or centre along one axis. */
export function alignMoves(anchor: Body, others: Body[], boxes: Map<string, Box3>, axis: Axis, e: Edge): Map<string, Vec3> {
  const out = new Map<string, Vec3>();
  const a = boxes.get(anchor.id);
  if (!a) return out;
  const target = edge(a, axis, e);
  for (const b of others) {
    const box = boxes.get(b.id);
    if (!box) continue;
    const d = target - edge(box, axis, e);
    if (Math.abs(d) > 1e-9) out.set(b.id, moved(b, axis, d));
  }
  return out;
}

/** Spread the bodies' centres evenly between the two outermost (which stay put). */
export function distributeMoves(bodies: Body[], boxes: Map<string, Box3>, axis: Axis): Map<string, Vec3> {
  const out = new Map<string, Vec3>();
  const list = bodies.filter((b) => boxes.has(b.id)).sort((x, y) => edge(boxes.get(x.id)!, axis, 'center') - edge(boxes.get(y.id)!, axis, 'center'));
  if (list.length < 3) return out;
  const first = edge(boxes.get(list[0].id)!, axis, 'center');
  const last = edge(boxes.get(list[list.length - 1].id)!, axis, 'center');
  const step = (last - first) / (list.length - 1);
  list.forEach((b, i) => {
    if (i === 0 || i === list.length - 1) return;
    const d = first + step * i - edge(boxes.get(b.id)!, axis, 'center');
    if (Math.abs(d) > 1e-9) out.set(b.id, moved(b, axis, d));
  });
  return out;
}

/** Put the bodies side by side along an axis with a gap, keeping the lowest one where it is. */
export function stackMoves(bodies: Body[], boxes: Map<string, Box3>, axis: Axis, gap: number): Map<string, Vec3> {
  const out = new Map<string, Vec3>();
  const list = bodies.filter((b) => boxes.has(b.id)).sort((x, y) => edge(boxes.get(x.id)!, axis, 'min') - edge(boxes.get(y.id)!, axis, 'min'));
  if (list.length < 2) return out;
  let next = boxes.get(list[0].id)!.max[axis] + gap;
  for (const b of list.slice(1)) {
    const box = boxes.get(b.id)!;
    const d = next - box.min[axis];
    if (Math.abs(d) > 1e-9) out.set(b.id, moved(b, axis, d));
    next += box.max[axis] - box.min[axis] + gap;
  }
  return out;
}
