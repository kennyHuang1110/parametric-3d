import { defineTemplate, p } from '@/lib/template';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { dropCrumbs, repairMesh, type RepairMode } from '@/lib/mesh-repair';

/*
 * Import a model (e.g. from an image-to-3D service) and make it printable:
 * repair, orient, scale, flatten the bottom, and optionally add a base with
 * text and a keyring loop.
 */
const SINK = 0.4; // model sunk into the base so they fuse
const TEXT_H = 0.8;

// Repair is the slow step; keep a few results (plain arrays, not WASM objects).
const cache = new Map<string, { vert: Float32Array; tri: Uint32Array; method: string; dropped: number }>();

const UP: Record<string, [number, number, number]> = {
  z: [0, 0, 0],
  y: [90, 0, 0],
  ny: [-90, 0, 0],
  x: [0, -90, 0],
  nx: [0, 90, 0],
  nz: [180, 0, 0],
};

export default defineTemplate({
  id: 'mesh-prep',
  name: '匯入模型整理',
  description: '匯入 STL／OBJ／GLB（例如圖片轉 3D 的結果），自動修復、轉正、縮放、切平底部，可加底座、文字和吊環。',
  fonts: ['noto-sans-tc-bold'],
  params: {
    model: p.mesh({ label: '模型檔', group: '模型', help: '檔案只存在這個瀏覽器裡，不會上傳。' }),
    repair: p.select({
      label: '修復', default: 'auto', group: '模型',
      options: [
        { value: 'auto', label: '自動（完整的模型原樣使用）' },
        { value: 'rebuild', label: '一律重建（有破洞、多層面時）' },
      ],
      help: '重建會用體素重新包一層外皮，能補洞、去掉內部的面，但小於細緻度的細節會不見。',
    }),
    detail: p.integer({ label: '重建細緻度', min: 60, max: 320, default: 160, group: '模型', help: '需要重建時，最長邊切成幾格。越高越細，也越慢；又大又方的模型會自動降一點，避免記憶體不足。' }),
    crumbs: p.boolean({ label: '移除漂浮碎片', default: true, group: '模型', help: '刪掉體積不到最大塊 1% 的小碎片。' }),
    maxTris: p.select({
      label: '三角面上限', default: '200000', group: '模型',
      options: [
        { value: '50000', label: '5 萬（最快）' },
        { value: '200000', label: '20 萬' },
        { value: '500000', label: '50 萬' },
        { value: '0', label: '不簡化' },
      ],
      help: '超過就簡化。印出來看不出差別，預覽和檢查會快很多。',
    }),
    up: p.select({
      label: '哪一面朝上', default: 'z', group: '擺放',
      options: [
        { value: 'z', label: '+Z（原樣）' },
        { value: 'y', label: '+Y（很多 OBJ 是這樣）' },
        { value: 'ny', label: '−Y' },
        { value: 'x', label: '+X' },
        { value: 'nx', label: '−X' },
        { value: 'nz', label: '−Z（上下顛倒）' },
      ],
      help: 'GLB 已自動轉成 Z 朝上。',
    }),
    spin: p.number({ label: '水平旋轉', unit: '°', min: -180, max: 180, step: 5, default: 0, group: '擺放' }),
    tilt: p.number({ label: '前後傾斜', unit: '°', min: -90, max: 90, step: 1, default: 0, group: '擺放', help: '讓模型往前或往後倒一點，找比較穩的站姿。' }),
    sizeBy: p.select({
      label: '尺寸', default: 'height', group: '尺寸',
      options: [
        { value: 'height', label: '指定高度' },
        { value: 'longest', label: '指定最長邊' },
        { value: 'scale', label: '原始單位當 mm，再縮放 %' },
      ],
    }),
    size: p.number({ label: '目標', unit: 'mm', min: 5, max: 320, step: 1, default: 60, group: '尺寸', visibleIf: (v) => v.sizeBy !== 'scale' }),
    scale: p.number({ label: '縮放', unit: '%', min: 1, max: 10000, step: 1, default: 100, group: '尺寸', visibleIf: (v) => v.sizeBy === 'scale' }),
    cut: p.number({ label: '切平底部', unit: 'mm', min: 0, max: 50, step: 0.2, default: 0, group: '尺寸', help: '從最低點往上切掉這麼多，讓底部平貼列印床。' }),
    base: p.select({
      label: '底座', default: 'none', group: '底座',
      options: [
        { value: 'none', label: '不加' },
        { value: 'round', label: '圓形' },
        { value: 'rect', label: '方形' },
      ],
    }),
    baseH: p.number({ label: '底座厚度', unit: 'mm', min: 1, max: 20, step: 0.2, default: 3, group: '底座', visibleIf: (v) => v.base !== 'none' }),
    margin: p.number({ label: '底座外擴', unit: 'mm', min: 0, max: 40, step: 0.5, default: 4, group: '底座', visibleIf: (v) => v.base !== 'none' }),
    label: p.text({ label: '底座上的字', default: '', maxLength: 24, group: '底座', placeholder: '留空就不加', visibleIf: (v) => v.base !== 'none' }),
    fontSize: p.number({ label: '字級', unit: 'mm', min: 3, max: 20, step: 0.5, default: 6, group: '底座', visibleIf: (v) => v.base !== 'none' }),
    loop: p.boolean({ label: '頂端吊環', default: false, group: '吊環', help: '鑰匙圈或吊飾用，放在模型最高點。' }),
    loopD: p.number({ label: '吊環外徑', unit: 'mm', min: 5, max: 15, step: 0.5, default: 8, group: '吊環', visibleIf: (v) => v.loop === true }),
    modelColor: p.color({ label: '模型顏色', default: '#e8e2d6', group: '顏色' }),
    baseColor: p.color({ label: '底座顏色', default: '#3b4048', group: '顏色' }),
    textColor: p.color({ label: '文字顏色', default: '#e67e22', group: '顏色' }),
  },

  build: ({ v, M, text, meshes }) => {
    const { Manifold, CrossSection } = M;
    const notes: string[] = [];
    const raw = meshes.model;

    // 1. Repair (cached).
    let solid: Manifold;
    if (raw) {
      const key = `${raw.id}|${v.repair}|${v.detail}|${v.crumbs}|${v.maxTris}`;
      let hit = cache.get(key);
      if (!hit) {
        const r = repairMesh(M, raw, v.repair as RepairMode, v.detail);
        let m = r.solid;
        let dropped = 0;
        if (v.crumbs) ({ solid: m, dropped } = dropCrumbs(M, m, 0.01));
        m = simplifyTo(m, Number(v.maxTris));
        const mesh = m.getMesh();
        const vert = mesh.numProp === 3 ? mesh.vertProperties.slice() : stripProps(mesh.vertProperties, mesh.numProp);
        hit = { vert, tri: mesh.triVerts.slice(), method: r.method, dropped };
        cache.set(key, hit);
        while (cache.size > 3) cache.delete(cache.keys().next().value!);
      }
      solid = Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: hit.vert, triVerts: hit.tri }));
      if (hit.method === 'rebuilt') notes.push(v.repair === 'auto' ? '模型不是封閉實體，已自動重建外皮' : '已重建外皮');
      if (hit.dropped) notes.push(`移除了 ${hit.dropped} 塊漂浮碎片`);
    } else {
      solid = sample(M);
      notes.push('尚未匯入模型，顯示範例');
    }

    // 2. Orient: which axis is up, then tilt and spin.
    solid = solid.rotate(UP[v.up]).rotate([v.tilt, 0, 0]).rotate([0, 0, v.spin]);

    // 3. Scale.
    let b = solid.boundingBox();
    const dims = [0, 1, 2].map((k) => b.max[k] - b.min[k]);
    const k =
      v.sizeBy === 'height' ? v.size / dims[2] : v.sizeBy === 'longest' ? v.size / Math.max(...dims) : v.scale / 100;
    solid = solid.scale([k, k, k]);
    b = solid.boundingBox();
    solid = solid.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]);

    // 4. Flatten the bottom.
    if (v.cut > 0) {
      solid = solid.trimByPlane([0, 0, 1], v.cut).translate([0, 0, -v.cut]);
      if (solid.isEmpty()) throw new Error('切平太多，整個模型都切掉了');
    }
    const footprint = solid.boundingBox();

    // 5. Keyring loop at the highest point.
    if (v.loop) {
      const R = v.loopD / 2, r = R * 0.5, t = Math.min(3, R * 0.8);
      const top = footprint.max[2];
      // Centre over the top 2 mm of the model.
      const cap = solid.trimByPlane([0, 0, 1], top - 2).boundingBox();
      const cx = (cap.min[0] + cap.max[0]) / 2, cy = (cap.min[1] + cap.max[1]) / 2;
      const ring = CrossSection.circle(R, 48)
        .subtract(CrossSection.circle(r, 48))
        .extrude(t, 0, 0, [1, 1], true)
        .rotate([90, 0, 0])
        .translate([cx, cy, top + R - 1.2]);
      solid = solid.add(ring);
    }

    const parts: { name: string; color: string; object: string; solid: Manifold }[] = [];
    if (v.base === 'none') {
      parts.push({ name: '模型', color: v.modelColor, object: '模型', solid });
      return { parts, notes };
    }

    // 6. Base under the model (and text in front of it).
    const fb = footprint;
    let label = text(v.label, { size: v.fontSize });
    const hasText = !label.isEmpty();
    let textD = 0;
    const w0 = fb.max[0] - fb.min[0] + 2 * v.margin;
    if (hasText) {
      const lb = label.bounds();
      // Never zero or negative (a narrow model with no margin would mirror the text).
      const kk = Math.max(0.05, Math.min(1, (w0 - 4) / (lb.max[0] - lb.min[0])));
      label = label.translate([-(lb.min[0] + lb.max[0]) / 2, -(lb.min[1] + lb.max[1]) / 2]).scale([kk, kk]);
      textD = (lb.max[1] - lb.min[1]) * kk + 4;
    }
    let base: Manifold;
    let textY = 0;
    if (v.base === 'round') {
      const R = Math.hypot(Math.max(-fb.min[0], fb.max[0]), Math.max(-fb.min[1], fb.max[1])) + v.margin;
      // Text sits in the front part of the disc; grow the disc if it can't fit.
      const RR = hasText ? Math.max(R, Math.max(-fb.min[1], fb.max[1]) + textD + 2) : R;
      base = Manifold.cylinder(v.baseH, RR, RR, 96);
      textY = fb.min[1] - textD / 2;
    } else {
      const x0 = fb.min[0] - v.margin, x1 = fb.max[0] + v.margin;
      const y0 = fb.min[1] - v.margin - textD, y1 = fb.max[1] + v.margin;
      base = Manifold.cube([x1 - x0, y1 - y0, v.baseH]).translate([x0, y0, 0]);
      textY = fb.min[1] - v.margin / 2 - textD / 2;
    }
    parts.push({ name: '模型', color: v.modelColor, object: '模型', solid: solid.translate([0, 0, v.baseH - SINK]).subtract(base) });
    parts.push({ name: '底座', color: v.baseColor, object: '模型', solid: base });
    if (hasText) {
      parts.push({
        name: '文字', color: v.textColor, object: '模型',
        // Clipped to the base outline (matters on a round base).
        solid: label.translate([0, textY]).extrude(TEXT_H).translate([0, 0, v.baseH]).intersect(base.scale([1, 1, 10])),
      });
    }
    return { parts, notes };
  },
});

