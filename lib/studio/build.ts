/*
 * Evaluate a project into solids. Pure: the caller supplies Manifold, text,
 * imported meshes and template builds, so this runs in the worker and in tests.
 *
 * Timeline semantics: bodies apply in order. An added body takes its overlap
 * away from earlier parts (so parts stay disjoint and keep their own colour);
 * a cut or intersect body applies to every part before it.
 */
import { noteText, toNote, type BodyNote, type Note, type NoteLike } from '../notes';
import { pathPoints, profileHalfWidth, profileSection, sweepIssues, sweepSolid } from './sweep';
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import type { RawMesh, TextOptions, Values } from '../template';
import { repairMesh } from '../mesh-repair';
import { sketchSection } from './sketch';
import { finishActive, finishedSolid } from './finish';
import type { Body, Project, Shape } from './types';
import { imageSolids } from './image-body';
import { fastenerSolid } from '../hardware';
import { splitPart, type SplitShape } from './split';
import type { GrayImage } from '../image';

export interface SceneDeps {
  M: ManifoldToplevel;
  text: (s: string, o: TextOptions) => CrossSection;
  /** Imported meshes by their param value ("mesh:<hash>/<name>"). */
  meshes: Record<string, RawMesh>;
  /** A template's parts unioned (with the template's own layout remarks, when it has any), or throws. */
  template: (id: string, values: Values) => Manifold | { solid: Manifold; notes?: NoteLike[] };
  /** Decoded pictures by their data URL (image bodies; missing = the built-in sample). */
  images?: Record<string, GrayImage>;
}

export interface SceneOut {
  /** Final, disjoint added parts. */
  parts: { bodyId: string; name: string; color: string; solid: Manifold; /** A print object of its own (split halves). */ object?: { key: string; name: string } }[];
  /** Placed cut / intersect bodies, to draw as ghosts. */
  tools: { bodyId: string; name: string; op: 'cut' | 'intersect'; solid: Manifold }[];
  /** Each body's shape in its own frame (one copy, before placement). */
  local: { bodyId: string; solid: Manifold }[];
  notes: string[];
  /** Layout remarks of template bodies (text too wide, outside the shape…), each bound to its body. */
  issues: BodyNote[];
  /**
   * For the body being sketched: outlines of everything before it where it
   * meets the sketch plane, in sketch coordinates (to trace or snap to).
   */
  ref: [number, number][][];
  /** Steps that did nothing, broke or undid an earlier one (shown in the timeline). */
  steps: StepNote[];
}

export interface StepNote {
  bodyId: string;
  level: 'warn' | 'error';
  msg: string;
}

/** Smallest volume change (mm³) that counts as a cut touching something. */
const TOUCH = 1e-3;

type Box = { min: number[]; max: number[] };
const boxesMeet = (a: Box, b: Box) => [0, 1, 2].every((k) => a.min[k] <= b.max[k] + 1e-6 && b.min[k] <= a.max[k] + 1e-6);
const sumVolume = (ps: { solid: Manifold }[]) => ps.reduce((n, p) => n + p.solid.volume(), 0);

// Shapes are cached as plain arrays (WASM objects are freed after each build).
const cache = new Map<string, { vert: Float32Array; tri: Uint32Array }>();
/** Layout remarks of template bodies by the same key as their cached mesh, so a cache hit still reports them. */
const templateNotes = new Map<string, Note[]>();

