/*
 * Shell (hollow to a wall thickness, optionally open at the top or bottom)
 * and rounded / chamfered top and bottom edges, for the shapes where they
 * can be built exactly:
 *
 * - prisms (box, cylinder, text, a straight sketch extrusion): the wall is a
 *   2D inward offset of the section; edges are lofted rings, each ring the
 *   section moved inwards along its corner bisectors, so the faces stay smooth.
 *   If that would fold (an edge flipping, rings crossing) the edge band falls
 *   back to thin stacked layers of Clipper offsets.
 * - solids of revolution (cone, sphere, torus, full-turn sketch revolve): the
 *   profile, mirrored across the axis, is offset in 2D and revolved again.
 * - a tapered / twisted extrusion: shell only, the inner section scaled and
 *   twisted like the outer one at the same heights.
 */
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Finish, Shape } from './types';
import { sketchSection } from './sketch';
import type { SceneDeps } from './build';

type P2 = [number, number];
type EdgeSpec = { kind: 'round' | 'chamfer'; size: number } | null;

export const finishActive = (f: Finish | undefined): f is Finish => !!f && (f.shell > 0 || (f.edge !== 'none' && f.edgeSize > 0));

/** The section and height of a straight prism (in its "up" frame: z from 0 to h), else null. */
function prismOf(s: Shape, deps: SceneDeps): { cs: CrossSection; h: number; flip: boolean; shift: number } | null {
  const { CrossSection } = deps.M;
  switch (s.kind) {
    case 'box': {
      const r = Math.max(0, Math.min(s.r, s.w / 2 - 0.01, s.d / 2 - 0.01));
      const cs = r > 0 ? CrossSection.square([s.w - 2 * r, s.d - 2 * r], true).offset(r, 'Round', 2, 48) : CrossSection.square([s.w, s.d], true);
      return { cs, h: s.h, flip: false, shift: 0 };
    }
    case 'cylinder':
      return { cs: CrossSection.circle(s.d / 2, Math.max(3, Math.round(s.sides))), h: s.h, flip: false, shift: 0 };
    case 'text': {
      const cs = deps.text(s.text, { size: s.size });
      if (cs.isEmpty()) throw new Error('沒有文字');
      return { cs, h: s.depth, flip: false, shift: 0 };
    }
    case 'sketch': {
      if (s.mode !== 'extrude' || (Number(s.taper) || 0) !== 100 || Number(s.twist)) return null;
      const cs = sketchSection(deps.M, s.loops);
      if (cs.isEmpty()) throw new Error('草圖是空的（點太少或線交錯）');
      return { cs, h: s.h, flip: s.dir === 'down', shift: s.dir === 'both' ? -s.h / 2 : 0 };
    }
    default:
      return null;
  }
}

/** Polygon signed area (+ = counter-clockwise). */
function area(p: P2[]) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/** Each corner's direction into the material, scaled so that moving u along it keeps every edge u inside (a miter). */
function miters(poly: P2[]): P2[] | null {
  const n = poly.length;
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i + n - 1) % n], b = poly[i], c = poly[(i + 1) % n];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (l1 < 1e-9 || l2 < 1e-9) return null;
    // Left normals: inside for a counter-clockwise outline and for a clockwise hole alike.
    const n1: P2 = [-(b[1] - a[1]) / l1, (b[0] - a[0]) / l1], n2: P2 = [-(c[1] - b[1]) / l2, (c[0] - b[0]) / l2];
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    if (k < 0.15) return null; // a needle corner: the miter would shoot off
    out.push([(n1[0] + n2[0]) / k, (n1[1] + n2[1]) / k]);
  }
  return out;
}

/** Levels (z, inset) of a prism from z0 to z1 with the given edges. */
function levels(z0: number, z1: number, bot: EdgeSpec, top: EdgeSpec, minSteps = 12): [number, number][] {
  const L: [number, number][] = [];
  const band = (e: EdgeSpec, atBottom: boolean) => {
    if (!e) return atBottom ? [[z0, 0]] : [[z1, 0]];
    const r = e.size;
    const steps = Math.min(32, Math.max(minSteps, Math.ceil(r * 4)));
    const pts: [number, number][] = [];
    if (e.kind === 'chamfer') return atBottom ? [[z0, r], [z0 + r, 0]] : [[z1 - r, 0], [z1, r]];
    for (let k = 0; k <= steps; k++) {
      const f = ((k / steps) * Math.PI) / 2;
      pts.push(atBottom ? [z0 + r - r * Math.cos(f), r - r * Math.sin(f)] : [z1 - r + r * Math.sin(f), r - r * Math.cos(f)]);
    }
    return pts;
  };
  for (const p of [...band(bot, true), ...band(top, false)]) {
    const last = L[L.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 1e-9) {
      last[1] = Math.max(last[1], p[1]);
      continue;
    }
    L.push(p as [number, number]);
  }
  return L;
}

