/*
 * Standard camera views (top / front / right / isometric), shared by the
 * template viewer and the studio. Only the camera moves: the model, its
 * placement and the exported coordinates never change.
 *
 * Two world frames are in use:
 *  - 'zup': the studio draws model coordinates as they are (Z up, camera.up = Z);
 *  - 'yup': the template viewer turns the model so model (x, y, z) → world (x, z, −y).
 * Directions point from the target to the camera.
 */
export type ViewName = 'top' | 'front' | 'right' | 'iso';
export type Frame = 'zup' | 'yup';
export type V3 = [number, number, number];

export const VIEW_LABELS: Record<ViewName, string> = { top: '俯視', front: '正視', right: '右視', iso: '等角' };

// A top view looks straight down, nudged a hair toward the front so the
// camera's up vector (the model's Z) is never parallel to the view direction
// and the orbit controls keep working; the nudge is far below a pixel.
const NUDGE = 1e-4;

/** Unit direction from the target to the camera, in model coordinates (Z up). */
export function modelDir(view: ViewName): V3 {
  switch (view) {
    case 'top':
      return norm([0, -NUDGE, 1]);
    case 'front':
      return [0, -1, 0];
    case 'right':
      return [1, 0, 0];
    case 'iso':
      return norm([1, -1, 1]);
  }
}

/** Model coordinates → world coordinates of a frame. */
export function toWorld([x, y, z]: V3, frame: Frame): V3 {
  return frame === 'zup' ? [x, y, z] : [x, z, -y];
}

/** The direction for a view in a frame's world coordinates. */
export function viewDir(view: ViewName, frame: Frame): V3 {
  return toWorld(modelDir(view), frame);
}

/** Camera distance that fits a sphere of this radius into a 40° (vertical) view at this aspect, with a margin. */
export function fitDistance(radius: number, aspect: number, fovDeg = 40, margin = 1.2, min = 60): number {
  const half = (fovDeg / 2) * (Math.PI / 180);
  // The narrower of the two fields of view decides.
  const h = Math.min(half, Math.atan(Math.tan(half) * (aspect || 1)));
  return Math.max((radius / Math.sin(h)) * margin, min);
}

/** Camera position and target that frame a world-space box from a direction. */
export function frame(min: V3, max: V3, dir: V3, aspect: number): { position: V3; target: V3; distance: number } {
  const target: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(1, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  const distance = fitDistance(radius, aspect);
  const d = norm(dir);
  return { position: [target[0] + d[0] * distance, target[1] + d[1] * distance, target[2] + d[2] * distance], target, distance };
}

/** Which standard view a direction is closest to (for highlighting the view cube), or null when in between. */
export function nearestView(dir: V3, f: Frame): ViewName | null {
  const d = norm(dir);
  let best: ViewName | null = null, bestDot = 0.995;
  for (const v of ['top', 'front', 'right', 'iso'] as ViewName[]) {
    const w = viewDir(v, f);
    const dot = d[0] * w[0] + d[1] * w[1] + d[2] * w[2];
    if (dot > bestDot) (bestDot = dot), (best = v);
  }
  return best;
}

function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
