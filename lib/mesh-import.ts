/*
 * Read STL (binary / ASCII), OBJ and GLB into a welded triangle list.
 * Pure functions with no DOM or WASM: used by the geometry worker and by tests.
 * Coordinates come out Z-up in file units (glTF's Y-up is turned to Z-up).
 */
import type { RawMesh } from './template';

export const MESH_EXTENSIONS = ['.stl', '.obj', '.glb'];
const MAX_TRIANGLES = 3_000_000;

export class MeshImportError extends Error {}

export function parseMeshFile(name: string, buf: ArrayBuffer, id = name): RawMesh {
  const ext = name.toLowerCase().slice(name.lastIndexOf('.'));
  let soup: number[] | Float32Array;
  if (ext === '.stl') soup = parseStl(buf);
  else if (ext === '.obj') soup = parseObj(new TextDecoder().decode(buf));
  else if (ext === '.glb') soup = parseGlb(buf);
  else throw new MeshImportError(`不支援的格式：${ext || name}（可用 STL、OBJ、GLB）`);
  if (soup.length === 0) throw new MeshImportError('檔案裡沒有三角面');
  if (soup.length / 9 > MAX_TRIANGLES) throw new MeshImportError(`三角面太多（${Math.round(soup.length / 9).toLocaleString()}），上限 300 萬`);
  return { name, id, ...weld(soup) };
}

/** Merge corners with identical coordinates; drop triangles that collapse. */
function weld(soup: ArrayLike<number>) {
  const map = new Map<string, number>();
  const pos: number[] = [];
  const idx: number[] = [];
  const f32 = new Float32Array(3);
  for (let t = 0; t < soup.length; t += 9) {
    const tri = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      f32[0] = soup[t + c * 3];
      f32[1] = soup[t + c * 3 + 1];
      f32[2] = soup[t + c * 3 + 2];
      if (!Number.isFinite(f32[0]) || !Number.isFinite(f32[1]) || !Number.isFinite(f32[2])) {
        tri[0] = tri[1] = tri[2] = -1;
        break;
      }
      const key = `${f32[0]},${f32[1]},${f32[2]}`;
      let i = map.get(key);
      if (i === undefined) {
        i = pos.length / 3;
        map.set(key, i);
        pos.push(f32[0], f32[1], f32[2]);
      }
      tri[c] = i;
    }
    if (tri[0] < 0 || tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) continue;
    idx.push(tri[0], tri[1], tri[2]);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

/* ---------- STL ---------- */

function parseStl(buf: ArrayBuffer): Float32Array | number[] {
  const dv = new DataView(buf);
  if (buf.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    // Binary when the size fits the triangle count: exactly, or with trailing
    // bytes if it doesn't read as text (many binary STLs say "solid" in the header).
    const head = new TextDecoder().decode(buf.slice(0, Math.min(1024, buf.byteLength)));
    const text = /^\s*solid/.test(head) && /facet\s+normal/.test(head);
    if (n > 0 && 84 + n * 50 <= buf.byteLength && (84 + n * 50 === buf.byteLength || !text)) {
      const out = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) {
        const o = 84 + i * 50 + 12; // skip the normal
        for (let k = 0; k < 9; k++) out[i * 9 + k] = dv.getFloat32(o + k * 4, true);
      }
      return out;
    }
  }
  const text = new TextDecoder().decode(buf);
  if (!/^\s*solid/.test(text) || !/facet/.test(text)) throw new MeshImportError('看不懂這個 STL（不是二進位也不是文字格式）');
  const out: number[] = [];
  const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
  for (let m; (m = re.exec(text)); ) out.push(+m[1], +m[2], +m[3]);
  if (out.length % 9) throw new MeshImportError('STL 的頂點數不是 3 的倍數');
  return out;
}

/* ---------- OBJ ---------- */

function parseObj(text: string): number[] {
  const v: number[] = [];
  const out: number[] = [];
  const corner = (tok: string) => {
    let i = parseInt(tok, 10); // "7/2/3" → 7
    if (!Number.isFinite(i) || i === 0) throw new MeshImportError(`OBJ 的面索引看不懂：${tok}`);
    i = i < 0 ? v.length / 3 + i : i - 1;
    if (i < 0 || i >= v.length / 3) throw new MeshImportError('OBJ 的面指到不存在的頂點');
    return i;
  };
  for (const line of text.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === 'v') v.push(+parts[1], +parts[2], +parts[3]);
    else if (parts[0] === 'f' && parts.length >= 4) {
      const ids = parts.slice(1).map(corner);
      for (let k = 1; k + 1 < ids.length; k++) {
        for (const i of [ids[0], ids[k], ids[k + 1]]) out.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
      }
    }
  }
  return out;
}

