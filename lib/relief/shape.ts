/**
 * The outline of an art relief and what is added to it
 * (docs/AI-IMAGE-TO-PRINT-SPEC.md, phase 5): a rounded or round plate, a
 * raised frame, a hanging hole, and a line of text under the picture. These
 * turn the same layered relief into a key ring, a coaster, a nameplate or a
 * box lid. Everything here is 2D; the relief build stacks it in layers like
 * the picture, so each layer still prints in one filament.
 */
import type { CrossSection, ManifoldToplevel } from 'manifold-3d';

export interface ShapeValues {
  shape: string;
  corner: number;
  frame: number;
  ring: string;
  ringD: number;
  caption: string;
  captionSize: number;
}

/** Plastic left around the hanging hole, mm. */
export const RING_WALL = 1.8;

export interface ReliefExtras {
  /** Where the picture shows. */
  window: CrossSection;
  /** Plate that is there whatever the picture is: the whole outline, or with a cut-out picture the frame and the text strip; and the hanging tab. */
  fixed: CrossSection;
  /** Raised to the full height: the frame and the text. */
  raised: CrossSection;
  /** Cut through everything. */
  holes: CrossSection;
}

/** True when the values ask for nothing beyond the plain rectangle. */
export const isPlain = (v: ShapeValues) => v.shape === 'rect' && !(v.frame > 0) && v.ring === 'none' && !captionOn(v);
/** A round plate has no straight edge to set a line on. */
export const captionOn = (v: ShapeValues) => v.shape !== 'circle' && v.caption.trim() !== '';
/** Height of the strip the text sits on, mm (0 without text). */
export const stripHeight = (v: ShapeValues) => (captionOn(v) ? v.captionSize + 2 * Math.max(1.2, v.captionSize * 0.3) : 0);
/** Widest the text may be, mm. */
export const captionWidth = (v: ShapeValues, w: number) => w - 2 * v.frame - 3;

/** null when the pieces fit the plate, else what to change. */
export function shapeProblem(v: ShapeValues, w: number, h: number): string | null {
  if (v.frame > 0 && v.frame * 2 > Math.min(w, h) * 0.4) return '邊框太寬，圖片沒有地方放：把邊框調小或把尺寸加大';
  if (v.ring === 'in' && v.ringD + 2 * RING_WALL + 2 * v.frame > Math.min(w, h) * 0.5) return '吊孔放在板內會佔掉太多圖片：改用「上方凸耳」或把孔徑調小';
  if (captionOn(v) && captionWidth(v, w) < v.captionSize) return '這個寬度放不下文字：把字級調小或把寬度加大';
  return null;
}

/**
 * The extra outlines for a picture `w` × `h` mm centred on the origin; null
 * when the values are plain. The text strip hangs below the picture, the tab
 * stands above it. `textOf` lays the caption out within a width (centred on
 * the origin); `cut` says the plate follows the picture's own outline.
 */
export function reliefExtras(M: ManifoldToplevel, v: ShapeValues, w: number, h: number, cut: boolean, textOf: (width: number) => CrossSection): ReliefExtras | null {
  if (isPlain(v)) return null;
  const { CrossSection } = M;
  const none = () => CrossSection.compose([]);
  const strip = stripHeight(v);
  const H = h + strip, cy = -strip / 2;
  let outline: CrossSection;
  if (v.shape === 'circle') outline = CrossSection.circle(1, 144).scale([w / 2, h / 2]);
  else {
    const r = v.shape === 'round' ? Math.max(0, Math.min(v.corner, w / 2 - 0.01, H / 2 - 0.01)) : 0;
    outline = (r > 0 ? CrossSection.square([w - 2 * r, H - 2 * r], true).offset(r, 'Round', 2, 64) : CrossSection.square([w, H], true)).translate([0, cy]);
  }
  const inner = v.frame > 0 ? outline.offset(-v.frame, v.shape === 'rect' ? 'Miter' : 'Round', 2, 64) : outline;
  const frame = v.frame > 0 ? outline.subtract(inner) : none();
  const window = inner.intersect(CrossSection.square([w, h], true));
  const band = strip > 0 ? inner.intersect(CrossSection.square([w, strip], true).translate([0, -h / 2 - strip / 2])) : none();
  const text = strip > 0 ? textOf(captionWidth(v, w)).translate([0, -h / 2 - strip / 2]).intersect(band) : none();

  let tab = none(), holes = none();
  if (v.ring === 'tab') {
    const at: [number, number] = [0, h / 2 + v.ringD / 2 + 0.2];
    tab = CrossSection.circle(v.ringD / 2 + RING_WALL, 64).translate(at);
    holes = CrossSection.circle(v.ringD / 2, 48).translate(at);
  } else if (v.ring === 'in') {
    holes = CrossSection.circle(v.ringD / 2, 48).translate([0, h / 2 - v.frame - RING_WALL - v.ringD / 2]);
  }
  return { window, fixed: (cut ? frame.add(band) : outline).add(tab), raised: frame.add(text), holes };
}
