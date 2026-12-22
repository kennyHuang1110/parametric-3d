import type { Note } from './notes';
import type { CrossSection, ManifoldToplevel, SimplePolygon } from 'manifold-3d';
import type { Font, PathCommand } from 'opentype.js';
import type { TextOptions } from './template';

/** Parts of the opentype.js API its typings leave out. */
type GlyphLike = { advanceWidth?: number; getPath(x: number, y: number, size: number): { commands: PathCommand[] } };
type FontExt = Font & {
  charToGlyphIndex(ch: string): number;
  forEachGlyph(text: string, x: number, y: number, size: number, opts: { kerning?: boolean; letterSpacing?: number }, cb: (glyph: GlyphLike, x: number, y: number, size: number) => void): number;
};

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

/** Characters the font has no glyph for (spaces don't count). */
export function missingGlyphs(font: Font, str: string): string[] {
  const out: string[] = [];
  for (const ch of str) if (ch.trim() && (font as FontExt).charToGlyphIndex(ch) === 0 && !out.includes(ch)) out.push(ch);
  return out;
}

/**
 * Width of a line (mm) at a size and letter spacing (mm): the advance width
 * without the spacing opentype.js adds after the last glyph, so there are
 * (n − 1) gaps and centring is exact.
 */
export function textWidth(font: Font, str: string, size: number, spacing = 0): number {
  if (!str) return 0;
  return font.getAdvanceWidth(str, size, { kerning: true, letterSpacing: spacing / size }) - spacing;
}

export interface TextLayout {
  /** Glyph outlines, Y up, already aligned (and bent when `arc` is set). */
  contours: SimplePolygon[];
  /** The straight line's width (the arc length when bent). */
  width: number;
  /** Size and spacing after shrink-to-fit. */
  size: number;
  spacing: number;
  notes: Note[];
  /** The same outlines one list per character (in reading order; spaces have none), to tell which characters touch. */
  glyphs: SimplePolygon[][];
  /** For each entry of `glyphs`, its position in the text as typed (code points, spaces counted). Empty when it cannot be told (ligatures). */
  glyphChars: number[];
}

/**
 * Lay out a single line of text: baseline-independent, vertically centred on
 * y = 0, horizontally aligned around x = 0; or bent along a circle. Pure
 * geometry (no WASM), so it can be unit-tested with the real font.
 */
