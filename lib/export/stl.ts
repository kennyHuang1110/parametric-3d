import type { MeshPart } from '../geometry-types';

/** Binary STL of all parts in one file (units: mm). */
export function toBinaryStl(parts: MeshPart[]): Blob {
  const triCount = parts.reduce((n, p) => n + p.indices.length / 3, 0);
  const buffer = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buffer);

  const header = 'parametric-3d binary STL';
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i));
  view.setUint32(80, triCount, true);

  let o = 84;
  for (const { positions: P, indices: I } of parts) {
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;

      for (const f of [nx, ny, nz]) { view.setFloat32(o, f, true); o += 4; }
      for (const idx of [a, b, c]) {
        view.setFloat32(o, P[idx], true);
        view.setFloat32(o + 4, P[idx + 1], true);
        view.setFloat32(o + 8, P[idx + 2], true);
        o += 12;
      }
      view.setUint16(o, 0, true);
      o += 2;
    }
  }
  return new Blob([buffer], { type: 'model/stl' });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