export function buildScene(project: Project, deps: SceneDeps, focus?: string | null): SceneOut {
  const { M } = deps;
  const out: SceneOut = { parts: [], tools: [], local: [], notes: [], issues: [], ref: [], steps: [] };
  // A body's remarks: kept with its id, and anything beyond information is a step warning too (so the status is never a green tick).
  const issue = (b: Body) => (n: Note) => {
    // A hidden body is still shaped (for its outline) but is not part of the model: it has nothing to report.
    if (b.hidden) return;
    out.issues.push({ ...n, bodyId: b.id });
    if (n.level !== 'info') warn(b, n.text);
  };
  let parts: SceneOut['parts'] = [];
  const warn = (b: Body, msg: string, level: StepNote['level'] = 'warn') => out.steps.push({ bodyId: b.id, level, msg });
  // Earlier cuts, to tell when a later added body fills one back in.
  const cuts: { name: string; solid: Manifold; box: Box }[] = [];
  // Text and what it sits on (cut text: the parts it was cut into), to tell when a name runs off the edge.
  const texts: { b: Body; solid: Manifold; under: Manifold[] | null }[] = [];

  for (const b of project.bodies) {
    if (b.id === focus && parts.length) {
      try {
        out.ref = planeOutline(M.Manifold.union(parts.map((p) => p.solid)), b);
      } catch {
        /* reference only */
      }
    }
    let local: Manifold;
    // Image bodies can carry a second-colour part, placed and kept with the body.
    let reliefs: { name: string; color: string; solid: Manifold }[] = [];
    try {
      if (b.shape.kind === 'image') {
        const r = imageSolids(M, deps.images?.[b.shape.src], b.shape);
        // imageSolids returns a main solid or at least one relief; without a main the first relief stands in.
        local = r.main ?? r.reliefs[0].solid;
        reliefs = r.main ? r.reliefs : r.reliefs.slice(1);
      } else if (finishActive(b.finish)) {
        const r = finishedSolid(b.shape, b.finish, deps, () => shapeSolid(b.shape, deps, (m) => warn(b, m), issue(b)));
        local = r.solid;
        if (r.note) out.notes.push(`「${b.name}」：${r.note}`);
      } else local = shapeSolid(b.shape, deps, (m) => warn(b, m), issue(b));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      out.notes.push(`「${b.name}」：${msg}`);
      warn(b, msg, 'error');
      continue;
    }
    out.local.push({ bodyId: b.id, solid: reliefs.reduce((a, r) => a.add(r.solid), local) });
    if (b.hidden) continue;
    if (local.isEmpty()) {
      warn(b, '形狀是空的');
      continue;
    }
    const placedMain = place(M, local, b);
    const placedReliefs = reliefs.map((r) => ({ ...r, solid: place(M, r.solid, b) }));
    const solid = placedReliefs.reduce((a, r) => a.add(r.solid), placedMain);
    const box = solid.boundingBox() as Box;

    if (b.shape.kind === 'text') texts.push({ b, solid, under: b.op === 'cut' ? parts.map((p) => p.solid) : null });
    if (b.shape.kind === 'split') {
      // Split the targeted parts along the plane through this body; the upper halves become their own print object.
      out.tools.push({ bodyId: b.id, name: b.name, op: 'cut', solid });
      const sel = selectTargets(project, b, parts);
      if (sel.error) {
        warn(b, sel.error, 'error');
        continue;
      }
      if (!sel.indices.size) {
        warn(b, '前面沒有東西可以分割');
        continue;
      }
      let hit = 0;
      const next: SceneOut['parts'] = [];
      parts.forEach((p, k) => {
        if (!sel.indices.has(k)) return void next.push(p);
        const r = splitPart(M, p.solid, b.shape as SplitShape, b.pos);
        if (!r) return void next.push(p);
        hit++;
        for (const n of r.notes) warn(b, `「${p.name}」：${n}`);
        next.push({ ...p, solid: r.lower });
        next.push({ bodyId: p.bodyId, name: `${p.name}・${b.name}`, color: p.color, solid: r.upper, object: { key: `obj:split:${b.id}`, name: b.name } });
      });
      if (!hit) warn(b, '分割面沒有穿過任何物件（移動它的位置）');
      parts = next;
      continue;
    }
    if (b.op === 'add') {
      for (const c of cuts) {
        if (boxesMeet(box, c.box) && solid.intersect(c.solid).volume() > TOUCH) warn(b, `把「${c.name}」挖掉的地方填回去了`);
      }
      parts = parts.map((p) => ({ ...p, solid: p.solid.subtract(solid) }));
      if (placedReliefs.length && b.shape.kind === 'image') {
        // Each relief colour is its own part (same print object), so the slicer can give it a filament.
        parts.push({ bodyId: b.id, name: b.name, color: b.color, solid: placedMain });
        for (const r of placedReliefs) parts.push({ bodyId: b.id, name: `${b.name}・${r.name}`, color: r.color, solid: r.solid });
      } else parts.push({ bodyId: b.id, name: b.name, color: b.color, solid });
    } else {
      out.tools.push({ bodyId: b.id, name: b.name, op: b.op, solid });
      if (!parts.length) {
        warn(b, b.op === 'cut' ? '前面沒有東西可以挖' : '前面沒有東西可以取交集');
        continue;
      }
      // Which parts it acts on: every earlier part, or the chosen bodies / print object.
      const sel = selectTargets(project, b, parts);
      if (sel.error) {
        warn(b, sel.error, 'error');
        continue;
      }
      const hit = sel.indices;
      if (!hit.size) {
        warn(b, '作用對象目前沒有實體（被隱藏，或已被前面的步驟去掉）');
        continue;
      }
      const chosen = parts.filter((_, k) => hit.has(k));
      const touched = chosen.some((p) => boxesMeet(box, p.solid.boundingBox() as Box));
      const before = touched ? sumVolume(chosen) : 0;
      parts = parts.map((p, k) => (hit.has(k) ? { ...p, solid: b.op === 'cut' ? p.solid.subtract(solid) : p.solid.intersect(solid) } : p));
      const after = touched ? sumVolume(parts.filter((_, k) => hit.has(k))) : 0;
      if (b.op === 'cut' && b.shape.kind === 'fastener' && b.shape.wall > 0 && touched && b.rot.every((d) => Math.abs(d) < 1e-6)) {
        // Remaining wall: just below the mouth, the pocket must sit at least `wall` inside the parts it cuts.
        const z = b.pos[2] - 0.5;
        const around = M.CrossSection.union(chosen.map((p) => p.solid.slice(z)));
        const outside = solid.slice(z).subtract(around.offset(-b.shape.wall, 'Round', 2, 8));
        if (!around.isEmpty() && outside.area() > 0.05) warn(b, `孔邊離零件外緣不到 ${b.shape.wall} mm（會破或太薄）`);
      }
      if (b.op === 'cut') {
        if (!touched || before - after < TOUCH) warn(b, '挖除沒有碰到實體（位置或大小不對？）');
        else if (after < TOUCH) warn(b, '挖掉後什麼都不剩');
        cuts.push({ name: b.name, solid, box });
      } else if (!touched || after < TOUCH) warn(b, '交集結果為空（兩者沒有重疊）');
      else if (before - after < TOUCH) warn(b, '交集沒有改變任何東西（整個模型都在它裡面）');
    }
  }
  for (const p of parts) {
    const b = project.bodies.find((x) => x.id === p.bodyId);
    if (b && p.solid.isEmpty() && !out.steps.some((n) => n.bodyId === b.id)) warn(b, '被後面的挖除或交集整個去掉了');
  }
  out.parts = parts.filter((p) => !p.solid.isEmpty());
  for (const t of texts) {
    const under = t.under ?? out.parts.filter((p) => p.bodyId !== t.b.id).map((p) => p.solid);
    if (!under.length) continue;
    const outside = t.solid.project().subtract(M.Manifold.union(under).project()).area();
    if (outside > 0.5) warn(t.b, `文字超出底下的形狀（約 ${outside.toFixed(0)} mm² 在外面）`);
  }
  return out;
}

