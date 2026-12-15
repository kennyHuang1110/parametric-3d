import { defineTemplate, p } from '@/lib/template';
import { inkField, sampleField, sampleScene } from '@/lib/image';

export default defineTemplate({
  id: 'lithophane',
  name: '浮雕燈片',
  description: '上傳照片做成背光燈片：越暗的地方越厚，對著光就看得到照片。',
  params: {
    image: p.image({
      label: '照片',
      group: '圖片',
      help: '會轉成灰階、長邊縮到 600 px。對比強的照片效果較好。',
    }),
    invert: p.boolean({ label: '反轉明暗', default: false, group: '圖片', help: '一般不用勾；勾了變成負片。' }),
    width: p.number({ label: '寬度', unit: 'mm', min: 30, max: 220, step: 1, default: 100, group: '尺寸', help: '含外框；高度依照片比例。' }),
    minThickness: p.number({ label: '最薄', unit: 'mm', min: 0.4, max: 2, step: 0.1, default: 0.8, group: '厚度', help: '照片最亮處的厚度。' }),
    maxThickness: p.number({ label: '最厚', unit: 'mm', min: 1.5, max: 6, step: 0.1, default: 3.2, group: '厚度', help: '照片最暗處的厚度。' }),
    resolution: p.number({
      label: '取樣間距', unit: 'mm', min: 0.2, max: 1, step: 0.05, default: 0.4, group: '品質',
      help: '越小越細，但三角面越多、生成越慢。約等於噴嘴寬度即可。',
    }),
    border: p.number({ label: '外框寬', unit: 'mm', min: 0, max: 10, step: 0.5, default: 3, group: '外框' }),
    curve: p.number({
      label: '彎曲角度', unit: '°', min: 0, max: 180, step: 5, default: 0, group: '外框',
      help: '0 是平板（平放列印）；大於 0 會捲成弧形並直立列印。',
    }),
  },

  validate: (v) => {
    if (v.maxThickness <= v.minThickness + 0.2) return '最厚要比最薄多 0.2 mm 以上';
    if (v.border * 2 >= v.width - 10) return '外框太寬';
    return true;
  },

  build: ({ v, M, images }) => {
    const img = images.image ?? sampleScene();
    const ink = inkField(img, v.invert);

    const W = v.width;
    const innerW = W - 2 * v.border;
    const innerH = (innerW * img.height) / img.width;
    const H = innerH + 2 * v.border;
    const nx = Math.max(2, Math.round(W / v.resolution) + 1);
    const ny = Math.max(2, Math.round(H / v.resolution) + 1);
    const dx = W / (nx - 1), dy = H / (ny - 1);

    // Thickness per grid point; the frame is solid at full thickness.
    const thickness = (x: number, y: number) => {
      const ix = x - v.border, iy = y - v.border;
      if (ix < 0 || iy < 0 || ix > innerW || iy > innerH) return v.maxThickness;
      // y grows upward in the model, image rows grow downward.
      const px = (ix / innerW) * img.width - 0.5;
      const py = ((innerH - iy) / innerH) * img.height - 0.5;
      const k = sampleField(ink, img.width, img.height, px, py);
      return v.minThickness + (v.maxThickness - v.minThickness) * k;
    };

    // Height-field solid: top grid, side walls, bottom fan around a centre point.
    const top = nx * ny;
    const perimeter: number[] = []; // grid indices, counter-clockwise seen from above
    for (let i = 0; i < nx - 1; i++) perimeter.push(i);
    for (let j = 0; j < ny - 1; j++) perimeter.push(j * nx + nx - 1);
    for (let i = nx - 1; i > 0; i--) perimeter.push((ny - 1) * nx + i);
    for (let j = ny - 1; j > 0; j--) perimeter.push(j * nx);

    // Flat: the bottom is a fan around a centre point. Curved: warping only
    // moves vertices, so a fan's triangles would become chords cutting across
    // the arc (a wedge of plastic behind the image). The bottom then gets
    // columns close enough that a chord strays under 0.01 mm from the arc
    // (the bend is only along X); its edge rows/columns match the top's points.
    const curved = v.curve > 0;
    const R = curved ? W / ((v.curve * Math.PI) / 180) : Infinity;
    const step = curved ? Math.max(1, Math.floor(Math.sqrt(8 * R * 0.01) / dx)) : 1;
    const coarse: number[] = [];
    for (let i = 0; i < nx - 1; i += step) coarse.push(i);
    coarse.push(nx - 1);
    const all = Array.from({ length: nx }, (_, i) => i);
    const rowCols = (j: number) => (j === 0 || j === ny - 1 ? all : coarse);

    const xyz: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) xyz.push(i * dx, j * dy, thickness(i * dx, j * dy));
    const tris: number[] = [];
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx + 1, d = a + nx;
        tris.push(a, b, c, a, c, d);
      }
    }
    const P = perimeter.length;
    let bottomOf: (n: number) => number;
    if (curved) {
      // Bottom vertices by grid position.
      const at = new Map<number, number>();
      const bv = (i: number, j: number) => {
        const g = j * nx + i;
        let k = at.get(g);
        if (k === undefined) {
          k = xyz.length / 3;
          xyz.push(i * dx, j * dy, 0);
          at.set(g, k);
        }
        return k;
      };
      // Between two rows (both straight, parallel): zip along X, facing down.
      for (let j = 0; j < ny - 1; j++) {
        const L = rowCols(j), U = rowCols(j + 1);
        let p = 0, q = 0;
        while (p < L.length - 1 || q < U.length - 1) {
          if (q === U.length - 1 || (p < L.length - 1 && L[p + 1] <= U[q + 1])) {
            tris.push(bv(L[p], j), bv(U[q], j + 1), bv(L[p + 1], j));
            p++;
          } else {
            tris.push(bv(L[p], j), bv(U[q], j + 1), bv(U[q + 1], j + 1));
            q++;
          }
        }
      }
      bottomOf = (n) => bv(perimeter[n] % nx, Math.floor(perimeter[n] / nx));
    } else {
      const base = xyz.length / 3;
      perimeter.forEach((g) => xyz.push(xyz[g * 3], xyz[g * 3 + 1], 0));
      const centre = xyz.length / 3;
      xyz.push(W / 2, H / 2, 0);
      for (let n = 0; n < P; n++) tris.push(centre, base + ((n + 1) % P), base + n); // bottom, facing down
      bottomOf = (n) => base + n;
    }
    for (let n = 0; n < P; n++) {
      const ta = perimeter[n], tb = perimeter[(n + 1) % P];
      const ba = bottomOf(n), bb = bottomOf((n + 1) % P);
      tris.push(ba, bb, tb, ba, tb, ta); // side wall, outward
    }
    const verts = Float32Array.from(xyz);

    let solid = M.Manifold.ofMesh(
      new M.Mesh({ numProp: 3, vertProperties: verts, triVerts: Uint32Array.from(tris) }),
    );

    if (curved) {
      // Roll around the Z axis and stand it up: image x → arc, image y → height,
      // thickness → radius. (x, z, y) ordering keeps the mesh right-handed.
      solid = solid.warpBatch((p, count) => {
        for (let i = 0; i < count; i++) {
          const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
          const theta = (x - W / 2) / R;
          const r = R + z;
          p[i * 3] = r * Math.sin(theta);
          p[i * 3 + 1] = -r * Math.cos(theta);
          p[i * 3 + 2] = y;
        }
      });
    }

    return { parts: [{ name: '燈片', color: '#e8e4da', solid }] };
  },
});