function simplifyTo(m: Manifold, max: number) {
  if (!max || m.numTri() <= max) return m;
  // Smallest tolerance (growing gently from tiny) that gets under the limit,
  // so the model keeps as much detail as the limit allows.
  const b = m.boundingBox();
  const size = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  let tol = size * 2e-5;
  let out = m;
  for (let i = 0; i < 30 && out.numTri() > max; i++) {
    out = m.simplify(tol);
    tol *= 1.4;
  }
  return out;
}

function stripProps(vp: Float32Array, numProp: number) {
  const n = vp.length / numProp;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = vp[i * numProp + k];
  return out;
}

/** Placeholder until a file is imported: a little snowman, smooth-unioned. */
function sample(M: ManifoldToplevel) {
  const balls: [number, number, number, number][] = [
    [0, 0, 18, 18],
    [0, 0, 44, 12],
    [0, -11, 46, 2.5],
    [-13, 0, 30, 4],
    [13, 0, 30, 4],
  ];
  const k = 4;
  const sdf = (p: [number, number, number]) => {
    // Smooth max of (r - distance), i.e. inside positive.
    let s = 0;
    for (const [x, y, z, r] of balls) s += Math.exp((r - Math.hypot(p[0] - x, p[1] - y, p[2] - z)) / k);
    return k * Math.log(s);
  };
  return M.Manifold.levelSet(sdf as never, { min: [-25, -25, -2], max: [25, 25, 60] } as never, 1);
}