/** Where a solid crosses a body's XY plane, in that body's own coordinates. */
function planeOutline(solid: Manifold, b: Body): [number, number][][] {
  const [rx, ry, rz] = b.rot;
  let m = solid.translate([-b.pos[0], -b.pos[1], -b.pos[2]]).rotate([0, 0, -rz]).rotate([0, -ry, 0]).rotate([-rx, 0, 0]);
  if (b.scale.every((v) => Math.abs(v) > 1e-6)) m = m.scale(b.scale.map((v) => 1 / v) as [number, number, number]);
  // Just below the plane catches a face the sketch sits on; else just above.
  for (const z of [-0.01, 0.01]) {
    const polys = m.slice(z).toPolygons();
    if (polys.length) return polys.map((poly) => poly.map(([x, y]) => [x, y] as [number, number]));
  }
  return [];
}

/** Pose one copy, then add pattern copies and the mirror image. */
function place(M: ManifoldToplevel, local: Manifold, b: Body): Manifold {
  const one = local.scale(b.scale).rotate(b.rot).translate(b.pos);
  const copies = [one];
  const p = b.pattern;
  if (p.kind === 'linear') {
    for (let k = 1; k < Math.max(1, Math.round(p.n)); k++) copies.push(one.translate([p.step[0] * k, p.step[1] * k, p.step[2] * k]));
  } else if (p.kind === 'grid') {
    for (let i = 0; i < Math.max(1, Math.round(p.nx)); i++) for (let j = 0; j < Math.max(1, Math.round(p.ny)); j++) if (i || j) copies.push(one.translate([p.dx * i, p.dy * j, 0]));
  } else if (p.kind === 'circular') {
    const n = Math.max(1, Math.round(p.n));
    // A full turn spreads n copies evenly; a partial arc puts the last at its end.
    const full = Math.abs(Math.abs(p.angle) - 360) < 1e-6;
    const stepDeg = n > 1 ? p.angle / (full ? n : n - 1) : 0;
    const [cx, cy] = p.center;
    for (let k = 1; k < n; k++) copies.push(one.translate([-cx, -cy, 0]).rotate([0, 0, stepDeg * k]).translate([cx, cy, 0]));
  }
  let all = copies.length > 1 ? M.Manifold.union(copies) : one;
  if (b.mirror !== 'none') {
    const normal: [number, number, number] = b.mirror === 'x' ? [1, 0, 0] : b.mirror === 'y' ? [0, 1, 0] : [0, 0, 1];
    all = all.add(all.mirror(normal));
  }
  return all;
}

