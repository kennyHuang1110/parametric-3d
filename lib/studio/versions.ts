/**
 * Design versions (roadmap phase 8): a snapshot keeps the whole project
 * (variables, bodies, colour plan; models and fonts by reference, as in the
 * project itself) with the figures it had, and two snapshots can be compared
 * field by field. Kept in this browser; to carry versions elsewhere, download
 * project files.
 */
import { normalizeProject, SHAPE_LABELS, type Body, type Project } from './types';
import { SHAPE_SCHEMAS } from './schemas';

export interface VersionStats {
  /** Bounding box, mm. */
  size: [number, number, number];
  /** mm³ */
  volume: number;
  /** Estimated weight, g (null when not known). */
  grams: number | null;
  parts: number;
}

export interface Version {
  id: string;
  name: string;
  /** ISO time. */
  at: string;
  project: Project;
  stats?: VersionStats;
}

const KEY = 'p3d:versions';
export const MAX_VERSIONS = 20;

export function listVersions(): Version[] {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(KEY) : null;
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(arr)) return [];
    return arr
      .map((v) => {
        if (!v || typeof v !== 'object') return null;
        const x = v as Partial<Version>;
        const project = normalizeProject(x.project);
        if (typeof x.id !== 'string' || typeof x.name !== 'string' || !project) return null;
        const s = x.stats;
        const stats =
          s && Array.isArray(s.size) && s.size.length === 3 && s.size.every((n) => typeof n === 'number') && typeof s.volume === 'number'
            ? { size: s.size as [number, number, number], volume: s.volume, grams: typeof s.grams === 'number' ? s.grams : null, parts: typeof s.parts === 'number' ? s.parts : 0 }
            : undefined;
        return { id: x.id, name: x.name.slice(0, 60), at: typeof x.at === 'string' ? x.at : '', project, ...(stats ? { stats } : {}) } as Version;
      })
      .filter((v): v is Version => !!v);
  } catch {
    return [];
  }
}

