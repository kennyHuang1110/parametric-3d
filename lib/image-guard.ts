/**
 * Checks on a picture file before it is decoded (docs/AI-IMAGE-TO-PRINT-SPEC.md, SEC-02):
 * what the bytes really are (not the name or the browser's guess), how big
 * the file is, and how many pixels it would decode to. Pure: no DOM.
 */

/** Largest file taken, bytes. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
/** Most pixels decoded (a 50-megapixel photo; four bytes each in memory). */
export const MAX_IMAGE_PIXELS = 50_000_000;
/** How much of the file's start the checks need. */
export const HEAD_BYTES = 256 * 1024;

export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'avif' | 'svg';

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/** The format the bytes are in, or null when they are not a picture this tool reads. */
export function sniffImage(b: Uint8Array): ImageKind | null {
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 6 && (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a')) return 'gif';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (b.length >= 26 && ascii(b, 0, 2) === 'BM') return 'bmp';
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp' && /^(avif|avis)$/.test(ascii(b, 8, 4))) return 'avif';
  // SVG is text: an <svg element near the start (after an optional BOM, XML declaration, doctype or comments).
  const text = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(0, Math.min(b.length, 4096)));
  if (/^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) return 'svg';
  return null;
}

const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32 = (b: Uint8Array, at: number) => b[at] * 0x1000000 + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
const u16le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const u24le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
const u32le = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) + b[at + 3] * 0x1000000;

/** Width and height from the file's header, without decoding; null when the header does not say (SVG, AVIF) or is cut short. */
export function headerSize(b: Uint8Array, kind: ImageKind): { width: number; height: number } | null {
  if (kind === 'png') return b.length >= 24 && ascii(b, 12, 4) === 'IHDR' ? { width: u32(b, 16), height: u32(b, 20) } : null;
  if (kind === 'gif') return b.length >= 10 ? { width: u16le(b, 6), height: u16le(b, 8) } : null;
  if (kind === 'bmp') return b.length >= 26 ? { width: Math.abs(u32le(b, 18) | 0), height: Math.abs(u32le(b, 22) | 0) } : null;
  if (kind === 'jpeg') {
    // Walk the segments to the first start-of-frame marker.
    let at = 2;
    while (at + 9 < b.length) {
      if (b[at] !== 0xff) return null;
      const marker = b[at + 1];
      if (marker === 0xff) { at++; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: u16(b, at + 7), height: u16(b, at + 5) };
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { at += 2; continue; }
      at += 2 + u16(b, at + 2);
    }
    return null;
  }
  if (kind === 'webp') {
    if (b.length < 30) return null;
    const chunk = ascii(b, 12, 4);
    if (chunk === 'VP8X') return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
    if (chunk === 'VP8 ') return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (chunk === 'VP8L') {
      const v = u32le(b, 21);
      return { width: (v & 0x3fff) + 1, height: (Math.floor(v / 0x4000) & 0x3fff) + 1 };
    }
  }
  return null;
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;

/** null when the pixel count is fine, else why not. */
export function pixelProblem(width: number, height: number): string | null {
  if (!(width > 0) || !(height > 0)) return '圖片的尺寸讀不出來';
  if (width * height > MAX_IMAGE_PIXELS) return `圖片有 ${Math.round((width * height) / 1e6)} 百萬像素，上限是 ${MAX_IMAGE_PIXELS / 1e6} 百萬：請先縮小再匯入`;
  return null;
}

/**
 * Judge a file from its size, the type the browser reports and its first bytes.
 * `kind` is what the bytes really are; `size` is from the header when it says.
 */
export function checkImageFile(file: { size: number; type: string }, head: Uint8Array): { ok: true; kind: ImageKind; size: { width: number; height: number } | null } | { ok: false; error: string } {
  if (file.size <= 0) return { ok: false, error: '這個檔案是空的' };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: `檔案 ${mb(file.size)}，上限是 ${mb(MAX_IMAGE_BYTES)}：請先縮小再匯入` };
  if (file.type && !file.type.startsWith('image/')) return { ok: false, error: '請選擇圖片檔（PNG、JPG、WebP、SVG…）' };
  const kind = sniffImage(head);
  if (!kind) return { ok: false, error: '檔案內容不是可讀的圖片格式（支援 PNG、JPG、WebP、GIF、BMP、AVIF、SVG）' };
  const size = headerSize(head, kind);
  if (size) {
    const problem = pixelProblem(size.width, size.height);
    if (problem) return { ok: false, error: problem };
  }
  return { ok: true, kind, size };
}
