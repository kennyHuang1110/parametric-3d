import type { CrossSection, ManifoldToplevel, SimplePolygon } from 'manifold-3d';
import type { Font, PathCommand } from 'opentype.js';
import type { TextOptions } from './template';

/** Max deviation (mm) when flattening glyph curves into line segments. */
const TOLERANCE = 0.02;

/**
 * Turn glyph path commands into closed polygons in mm, Y up.
 * opentype.js uses Y down, so Y is negated here.
 */
export function pathToContours(commands: PathCommand[]): SimplePolygon[] {
  const contours: SimplePolygon[] = [];
  let cur: SimplePolygon = [];
  let x = 0;
  let y = 0;

  const close = () => {
    // Drop a duplicated closing point, then keep anything that still has area.
    if (cur.length > 1) {
      const [fx, fy] = cur[0];
      const [lx, ly] = cur[cur.length - 1];
      if (Math.abs(fx - lx) < 1e-9 && Math.abs(fy - ly) < 1e-9) cur.pop();
    }
    if (cur.length >= 3) contours.push(cur);
    cur = [];
  };

  for (const c of commands) {
    switch (c.type) {
      case 'M':
        close();
        x = c.x; y = c.y;
        cur.push([x, -y]);
        break;
      case 'L':
        x = c.x; y = c.y;
        cur.push([x, -y]);
        break;
      case 'Q': {
        const n = segments(Math.hypot(c.x1 - x, c.y1 - y) + Math.hypot(c.x - c.x1, c.y - c.y1));
        for (let i = 1; i <= n; i++) {
          const t = i / n, u = 1 - t;
          cur.push([
            u * u * x + 2 * u * t * c.x1 + t * t * c.x,
            -(u * u * y + 2 * u * t * c.y1 + t * t * c.y),
          ]);
        }
        x = c.x; y = c.y;
        break;
      }
      case 'C': {
        const n = segments(
          Math.hypot(c.x1 - x, c.y1 - y) + Math.hypot(c.x2 - c.x1, c.y2 - c.y1) + Math.hypot(c.x - c.x2, c.y - c.y2),
        );
        for (let i = 1; i <= n; i++) {
          const t = i / n, u = 1 - t;
          cur.push([
            u * u * u * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
            -(u * u * u * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y),
          ]);
        }
        x = c.x; y = c.y;
        break;
      }
      case 'Z':
        close();
        break;
    }
  }
  close();
  return contours;
}

/** Segment count for a curve whose control polygon has length `len` (mm). */
function segments(len: number) {
  return Math.min(24, Math.max(2, Math.ceil(Math.sqrt(len / (8 * TOLERANCE)))));
}

/**
 * Lay out a single line of text as a CrossSection: baseline-independent,
 * vertically centred on y = 0, horizontally aligned around x = 0.
 */
export function textToCrossSection(M: ManifoldToplevel, font: Font, str: string, opts: TextOptions): CrossSection {
  const { CrossSection } = M;
  const text = str.replace(/\s+$/u, '');
  if (!text.trim()) return CrossSection.compose([]);

  const size = opts.size;
  const letterSpacing = (opts.spacing ?? 0) / size; // opentype.js uses em units
  const path = font.getPath(text, 0, 0, size, { kerning: true, letterSpacing });
  const contours = pathToContours(path.commands);
  if (contours.length === 0) return CrossSection.compose([]);

  // Glyph outlines overlap (CJK strokes especially); NonZero merges them and
  // keeps counters (holes in 口, o, A) open.
  const section = CrossSection.ofPolygons(contours, 'NonZero');

  // Centre vertically on the em box (ascender..descender) so different strings
  // at the same size line up, and align horizontally by advance width.
  const ascent = (font.ascender / font.unitsPerEm) * size;
  const descent = (font.descender / font.unitsPerEm) * size;
  const width = font.getAdvanceWidth(text, size, { kerning: true, letterSpacing });
  const align = opts.align ?? 'center';
  const dx = align === 'left' ? 0 : align === 'right' ? -width : -width / 2;
  const dy = -(ascent + descent) / 2;
  return section.translate([dx, dy]);
}