function write(list: Version[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Keep a snapshot (newest first). When the browser is out of room the oldest ones are dropped until it fits. */
export function saveVersion(name: string, project: Project, stats?: VersionStats): { ok: true; id: string; dropped: number } | { ok: false; error: string } {
  const clean = name.trim().slice(0, 60);
  if (!clean) return { ok: false, error: '請給這個版本一個名稱' };
  const entry: Version = { id: Math.random().toString(36).slice(2, 10), name: clean, at: new Date().toISOString(), project: structuredClone(project), ...(stats ? { stats } : {}) };
  let list = [entry, ...listVersions()].slice(0, MAX_VERSIONS);
  const before = list.length;
  while (!write(list)) {
    if (list.length <= 1) return { ok: false, error: '瀏覽器的儲存空間不夠（圖片很大的設計請改用「下載專案檔」保存版本）' };
    list = list.slice(0, -1);
  }
  return { ok: true, id: entry.id, dropped: before - list.length };
}

export function removeVersion(id: string): Version[] {
  const next = listVersions().filter((v) => v.id !== id);
  write(next);
  return next;
}

/* ---------- Comparing ---------- */

export interface DiffRow {
  /** What changed: a variable, a body, the colour plan… */
  group: '變數' | '物件' | '多色' | '列印物件' | '可調欄位';
  /** Which one, and which field of it. */
  label: string;
  before: string;
  after: string;
  kind: 'added' | 'removed' | 'changed';
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);
const vec = (v: readonly number[]) => v.map(num).join(', ');
const short = (s: string, n = 28) => (s.length > n ? `${s.slice(0, n)}…` : s);

function show(v: unknown): string {
  if (typeof v === 'number') return num(v);
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (typeof v === 'string') return v.startsWith('data:') ? '（圖片）' : short(v);
  if (Array.isArray(v) && v.every((x) => typeof x === 'number')) return vec(v as number[]);
  return short(JSON.stringify(v) ?? '');
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const OPS: Record<string, string> = { add: '加上', cut: '挖掉', intersect: '只留交集' };

function bodyRows(a: Body, b: Body): DiffRow[] {
  const rows: DiffRow[] = [];
  const row = (field: string, before: string, after: string) => rows.push({ group: '物件', label: `${b.name}・${field}`, before, after, kind: 'changed' });
  if (a.name !== b.name) row('名稱', a.name, b.name);
  if (a.op !== b.op) row('方式', OPS[a.op] ?? a.op, OPS[b.op] ?? b.op);
  if (a.color.toLowerCase() !== b.color.toLowerCase() && b.op === 'add') row('顏色', a.color, b.color);
  if (a.hidden !== b.hidden) row('顯示', a.hidden ? '隱藏' : '顯示', b.hidden ? '隱藏' : '顯示');
  if (!same(a.pos, b.pos)) row('位置', vec(a.pos), vec(b.pos));
  if (!same(a.rot, b.rot)) row('角度', vec(a.rot), vec(b.rot));
  if (!same(a.scale, b.scale)) row('縮放', vec(a.scale), vec(b.scale));
  if (a.shape.kind !== b.shape.kind) row('形狀', SHAPE_LABELS[a.shape.kind], SHAPE_LABELS[b.shape.kind]);
  else {
    const sa = a.shape as unknown as Record<string, unknown>, sb = b.shape as unknown as Record<string, unknown>;
    const schema = SHAPE_SCHEMAS[b.shape.kind] ?? {};
    for (const key of new Set([...Object.keys(sa), ...Object.keys(sb)])) {
      if (key === 'kind' || same(sa[key], sb[key])) continue;
      if (key === 'loops') {
        const pts = (l: unknown) => (Array.isArray(l) ? (l as unknown[][]).reduce((n, x) => n + x.length, 0) : 0);
        row('草圖輪廓', `${(sa.loops as unknown[]).length} 個輪廓、${pts(sa.loops)} 點`, `${(sb.loops as unknown[]).length} 個輪廓、${pts(sb.loops)} 點`);
      } else if (key === 'dims') row('草圖尺寸與限制', `${(sa.dims as unknown[])?.length ?? 0} 項`, `${(sb.dims as unknown[])?.length ?? 0} 項`);
      else if (key === 'values') {
        // A template used as a part: its own parameters.
        const va = (sa.values ?? {}) as Record<string, unknown>, vb = (sb.values ?? {}) as Record<string, unknown>;
        for (const k of new Set([...Object.keys(va), ...Object.keys(vb)])) if (!same(va[k], vb[k])) row(`模板參數 ${k}`, va[k] === undefined ? '（預設）' : show(va[k]), vb[k] === undefined ? '（預設）' : show(vb[k]));
      } else {
        const def = schema[key];
        const opt = (v: unknown) => (def && def.type === 'select' ? (def.options.find((o) => o.value === String(v))?.label ?? show(v)) : show(v));
        row(def?.label ?? key, opt(sa[key]), opt(sb[key]));
      }
    }
  }
  if (!same(a.pattern, b.pattern)) row('陣列', show(a.pattern), show(b.pattern));
  if (a.mirror !== b.mirror) row('鏡像', a.mirror, b.mirror);
  if (!same(a.finish ?? null, b.finish ?? null)) row('抽殼與邊緣', a.finish ? '有設定' : '無', b.finish ? (a.finish ? '設定改了' : '有設定') : '無');
  if (!same(a.exprs ?? {}, b.exprs ?? {})) {
    const ea = a.exprs ?? {}, eb = b.exprs ?? {};
    for (const k of new Set([...Object.keys(ea), ...Object.keys(eb)])) if (ea[k] !== eb[k]) row(`公式 ${k.split(':').pop()}`, ea[k] ?? '（無）', eb[k] ?? '（無）');
  }
  if (!same(a.targets ?? null, b.targets ?? null)) row('作用對象', a.targets ? '指定' : '前面全部', b.targets ? (a.targets ? '指定（改了）' : '指定') : '前面全部');
  if ((a.object ?? '') !== (b.object ?? '')) row('列印物件', a.object ?? '模型', b.object ?? '模型');
  return rows;
}

/** What changed from project `a` to project `b`, grouped; empty when they are the same design. */
export function diffProjects(a: Project, b: Project): DiffRow[] {
  const rows: DiffRow[] = [];
  // Variables, by name.
  const va = new Map((a.vars ?? []).map((v) => [v.name, v.expr])), vb = new Map((b.vars ?? []).map((v) => [v.name, v.expr]));
  for (const [name, expr] of vb) {
    if (!va.has(name)) rows.push({ group: '變數', label: name, before: '', after: expr, kind: 'added' });
    else if (va.get(name) !== expr) rows.push({ group: '變數', label: name, before: va.get(name)!, after: expr, kind: 'changed' });
  }
  for (const [name, expr] of va) if (!vb.has(name)) rows.push({ group: '變數', label: name, before: expr, after: '', kind: 'removed' });
  // Bodies, by id (a rename is a change, not a remove + add).
  const ba = new Map(a.bodies.map((x) => [x.id, x])), bb = new Map(b.bodies.map((x) => [x.id, x]));
  const what = (x: Body) => `${SHAPE_LABELS[x.shape.kind]}・${OPS[x.op] ?? x.op}`;
  for (const x of b.bodies) {
    const old = ba.get(x.id);
    if (!old) rows.push({ group: '物件', label: x.name, before: '', after: what(x), kind: 'added' });
    else rows.push(...bodyRows(old, x));
  }
  for (const x of a.bodies) if (!bb.has(x.id)) rows.push({ group: '物件', label: x.name, before: what(x), after: '', kind: 'removed' });
  // Order of the bodies both versions have.
  const oa = a.bodies.filter((x) => bb.has(x.id)).map((x) => x.id), ob = b.bodies.filter((x) => ba.has(x.id)).map((x) => x.id);
  if (!same(oa, ob)) rows.push({ group: '物件', label: '時間軸順序', before: oa.map((id) => ba.get(id)!.name).join(' → '), after: ob.map((id) => bb.get(id)!.name).join(' → '), kind: 'changed' });
  // Colour plan.
  const ca = a.colors, cb = b.colors;
  const mode = (c: Project['colors']) => (c?.mode === 'height' ? '依高度換色' : '依部件分色');
  if (mode(ca) !== mode(cb)) rows.push({ group: '多色', label: '分色方式', before: mode(ca), after: mode(cb), kind: 'changed' });
  if (cb?.mode === 'height' || ca?.mode === 'height') {
    const plan = (c: Project['colors']) => (c?.mode === 'height' ? [`底色 ${c.base}`, ...c.changes.map((x) => `Z ${num(x.z)} 起 ${x.color}`)].join('；') : '');
    if (ca?.mode === 'height' && cb?.mode === 'height' && plan(ca) !== plan(cb)) rows.push({ group: '多色', label: '換色高度與顏色', before: plan(ca), after: plan(cb), kind: 'changed' });
  }
  // Print objects and exposed fields, by name / label.
  const names = (l: { name: string }[] | undefined) => (l ?? []).map((o) => o.name).join('、');
  if (names(a.objects) !== names(b.objects)) rows.push({ group: '列印物件', label: '列印物件', before: names(a.objects) || '（只有預設的一件）', after: names(b.objects) || '（只有預設的一件）', kind: 'changed' });
  const labels = (l: { label: string }[] | undefined) => (l ?? []).map((o) => o.label).join('、');
  if (labels(a.params) !== labels(b.params)) rows.push({ group: '可調欄位', label: '可調欄位', before: labels(a.params) || '（無）', after: labels(b.params) || '（無）', kind: 'changed' });
  return rows;
}

export interface StatRow {
  label: string;
  before: string;
  after: string;
  /** Signed change as text ("+2.4 g"), '' when the same or unknown. */
  delta: string;
}

/** The figures of two versions side by side. */
export function diffStats(a: VersionStats | undefined, b: VersionStats | undefined): StatRow[] {
  if (!a || !b) return [];
  const d = (x: number, y: number, unit: string, digits = 1) => {
    // From the figures as shown, so the difference always adds up with the two columns.
    const k = 10 ** digits;
    const v = (Math.round(y * k) - Math.round(x * k)) / k;
    return Math.abs(v) < 0.5 / k ? '' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)} ${unit}`;
  };
  const size = (s: VersionStats) => s.size.map((v) => v.toFixed(1)).join(' × ');
  const rows: StatRow[] = [
    { label: '尺寸（mm）', before: size(a), after: size(b), delta: a.size.map((v, i) => d(v, b.size[i], '')).some(Boolean) ? ['X', 'Y', 'Z'].map((ax, i) => (d(a.size[i], b.size[i], '') ? `${ax} ${d(a.size[i], b.size[i], '').trim()}` : '')).filter(Boolean).join('、') : '' },
    { label: '體積（cm³）', before: (a.volume / 1000).toFixed(1), after: (b.volume / 1000).toFixed(1), delta: d(a.volume / 1000, b.volume / 1000, 'cm³') },
  ];
  if (a.grams !== null && b.grams !== null) rows.push({ label: '重量（估算，g）', before: a.grams.toFixed(1), after: b.grams.toFixed(1), delta: d(a.grams, b.grams, 'g') });
  rows.push({ label: '部件數', before: String(a.parts), after: String(b.parts), delta: b.parts === a.parts ? '' : `${b.parts > a.parts ? '+' : '−'}${Math.abs(b.parts - a.parts)}` });
  return rows;
}