/** A shape in its own frame: footprint centred on the origin, bottom at z = 0. */
export function shapeSolid(s: Shape, deps: SceneDeps, note?: (msg: string) => void, issue?: (n: Note) => void): Manifold {
  const { M } = deps;
  const { Manifold, CrossSection } = M;
  const pos = (v: number, what: string) => {
    if (!(v > 0)) throw new Error(`${what}要大於 0`);
    return v;
  };
  switch (s.kind) {
    case 'box': {
      const w = pos(s.w, '寬'), d = pos(s.d, '深'), h = pos(s.h, '高');
      const r = Math.max(0, Math.min(s.r, w / 2 - 0.01, d / 2 - 0.01));
      if (r <= 0) return Manifold.cube([w, d, h]).translate([-w / 2, -d / 2, 0]);
      return CrossSection.square([w - 2 * r, d - 2 * r], true).offset(r, 'Round', 2, 48).extrude(h);
    }
    case 'cylinder':
      return Manifold.cylinder(pos(s.h, '高'), pos(s.d, '直徑') / 2, s.d / 2, Math.max(3, Math.round(s.sides)));
    case 'cone':
      if (!(s.d1 > 0) && !(s.d2 > 0)) throw new Error('上下直徑至少一個要大於 0');
      return Manifold.cylinder(pos(s.h, '高'), Math.max(0, s.d1) / 2, Math.max(0, s.d2) / 2, 64);
    case 'sphere':
      return Manifold.sphere(pos(s.d, '直徑') / 2, 64).translate([0, 0, s.d / 2]);
    case 'torus': {
      const d = pos(s.d, '粗細');
      if (!(s.D > d)) throw new Error('外徑要大於粗細');
      return CrossSection.circle(d / 2, 32).translate([(s.D - d) / 2, 0]).revolve(96).translate([0, 0, d / 2]);
    }
    case 'text': {
      const notes: NoteLike[] = [];
      const cs = deps.text(s.text, {
        size: pos(s.size, '字級'),
        font: s.font,
        spacing: s.spacing,
        bold: s.bold,
        arc: s.arcR > 0 ? { radius: s.arcR, side: s.arcSide, turn: s.arcTurn } : undefined,
        fit: s.fitW > 0 ? { width: s.fitW, minSize: s.minSize } : undefined,
        notes,
      });
      // Strokes of one character touching is not worth a step warning.
      for (const n of notes) if (typeof n === 'string' || n.code !== 'text.strokes-joined') note?.(noteText(n));
      if (cs.isEmpty()) throw new Error('沒有文字');
      return cs.extrude(pos(s.depth, '厚度'));
    }
    case 'sketch': {
      if (s.mode === 'sweep') {
        const loop = s.loops.find((l) => l.length >= 2);
        if (!loop) throw new Error('掃掠需要一個至少兩個點的輪廓當路徑');
        const w = pos(s.pw, '截面寬'), h = pos(s.ph, '截面高');
        const closed = !s.open && loop.length >= 3;
        const path = pathPoints(loop, !closed);
        const half = profileHalfWidth(s.profile, w);
        for (const i of sweepIssues(path, closed, half)) note?.(i.text);
        if (s.loops.filter((l) => l.length >= 2).length > 1) note?.('掃掠只用第一個輪廓當路徑，其他輪廓沒有用到');
        return sweepSolid(M, path, closed, profileSection(M, s.profile, w, h, pos(s.pwall, '壁厚')), half);
      }
      const twist = s.mode === 'revolve' ? 0 : Number(s.twist) || 0;
      let cs = sketchSection(M, s.loops, twist ? 1 : 0);
      if (cs.isEmpty()) throw new Error('草圖是空的（點太少或線交錯）');
      const grow = Number(s.grow) || 0;
      if (grow && s.mode !== 'revolve') {
        cs = cs.offset(grow, 'Round', 2, 48);
        if (cs.isEmpty()) throw new Error('內縮太多，輪廓不見了');
      }
      if (s.mode === 'revolve') {
        const deg = Math.max(1, Math.min(360, Math.abs(s.angle) || 360));
        const m = cs.revolve(96, deg);
        if (m.isEmpty()) throw new Error('旋轉的草圖要畫在 Y 軸右邊（X > 0）');
        return m;
      }
      const h = pos(s.h, '高度');
      const taper = Number(s.taper);
      const top = Number.isFinite(taper) ? Math.max(0, taper / 100) : 1;
      let m = cs.extrude(h, twist ? Math.min(360, Math.max(16, Math.ceil(Math.abs(twist) / 1.5))) : 0, twist, [top, top]);
      if (s.dir === 'down') m = m.mirror([0, 0, 1]); // the tapered end goes away from the face
      else if (s.dir === 'both') m = m.translate([0, 0, -h / 2]);
      return m;
    }
    case 'mesh': {
      const raw = deps.meshes[s.ref];
      if (!raw) throw new Error('還沒選模型檔');
      return cached(M, `mesh|${raw.id}|${s.repair}|${s.detail}`, () => repairMesh(M, raw, s.repair, s.detail).solid);
    }
    case 'fastener':
      return fastenerSolid(M, s);
    case 'split':
      // A marker slab for the preview; the real work happens on the parts it splits.
      return Manifold.cube([40, 40, 0.4], true);
    case 'template':
    {
      const key = `tpl|${s.templateId}|${JSON.stringify(s.values)}`;
      const solid = cached(M, key, () => {
        const r = deps.template(s.templateId, s.values);
        const made = 'solid' in r ? r : { solid: r, notes: [] };
        // Kept beside the cached mesh, without any body id: the same template with the same values in two bodies shares them.
        templateNotes.set(key, (made.notes ?? []).map(toNote));
        while (templateNotes.size > 64) templateNotes.delete(templateNotes.keys().next().value!);
        return made.solid;
      });
      for (const n of templateNotes.get(key) ?? []) issue?.(n);
      return solid;
    }
    case 'image': {
      const r = imageSolids(M, deps.images?.[s.src], s);
      return r.main ? r.reliefs.reduce((a, x) => a.add(x.solid), r.main) : r.reliefs.slice(1).reduce((a, x) => a.add(x.solid), r.reliefs[0].solid);
    }
  }
}