/* ---------- GLB ---------- */

interface Gltf {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: { mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number; mode?: number; extensions?: object }[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  extensionsRequired?: string[];
}

function parseGlb(buf: ArrayBuffer): number[] {
  const dv = new DataView(buf);
  if (buf.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new MeshImportError('不是 GLB 檔（檔頭不對）');
  let json: Gltf | null = null;
  let bin: DataView | null = null;
  for (let o = 12; o + 8 <= buf.byteLength; ) {
    const len = dv.getUint32(o, true);
    const type = dv.getUint32(o + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, o + 8, len)));
    else if (type === 0x004e4942) bin = new DataView(buf, o + 8, len);
    o += 8 + len;
  }
  if (!json) throw new MeshImportError('GLB 裡沒有 JSON 區塊');
  const compressed = (json.extensionsRequired ?? []).filter((e) => /draco|meshopt/i.test(e));
  if (compressed.length) throw new MeshImportError(`GLB 用了壓縮（${compressed.join('、')}），請匯出成未壓縮的 GLB 或改用 STL／OBJ`);
  const g = json;

  const read = (ai: number): { get: (i: number, k: number) => number; count: number; size: number } => {
    const a = g.accessors?.[ai];
    if (!a || a.bufferView === undefined || !bin) throw new MeshImportError('GLB 的資料區塊不完整');
    const bv = g.bufferViews![a.bufferView];
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type] ?? 1;
    const bytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType] ?? 4;
    const stride = bv.byteStride || size * bytes;
    const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const b = bin;
    const fn = {
      5120: (o: number) => b.getInt8(o),
      5121: (o: number) => b.getUint8(o),
      5122: (o: number) => b.getInt16(o, true),
      5123: (o: number) => b.getUint16(o, true),
      5125: (o: number) => b.getUint32(o, true),
      5126: (o: number) => b.getFloat32(o, true),
    }[a.componentType];
    if (!fn) throw new MeshImportError('GLB 的資料型別不支援');
    return { get: (i, k) => fn(base + i * stride + k * bytes), count: a.count, size };
  };

  const out: number[] = [];
  const visit = (ni: number, parent: number[], depth: number) => {
    const node = g.nodes?.[ni];
    if (!node || depth > 64) return;
    const m = mul(parent, nodeMatrix(node));
    if (node.mesh !== undefined) {
      for (const prim of g.meshes?.[node.mesh]?.primitives ?? []) {
        if ((prim.mode ?? 4) !== 4) continue; // triangles only
        if (prim.attributes.POSITION === undefined) continue;
        const P = read(prim.attributes.POSITION);
        const I = prim.indices !== undefined ? read(prim.indices) : null;
        const n = I ? I.count : P.count;
        // A mirroring transform turns triangles inside out: swap two corners back.
        const flip = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]) < 0;
        for (let t = 0; t + 2 < n; t += 3) {
          for (const c of flip ? [0, 2, 1] : [0, 1, 2]) {
            const vi = I ? I.get(t + c, 0) : t + c;
            const x = P.get(vi, 0), y = P.get(vi, 1), z = P.get(vi, 2);
            const X = m[0] * x + m[4] * y + m[8] * z + m[12];
            const Y = m[1] * x + m[5] * y + m[9] * z + m[13];
            const Z = m[2] * x + m[6] * y + m[10] * z + m[14];
            out.push(X, -Z, Y); // Y-up → Z-up
          }
        }
      }
    }
    for (const c of node.children ?? []) visit(c, m, depth + 1);
  };
  // No scene: start from the nodes nobody lists as a child (else children are drawn twice).
  const kids = new Set((g.nodes ?? []).flatMap((n) => n.children ?? []));
  const roots = g.scenes?.[g.scene ?? 0]?.nodes ?? (g.nodes ?? []).map((_, i) => i).filter((i) => !kids.has(i));
  for (const r of roots) visit(r, IDENTITY, 0);
  return out;
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Column-major 4×4 product a·b. */
function mul(a: number[], b: number[]) {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function nodeMatrix(n: { matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }) {
  if (n.matrix?.length === 16) return n.matrix;
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