export function layoutText(font: Font, str: string, opts: TextOptions): TextLayout {
  const text = str.replace(/\s+$/u, '');
  const notes: Note[] = [];
  if (!text.trim()) return { contours: [], width: 0, size: opts.size, spacing: opts.spacing ?? 0, notes, glyphs: [], glyphChars: [] };

  const missing = missingGlyphs(font, text);
  if (missing.length) notes.push({ code: 'text.missing-glyph', level: 'warn', text: `字型沒有這些字：${missing.join(' ')}（會留空）` });

  // Shrink to fit: spacing first, then size.
  let size = opts.size;
  let spacing = opts.spacing ?? 0;
  if (opts.fit && opts.fit.width > 0) {
    const { width: maxW } = opts.fit;
    const minSize = Math.min(size, Math.max(0.5, opts.fit.minSize ?? 1));
    const minSpacing = Math.min(spacing, opts.fit.minSpacing ?? Math.min(0, spacing));
    const w = () => textWidth(font, text, size, spacing);
    if (w() > maxW && spacing > minSpacing) {
      // Spacing enters the width linearly (per gap): solve, then clamp.
      const gaps = Math.max(1, [...text].length - 1);
      spacing = Math.max(minSpacing, spacing - (w() - maxW) / gaps);
    }
    if (w() > maxW) {
      // Width scales with size (spacing included, since it's measured in mm here it does not: iterate).
      for (let i = 0; i < 12 && w() > maxW && size > minSize; i++) size = Math.max(minSize, size * (maxW / w()));
    }
    const finalW = w();
    const mm = (x: number) => (Math.round(x * 10) / 10).toString();
    const sizeChanged = size !== opts.size;
    const spacingChanged = spacing !== (opts.spacing ?? 0);
    if (finalW > maxW + 0.01) notes.push({ code: 'text.overflow', level: 'error', text: `文字放不下：寬 ${mm(finalW)} mm，比 ${mm(maxW)} mm 多 ${mm(finalW - maxW)} mm（字級已縮到最小 ${mm(size)} mm）`, data: { width: finalW, room: maxW, over: finalW - maxW, size } });
    else if (sizeChanged || spacingChanged) {
      const what = [sizeChanged ? `字級 ${mm(opts.size)} → ${mm(size)} mm` : '', spacingChanged ? `字距 ${mm(opts.spacing ?? 0)} → ${(Math.round(spacing * 100) / 100).toString()} mm` : ''].filter(Boolean);
      notes.push({ code: 'text.shrunk', level: 'info', text: `為了放進 ${mm(maxW)} mm，${what.join('、')}`, data: { room: maxW, size, spacing } });
    }
  }

  const letterSpacing = spacing / size; // opentype.js uses em units
  const width = textWidth(font, text, size, spacing);
  const ascent = (font.ascender / font.unitsPerEm) * size;
  const descent = (font.descender / font.unitsPerEm) * size;
  const dy = -(ascent + descent) / 2;

  if (!opts.arc || !(opts.arc.radius > 0)) {
    const path = font.getPath(text, 0, 0, size, { kerning: true, letterSpacing });
    const align = opts.align ?? 'center';
    const dx = align === 'left' ? 0 : align === 'right' ? -width : -width / 2;
    const contours = pathToContours(path.commands).map((poly) => poly.map(([x, y]): [number, number] => [x + dx, y + dy]));
    // Per character, at the same positions the whole-line path uses.
    const glyphs: SimplePolygon[][] = [];
    const glyphChars: number[] = [];
    let seen = 0;
    (font as FontExt).forEachGlyph(text, 0, 0, size, { kerning: true, letterSpacing }, (glyph, gx) => {
      const polys = pathToContours(glyph.getPath(gx, 0, size).commands).map((poly) => poly.map(([x, y]): [number, number] => [x + dx, y + dy]));
      if (polys.length) {
        glyphs.push(polys);
        glyphChars.push(seen);
      }
      seen++;
    });
    return { contours, width, size, spacing, notes, glyphs, glyphChars: seen === [...text].length ? glyphChars : [] };
  }

  // Bent: each glyph is placed by its centre at angle (centre x / R) along the
  // circle and turned to follow it. The text is centred on the top (or bottom).
  const R = opts.arc.radius;
  const side = opts.arc.side ?? 'bottom';
  if (width > 2 * Math.PI * R) notes.push({ code: 'text.wraps', level: 'error', text: `文字比整個圓周（${(2 * Math.PI * R).toFixed(0)} mm）還長，會自己繞過去重疊`, data: { width, room: 2 * Math.PI * R } });
  const turn = ((opts.arc.turn ?? 0) * Math.PI) / 180;
  const contours: SimplePolygon[] = [];
  const glyphs: SimplePolygon[][] = [];
  const glyphChars: number[] = [];
  let seen = 0;
  const place = (glyph: GlyphLike, gx: number) => {
    const first = contours.length;
    const adv = (glyph.advanceWidth ?? 0) * (size / font.unitsPerEm);
    const xc = gx + adv / 2 - width / 2;
    const th = xc / R;
    const sin = Math.sin(th), cos = Math.cos(th);
    for (const poly of pathToContours(glyph.getPath(0, 0, size).commands)) {
      contours.push(
        poly.map(([x, y]): [number, number] => {
          const u = x - adv / 2; // along the tangent
          const v = y + dy; // along the glyph's up
          let px: number, py: number;
          if (side === 'top') {
            // Centre (R sin θ, R cos θ); tangent (cos θ, −sin θ); up = outward (sin θ, cos θ).
            px = R * sin + u * cos + v * sin;
            py = R * cos - u * sin + v * cos;
          } else {
            // Centre (R sin θ, −R cos θ); tangent (cos θ, sin θ); up = toward the centre (−sin θ, cos θ).
            px = R * sin + u * cos - v * sin;
            py = -R * cos + u * sin + v * cos;
          }
          if (turn) {
            const c = Math.cos(turn), s = Math.sin(turn);
            return [px * c - py * s, px * s + py * c];
          }
          return [px, py];
        }),
      );
    }
    if (contours.length > first) {
      glyphs.push(contours.slice(first));
      glyphChars.push(seen);
    }
    seen++;
  };
  (font as FontExt).forEachGlyph(text, 0, 0, size, { kerning: true, letterSpacing }, (glyph, gx) => place(glyph, gx));
  return { contours, width, size, spacing, notes, glyphs, glyphChars: seen === [...text].length ? glyphChars : [] };
}