/** A straight prism from z0 to z1 with smooth lofted edge bands (stacked layers if the loft would fold). */
function loft(M: ManifoldToplevel, cs: CrossSection, z0: number, z1: number, bot: EdgeSpec, top: EdgeSpec): Manifold {
  if (!bot && !top) return cs.extrude(z1 - z0).translate([0, 0, z0]);
  const lv = levels(z0, z1, bot, top);
  const polys = cs.toPolygons() as P2[][];
  const mit = polys.map(miters);
  const ringAt = (u: number) => polys.map((p, i) => p.map((q, j) => [q[0] + mit[i]![j][0] * u, q[1] + mit[i]![j][1] * u] as P2));
  let ok = mit.every(Boolean);
  if (ok) {
    // Every ring must keep each edge's direction and stay a clean (non-overlapping) region.
    const total0 = polys.reduce((s, p) => s + area(p), 0);
    for (const [, u] of lv) {
      if (u <= 0) continue;
      const rings = ringAt(u);
      for (let i = 0; i < polys.length && ok; i++)
        for (let j = 0; j < polys[i].length; j++) {
          const a0 = polys[i][j], b0 = polys[i][(j + 1) % polys[i].length], a1 = rings[i][j], b1 = rings[i][(j + 1) % polys[i].length];
          if ((b1[0] - a1[0]) * (b0[0] - a0[0]) + (b1[1] - a1[1]) * (b0[1] - a0[1]) <= 1e-12) {
            ok = false;
            break;
          }
        }
      if (!ok) break;
      const signed = rings.reduce((s, p) => s + area(p), 0);
      const clean = M.CrossSection.ofPolygons(rings, 'Positive');
      const real = clean.area();
      if (!(signed > 0) || signed > total0 + 1e-9 || Math.abs(real - signed) > 1e-6 * Math.max(1, total0)) ok = false;
      if (!ok) break;
    }
  }
  if (ok) {
    try {
      const nv = polys.reduce((s, p) => s + p.length, 0);
      const vert = new Float32Array(lv.length * nv * 3);
      lv.forEach(([z, u], l) => {
        let k = 0;
        for (const ring of ringAt(u)) for (const [x, y] of ring) vert.set([x, y, z], (l * nv + k++) * 3);
      });
      const tri: number[] = [];
      let off = 0;
      for (const p of polys) {
        const n = p.length;
        for (let l = 0; l + 1 < lv.length; l++)
          for (let j = 0; j < n; j++) {
            const a = l * nv + off + j, b = l * nv + off + ((j + 1) % n), c = (l + 1) * nv + off + ((j + 1) % n), d = (l + 1) * nv + off + j;
            tri.push(a, b, c, a, c, d);
          }
        off += n;
      }
      // Caps: the end rings triangulated (indices follow the polygons' points in order).
      const bottom = M.triangulate(ringAt(lv[0][1]), 1e-9);
      for (const [a, b, c] of bottom) tri.push(a, c, b);
      const topIx = (lv.length - 1) * nv;
      const topTris = M.triangulate(ringAt(lv[lv.length - 1][1]), 1e-9);
      for (const [a, b, c] of topTris) tri.push(topIx + a, topIx + b, topIx + c);
      const m = M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: vert, triVerts: new Uint32Array(tri) }));
      if (m.status() === 'NoError' && m.volume() > 0) return m;
    } catch {
      /* fall through to layers */
    }
  }
  // Stacked layers: each band a thin straight slab at its middle inset (Clipper handles any shape).
  const slabs: Manifold[] = [];
  // Edge bands cut into slabs about 0.2 mm tall (a print layer), the straight middle in one piece.
  const dense = levels(z0, z1, bot, top, 24);
  for (let l = 0; l + 1 < dense.length; l++) {
    const [za, ua] = dense[l], [zb, ub] = dense[l + 1];
    const n = ua === 0 && ub === 0 ? 1 : Math.min(30, Math.max(1, Math.ceil((zb - za) / 0.2)));
    for (let k = 0; k < n; k++) {
      const u = ua + ((ub - ua) * (k + 0.5)) / n;
      const sec = u > 1e-9 ? cs.offset(-u, 'Round', 2, 32) : cs;
      const zs = za + ((zb - za) * k) / n, ze = za + ((zb - za) * (k + 1)) / n;
      if (sec.isEmpty() || ze - zs < 1e-9) continue;
      slabs.push(sec.extrude(ze - zs).translate([0, 0, zs]));
    }
  }
  if (!slabs.length) throw new Error('圓角／倒角太大，形狀放不下');
  return M.Manifold.union(slabs);
}

