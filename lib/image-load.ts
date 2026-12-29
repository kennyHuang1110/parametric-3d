import { checkImageFile, HEAD_BYTES, pixelProblem } from './image-guard';
import { isImageValue } from './template';

/**
 * Downscale to maxSize and convert to grayscale PNG (alpha kept), so the value
 * stays small enough for presets and localStorage. SVG works via <img>.
 */
export async function imageFileToValue(file: Blob, maxSize: number, keepColor = false): Promise<string> {
  // What the bytes really are, the file size and the pixel count, before anything is decoded.
  const verdict = checkImageFile(file, new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
  if (!verdict.ok) throw new Error(verdict.error);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth || 512, h0 = img.naturalHeight || 512;
    // Formats whose header does not give the size (SVG, AVIF) are judged once decoded.
    const tooBig = pixelProblem(w0, h0);
    if (tooBig) throw new Error(tooBig);
    const s = Math.min(1, maxSize / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * s)), h = Math.max(1, Math.round(h0 * s));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    if (!keepColor) {
      const data = ctx.getImageData(0, 0, w, h);
      const d = data.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = d[i + 1] = d[i + 2] = g;
      }
      ctx.putImageData(data, 0, 0);
    }
    const out = canvas.toDataURL('image/png');
    if (!isImageValue(out)) throw new Error('圖片轉換後太大');
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