/**
 * Which neighbouring characters the bold has fused: indexes i where character
 * i and i + 1 overlap once thickened but did not before (cursive or kerned
 * pairs that already touch are not the bold's doing).
 */
export function fusedNeighbours(M: ManifoldToplevel, glyphs: SimplePolygon[][], bold: number): number[] {
  const { CrossSection } = M;
  const plain = glyphs.map((g) => CrossSection.ofPolygons(g, 'NonZero'));
  const thick = plain.map((c) => c.offset(bold, 'Round', 2, 16));
  const out: number[] = [];
  for (let i = 0; i + 1 < glyphs.length; i++) {
    if (thick[i].intersect(thick[i + 1]).area() > 1e-4 && plain[i].intersect(plain[i + 1]).area() <= 1e-4) out.push(i);
  }
  return out;
}

/** `layoutText` as a CrossSection, with `bold` applied and its side effects noted. */
export function textToCrossSection(M: ManifoldToplevel, font: Font, str: string, opts: TextOptions): CrossSection {
  const { CrossSection } = M;
  const lay = layoutText(font, str, opts);
  // Each remark says which field it is about, when the caller named one.
  const say = (n: Note) => opts.notes?.push(opts.field ? { ...n, field: opts.field } : n);
  lay.notes.forEach(say);
  if (lay.contours.length === 0) return CrossSection.compose([]);

  // Glyph outlines overlap (CJK strokes especially); NonZero merges them and
  // keeps counters (holes in 口, o, A) open.
  let section = CrossSection.ofPolygons(lay.contours, 'NonZero');
  const bold = opts.bold ?? 0;
  if (bold !== 0) {
    const before = shapeCounts(section);
    section = section.offset(bold, 'Round', 2, 16);
    const after = shapeCounts(section);
    if (bold > 0 && after.holes < before.holes)
      say({ code: 'text.holes-filled', level: 'warn', text: `加粗後有 ${before.holes - after.holes} 個字的內孔被填掉了（口、O、8 這類）；減少加粗或放大字級`, data: { before: before.holes, after: after.holes, bold } });
    // Fewer pieces may be strokes of one character touching (harmless) or neighbours fused (hard to read): a warning, not a failure.
    if (bold > 0 && after.pieces < before.pieces) {
      // Two different things: strokes of one character touching (it still reads), and neighbouring characters fused (it may not).
      const fused = fusedNeighbours(M, lay.glyphs, bold);
      if (fused.length) {
        // Name the characters and say where they are in the text as typed (spaces count), so the field can be highlighted.
        const chars = [...str];
        const at = (g: number) => (lay.glyphChars.length ? lay.glyphChars[g] : g);
        const known = lay.glyphChars.length > 0;
        const pairs = fused.map((i) => (known ? `「${chars[at(i)]}」與「${chars[at(i + 1)]}」（第 ${at(i) + 1}、${at(i + 1) + 1} 個字）` : `第 ${i + 1}、${i + 2} 個有筆畫的字`));
        const note: Note = { code: 'text.merged', level: 'warn', text: `加粗後相鄰的字黏在一起：${pairs.join('；')}；減少加粗或加大字距`, data: { before: before.pieces, after: after.pieces, bold, pairs: fused.length } };
        if (known) note.range = [at(fused[0]), at(fused[fused.length - 1] + 1) + 1];
        say(note);
      }
      else say({ code: 'text.strokes-joined', level: 'info', text: `加粗後同一個字裡有筆畫相連（${before.pieces} 塊變 ${after.pieces} 塊），字與字之間沒有黏住`, data: { before: before.pieces, after: after.pieces, bold } });
    }
    if (bold < 0 && after.pieces > before.pieces)
      say({ code: 'text.broken', level: 'warn', text: `變細後有筆畫斷開（${before.pieces} 塊變 ${after.pieces} 塊）`, data: { before: before.pieces, after: after.pieces, bold } });
  }
  return section;
}

/** Separate pieces and holes of a cross-section (for the bold check). */
function shapeCounts(cs: CrossSection): { pieces: number; holes: number } {
  const polys = cs.toPolygons();
  let holes = 0;
  for (const p of polys) {
    let a = 0;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[i][1] - p[j][1]);
    if (a < 0) holes++;
  }
  return { pieces: polys.length - holes, holes };
}