/** Outer and inner edge specs from a finish (the inner one is the outer offset by the wall). */
function edgeSpecs(f: Finish, h: number, open: { top: boolean; bottom: boolean }) {
  const kind = f.edge === 'none' ? null : f.edge;
  const on = (where: 'top' | 'bottom') => !!kind && f.edgeSize > 0 && (f.edgeWhere === 'both' || f.edgeWhere === where);
  const max = (f.edgeWhere === 'both' ? h / 2 : h) - 1e-3;
  const mk = (where: 'top' | 'bottom'): EdgeSpec => {
    if (!on(where)) return null;
    // At an open end the wall is only t thick: the edge can't be bigger than the wall.
    const cap = open[where] && f.shell > 0 ? Math.min(max, f.shell) : max;
    return { kind: kind!, size: Math.max(0, Math.min(f.edgeSize, cap)) };
  };
  const outer = { bottom: mk('bottom'), top: mk('top') };
  const inner = (e: EdgeSpec, where: 'top' | 'bottom'): EdgeSpec => {
    if (!e || open[where]) return null;
    const s = e.kind === 'round' ? e.size - f.shell : e.size - f.shell * (2 - Math.SQRT2);
    return s > 1e-3 ? { kind: e.kind, size: s } : null;
  };
  return { outer, inner: { bottom: inner(outer.bottom, 'bottom'), top: inner(outer.top, 'top') } };
}

