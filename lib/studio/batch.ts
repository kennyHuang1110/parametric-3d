/*
 * Batch variants of a free-form project: one CSV row per file. Columns are
 * the project's variables (a number or a formula), its text bodies (by name)
 * and the file name. Each row becomes its own project; formulas are applied
 * so a bad one shows on its row before anything is built.
 */
import { parseCsv, toCsv } from '../csv';
import { safeFileName } from '../names';
import type { ParamSchema } from '../template';
import { applyFormulas } from './formulas';
import type { Project } from './types';

export interface StudioBatchRow {
  /** 1-based CSV line (the header is line 1). */
  line: number;
  name: string;
  project: Project;
  errors: string[];
  warnings: string[];
}

const NAME_COLUMNS = ['name', '名稱', '檔名'];
const TEXT_MAX = 40;

/**
 * What a CSV can set: variables, then text bodies by name. A name that could
 * mean two things (a variable and a text body, two text bodies, or the file
 * name column) is a conflict: it is reported, not silently resolved.
 */
export function batchColumns(p: Project): { vars: string[]; texts: { id: string; name: string }[]; conflicts: string[] } {
  const vars = (p.vars ?? []).map((v) => v.name);
  const conflicts: string[] = [];
  const reserved = (n: string) => NAME_COLUMNS.includes(n.toLowerCase());
  for (const v of vars) if (reserved(v)) conflicts.push(`變數「${v}」和檔名欄位同名，請改名`);
  const seen = new Set(vars);
  const texts: { id: string; name: string }[] = [];
  const dup = new Map<string, number>();
  for (const b of p.bodies) {
    if (b.shape.kind !== 'text') continue;
    if (vars.includes(b.name)) {
      conflicts.push(`文字物件「${b.name}」和變數「${b.name}」同名，請改其中一個的名稱`);
      continue;
    }
    if (reserved(b.name)) conflicts.push(`文字物件「${b.name}」和檔名欄位同名，請改名`);
    dup.set(b.name, (dup.get(b.name) ?? 0) + 1);
    if (seen.has(b.name)) continue;
    seen.add(b.name);
    texts.push({ id: b.id, name: b.name });
  }
  for (const [name, n] of dup) if (n > 1) conflicts.push(`有 ${n} 個文字物件都叫「${name}」，分不出 CSV 的「${name}」欄要設定哪一個，請改名`);
  return { vars, texts, conflicts };
}

/** CSV with the columns and the current values as the first row. */
export function studioBatchTemplate(p: Project, fileName: string): string {
  const { vars, texts } = batchColumns(p);
  const row = [
    fileName,
    ...vars.map((n) => p.vars?.find((v) => v.name === n)?.expr ?? ''),
    ...texts.map((t) => {
      const b = p.bodies.find((x) => x.id === t.id);
      return b?.shape.kind === 'text' ? b.shape.text : '';
    }),
  ];
  return toCsv([['檔名', ...vars, ...texts.map((t) => t.name)], row]);
}

export function parseStudioBatch(
  text: string,
  p: Project,
  tplSchema: (id: string) => ParamSchema | undefined,
  fallbackName: (i: number) => string,
): { rows: StudioBatchRow[]; error?: string } {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], error: 'CSV 至少要有標題列和一列資料' };
  const { vars, texts, conflicts } = batchColumns(p);
  if (conflicts.length) return { rows: [], error: `欄位名稱有衝突：${conflicts.join('；')}` };
  if (!vars.length && !texts.length) return { rows: [], error: '這個專案沒有變數也沒有文字物件，沒有東西可以換。先在「變數」新增，或加一個文字物件' };

  const header = table[0].map((h) => h.trim());
  type Col = { kind: 'name' } | { kind: 'var'; name: string } | { kind: 'text'; id: string } | null;
  let hasName = false;
  const unknown: string[] = [];
  const cols: Col[] = header.map((h) => {
    if (vars.includes(h)) return { kind: 'var', name: h };
    const t = texts.find((x) => x.name === h);
    if (t) return { kind: 'text', id: t.id };
    if (!hasName && NAME_COLUMNS.includes(h.toLowerCase())) {
      hasName = true;
      return { kind: 'name' };
    }
    if (h) unknown.push(h);
    return null;
  });
  if (unknown.length) {
    const can = [...vars, ...texts.map((t) => t.name)].join('、');
    return { rows: [], error: `不認得的欄位：${unknown.join('、')}（可用：檔名、${can}）` };
  }

  const used = new Set<string>();
  const rows = table.slice(1).map((cells, r): StudioBatchRow => {
    const errors: string[] = [];
    const warnings: string[] = [];
    let fileName = '';
    let next: Project = structuredClone(p);
    cols.forEach((c, i) => {
      const raw = (cells[i] ?? '').trim();
      if (!c) return;
      if (c.kind === 'name') return void (fileName = raw);
      if (raw === '') return; // keep the project's value
      if (c.kind === 'var') {
        next = { ...next, vars: (next.vars ?? []).map((v) => (v.name === c.name ? { ...v, expr: raw } : v)) };
      } else {
        let value = raw;
        if ([...raw].length > TEXT_MAX) {
          value = [...raw].slice(0, TEXT_MAX).join('');
          warnings.push(`「${header[i]}」超過 ${TEXT_MAX} 字，已截斷`);
        }
        next = { ...next, bodies: next.bodies.map((b) => (b.id === c.id && b.shape.kind === 'text' ? { ...b, shape: { ...b.shape, text: value } } : b)) };
      }
    });
    const applied = applyFormulas(next, tplSchema);
    for (const e of applied.errors) {
      const where = e.bodyId ? `「${p.bodies.find((b) => b.id === e.bodyId)?.name ?? '?'}」` : `變數「${e.key}」`;
      errors.push(`${where}：${e.msg}`);
    }
    const stem = safeFileName(fileName || fallbackName(r + 1));
    let name = stem;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem}-${n}`;
    used.add(name.toLowerCase());
    return { line: r + 2, name, project: applied.project, errors, warnings };
  });
  return { rows };
}