/** Cache a slow solid, re-centred (footprint on the origin, bottom at 0). */
function cached(M: ManifoldToplevel, key: string, make: () => Manifold): Manifold {
  let hit = cache.get(key);
  if (!hit) {
    let m = make();
    const b = m.boundingBox();
    m = m.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]);
    const g = m.getMesh();
    const vert = new Float32Array((g.vertProperties.length / g.numProp) * 3);
    for (let i = 0; i < vert.length / 3; i++) for (let k = 0; k < 3; k++) vert[i * 3 + k] = g.vertProperties[i * g.numProp + k];
    hit = { vert, tri: g.triVerts.slice() };
    cache.set(key, hit);
    while (cache.size > 16) cache.delete(cache.keys().next().value!);
  }
  return M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: hit.vert, triVerts: hit.tri }));
}

/**
 * Indices into `parts` that a cut / intersect acts on (all of them unless the
 * body names targets), or why it can't act at all: a target that was deleted,
 * is not an added body, or comes later in the timeline stops the step.
 */
function selectTargets(project: Project, b: Body, parts: SceneOut['parts']): { indices: Set<number>; error?: string } {
  const t = b.targets;
  if (!t) return { indices: new Set(parts.map((_, k) => k)) };
  const pick = (ids: Set<string>) => new Set(parts.map((p, k) => (ids.has(p.bodyId) ? k : -1)).filter((k) => k >= 0));
  if (t.kind === 'object') {
    if (!project.objects?.some((o) => o.id === t.id)) return { indices: new Set(), error: '作用的列印物件已不存在，請重新指定' };
    return { indices: pick(new Set(project.bodies.filter((x) => x.object === t.id).map((x) => x.id))) };
  }
  if (!t.ids.length) return { indices: new Set(), error: '還沒有指定作用對象' };
  const order = new Map(project.bodies.map((x, i) => [x.id, i] as const));
  const me = order.get(b.id) ?? Infinity;
  for (const id of t.ids) {
    const i = order.get(id);
    const x = i === undefined ? undefined : project.bodies[i];
    if (!x) return { indices: new Set(), error: '作用對象已不存在（被刪掉了），請重新指定' };
    if (x.op !== 'add') return { indices: new Set(), error: `「${x.name}」不是「加上」的物件，不能當作用對象` };
    if (i! > me) return { indices: new Set(), error: `「${x.name}」排在它後面，先把它移到前面` };
  }
  return { indices: pick(new Set(t.ids)) };
}