/** The finished solid in the shape's own frame, and a note if part of the finish couldn't apply. */
export function finishedSolid(s: Shape, f: Finish, deps: SceneDeps, plain: () => Manifold): { solid: Manifold; note?: string } {
  const { M } = deps;
  const t = f.shell > 0 ? f.shell : 0;
  const wantEdge = f.edge !== 'none' && f.edgeSize > 0;
  const prism = prismOf(s, deps);
  if (prism) {
    const { cs, h, flip, shift } = prism;
    if (!(h > 0)) throw new Error('高度要大於 0');
    // Top / bottom are the body's own +Z / −Z: an extrusion going down has its ends swapped.
    const sw = <T>(top: T, bottom: T) => (flip ? { top: bottom, bottom: top } : { top, bottom });
    const open = sw(f.open === 'top', f.open === 'bottom');
    const where = f.edgeWhere === 'both' ? 'both' : flip ? (f.edgeWhere === 'top' ? 'bottom' : 'top') : f.edgeWhere;
    const { outer, inner } = edgeSpecs({ ...f, edgeWhere: where }, h, open);
    let m = loft(M, cs, 0, h, outer.bottom, outer.top);
    if (t > 0) {
      const z0 = open.bottom ? -1 : t, z1 = open.top ? h + 1 : h - t;
      if (z1 - z0 <= 1e-6) throw new Error(`壁厚 ${t} mm 太厚，高度 ${h} mm 放不下`);
      const ics = cs.offset(-t, 'Round', 2, 48);
      if (ics.isEmpty()) throw new Error(`壁厚 ${t} mm 太厚，形狀裡面放不下`);
      m = m.subtract(loft(M, ics, z0, z1, inner.bottom, inner.top));
    }
    if (flip) m = m.mirror([0, 0, 1]);
    if (shift) m = m.translate([0, 0, shift]);
    return { solid: m };
  }

  // Revolved shapes: profile in (x, z) as a cross-section whose y is z.
  const rev = revolveOf(s, deps);
  if (rev) {
    const { profile, segs } = rev;
    let m = profile.revolve(segs);
    let note: string | undefined;
    if (wantEdge) note = '圓角／倒角只能用在直的擠出（方塊、圓柱、文字、沒有斜度扭轉的草圖）';
    if (t > 0) {
      const box = profile.bounds();
      const big = Math.max(box.max[0], -box.min[0], box.max[1] - box.min[1]) * 2 + 10;
      // Right half mirrored across the axis, so the inside reaches the axis instead of leaving a wall there.
      const half = profile.intersect(M.CrossSection.square([big, 4 * big]).translate([0, -2 * big]));
      let inner = half.add(half.mirror([1, 0])).offset(-t, 'Round', 2, 48);
      if (inner.isEmpty()) throw new Error(`壁厚 ${t} mm 太厚，形狀裡面放不下`);
      if (f.open !== 'none') {
        // Open it straight up (or down) from the inside's end, as wide as the inside is one wall thickness in.
        const ib = inner.bounds();
        const top = f.open === 'top';
        const zEnd = top ? ib.max[1] : ib.min[1];
        const pts = (inner.toPolygons() as P2[][]).flat().filter(([, y]) => Math.abs(y - zEnd) <= t);
        const w = Math.max(0, ...pts.map(([x]) => Math.abs(x)));
        if (w > 1e-3) {
          const ob = box;
          const y0 = top ? zEnd - 0.01 : ob.min[1] - 1, y1 = top ? ob.max[1] + 1 : zEnd + 0.01;
          inner = inner.add(M.CrossSection.square([2 * w, y1 - y0]).translate([-w, y0]));
        } else note = '這個形狀頂端／底端是尖的，沒有地方開口';
      }
      m = m.subtract(inner.revolve(segs));
    }
    return { solid: m, note };
  }

  // A tapered or twisted extrusion: shell only.
  if (s.kind === 'sketch' && s.mode === 'extrude') {
    const base = plain();
    if (!(t > 0)) return { solid: base, note: '有斜度或扭轉的擠出不能做圓角／倒角' };
    const h = s.h;
    const z0 = f.open === 'bottom' ? 0 : t, z1 = f.open === 'top' ? h : h - t;
    if (z1 - z0 <= 1e-6) throw new Error(`壁厚 ${t} mm 太厚，高度 ${h} mm 放不下`);
    const top = Math.max(0, (Number(s.taper) || 0) / 100), twist = Number(s.twist) || 0;
    const sAt = (z: number) => 1 + ((top - 1) * z) / h;
    const ics = sketchSection(M, s.loops, twist ? 1 : 0).offset(-t, 'Round', 2, 48);
    if (ics.isEmpty()) throw new Error(`壁厚 ${t} mm 太厚，形狀裡面放不下`);
    // Built in the up frame from the open end a bit past the outside, then placed like the outer.
    const za = f.open === 'bottom' ? -1 : z0, zb = f.open === 'top' ? h + 1 : z1;
    const sa = sAt(za), sb = sAt(zb);
    if (!(sa > 1e-6)) throw new Error('頂端縮成 0 時不能從頂端開口');
    const tw = (twist * (zb - za)) / h;
    let inner = ics
      .rotate((twist * za) / h)
      .scale([sa, sa])
      .extrude(zb - za, twist ? Math.min(360, Math.max(16, Math.ceil(Math.abs(tw) / 1.5))) : 0, tw, [sb / sa, sb / sa])
      .translate([0, 0, za]);
    if (s.dir === 'down') inner = inner.mirror([0, 0, 1]);
    else if (s.dir === 'both') inner = inner.translate([0, 0, -h / 2]);
    let note = wantEdge ? '有斜度或扭轉的擠出不能做圓角／倒角' : undefined;
    if (top !== 1) note = [note, '有斜度時側壁厚度是水平量的，斜得越多實際越薄'].filter(Boolean).join('；');
    return { solid: base.subtract(inner), note };
  }

  if (s.kind === 'sketch' && s.mode === 'revolve') return { solid: plain(), note: '旋轉不到 360° 的草圖不能抽殼或做圓角' };
  return { solid: plain(), note: '這種形狀不能抽殼或做圓角（只支援方塊、圓柱、圓錐、球、圓環、文字、草圖）' };
}

function revolveOf(s: Shape, deps: SceneDeps): { profile: CrossSection; segs: number } | null {
  const { CrossSection } = deps.M;
  switch (s.kind) {
    case 'cone': {
      const [r1, r2] = [Math.max(0, s.d1) / 2, Math.max(0, s.d2) / 2];
      const pts: P2[] = [[-r1, 0], [r1, 0], [r2, s.h], [-r2, s.h]].filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]) as P2[];
      return { profile: CrossSection.ofPolygons([pts], 'Positive'), segs: 64 };
    }
    case 'sphere':
      return { profile: CrossSection.circle(s.d / 2, 64).translate([0, s.d / 2]), segs: 64 };
    case 'torus':
      return { profile: CrossSection.circle(s.d / 2, 32).translate([(s.D - s.d) / 2, s.d / 2]), segs: 96 };
    case 'sketch': {
      if (s.mode !== 'revolve') return null;
      const deg = Math.max(1, Math.min(360, Math.abs(s.angle) || 360));
      if (deg < 360) return null;
      return { profile: sketchSection(deps.M, s.loops), segs: 96 };
    }
    default:
      return null;
  }
}
