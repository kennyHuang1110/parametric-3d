/** Section view and measuring: shared by the studio and its 3D view. */
import type { Vec3 } from './types';

/** Keep what is on one side of an axis-aligned plane (x / y / z = pos); flip keeps the other side. */
export type Section = { on: boolean; axis: 'x' | 'y' | 'z'; pos: number; flip: boolean };

const f2 = (v: number) => (Math.round(v * 100) / 100).toFixed(2);

/** Straight distance between two points, in mm. */
export function measureText(a: Vec3, b: Vec3) {
  return `${f2(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))} mm`;
}

/** Distance along each axis. */
export function measureDetail(a: Vec3, b: Vec3) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]].map((v) => f2(Math.abs(v)));
  return `ΔX ${d[0]}・ΔY ${d[1]}・ΔZ ${d[2]}`;
}
