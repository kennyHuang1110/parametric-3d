/*
 * Batch variants of a free-form project: one CSV row per file. Columns are
 * the project's exposed params (text, font, colour, visibility, variable),
 * its variables (a number or a formula), its text bodies (by name), the file
 * name and an optional copy count. Each row becomes its own project; formulas
 * are applied so a bad one shows on its row before anything is built.
 */
import { parseCsv, toCsv } from '../csv';
import { safeFileName } from '../names';
import type { ParamSchema } from '../template';
import { applyFormulas } from './formulas';
import { paramValue, setParamValue, type ExposedParam } from './params';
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
const COUNT_COLUMNS = ['數量', 'count', 'copies', '份數'];
const TEXT_MAX = 40;
const MAX_COPIES = 50;

/**
 * What a CSV can set: exposed params first, then variables and text bodies by
 * name. A name that could mean two things (a variable and a text body, two
 * text bodies, a param and a variable, or the file-name / count column) is a
 * conflict: it is reported, not silently resolved.
 */
export function batchColumns(p: Project): { params: ExposedParam[]; vars: string[]; texts: { id: string; name: string }[]; conflicts: string[] } {
  const params = p.params ?? [];
  const taken = new Set(params.map((x) => x.label));
  const conflicts: string[] = [];
  const reserved = (n: string) => NAME_COLUMNS.includes(n.toLowerCase()) || COUNT_COLUMNS.includes(n.toLowerCase());
  for (const x of params) if (reserved(x.label)) conflicts.push(`可調欄位「${x.label}」和檔名／數量欄位同名，請改名`);
  // Something already exposed as a param is set through that column only.
  const exposedVars = new Set(params.filter((x) => x.kind === 'var').map((x) => x.target));
  const exposedTexts = new Set(params.filter((x) => x.kind === 'text').map((x) => x.target));
  const vars: string[] = [];
  for (const v of p.vars ?? []) {
    if (exposedVars.has(v.name)) continue;
    if (reserved(v.name)) conflicts.push(`變數「${v.name}」和檔名／數量欄位同名，請改名`);
    if (taken.has(v.name)) {
      conflicts.push(`變數「${v.name}」和可調欄位「${v.name}」同名，請改其中一個`);
      continue;
    }
    vars.push(v.name);
  }
  const seen = new Set([...taken, ...vars]);
  const texts: { id: string; name: string }[] = [];
  const dup = new Map<string, number>();
  for (const b of p.bodies) {
    if (b.shape.kind !== 'text' || exposedTexts.has(b.id)) continue;
    if ((p.vars ?? []).some((v) => v.name === b.name)) {
      conflicts.push(`文字物件「${b.name}」和變數「${b.name}」同名，請改其中一個的名稱`);
      continue;
    }
    if (taken.has(b.name)) {
      conflicts.push(`文字物件「${b.name}」和可調欄位「${b.name}」同名，請改其中一個`);
      continue;
    }
    if (reserved(b.name)) conflicts.push(`文字物件「${b.name}」和檔名／數量欄位同名，請改名`);
    dup.set(b.name, (dup.get(b.name) ?? 0) + 1);
    if (seen.has(b.name)) continue;
    seen.add(b.name);
    texts.push({ id: b.id, name: b.name });
  }
  for (const [name, n] of dup) if (n > 1) conflicts.push(`有 ${n} 個文字物件都叫「${name}」，分不出 CSV 的「${name}」欄要設定哪一個，請改名`);
  return { params, vars, texts, conflicts };
}

/** CSV with the columns and the current values as the first row. */
export function studioBatchTemplate(p: Project, fileName: string): string {
  const { params, vars, texts } = batchColumns(p);
  const row = [
    fileName,
    '1',
    ...params.map((x) => paramValue(p, x)),
    ...vars.map((n) => p.vars?.find((v) => v.name === n)?.expr ?? ''),
    ...texts.map((t) => {
      const b = p.bodies.find((x) => x.id === t.id);
      return b?.shape.kind === 'text' ? b.shape.text : '';
    }),
  ];
  return toCsv([['檔名', '數量', ...params.map((x) => x.label), ...vars, ...texts.map((t) => t.name)], row]);
}

export function parseStudioBatch(
  text: string,
  p: Project,
  tplSchema: (id: string) => ParamSchema | undefined,
  fallbackName: (i: number) => string,
): { rows: StudioBatchRow[]; error?: string } {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], error: 'CSV 至少要有標題列和一列資料' };
  const { params, vars, texts, conflicts } = batchColumns(p);
  if (conflicts.length) return { rows: [], error: `欄位名稱有衝突：${conflicts.join('；')}` };
  if (!params.length && !vars.length && !texts.length) return { rows: [], error: '這個專案沒有變數、可調欄位或文字物件，沒有東西可以換。先在「變數」或「可調欄位」新增，或加一個文字物件' };

  const header = table[0].map((h) => h.trim());
  type Col = { kind: 'name' } | { kind: 'count' } | { kind: 'param'; param: ExposedParam } | { kind: 'var'; name: string } | { kind: 'text'; id: string } | null;
  let hasName = false, hasCount = false;
  const unknown: string[] = [];
  const cols: Col[] = header.map((h) => {
    const param = params.find((x) => x.label === h);
    if (param) return { kind: 'param', param };
    if (vars.includes(h)) return { kind: 'var', name: h };
    const t = texts.find((x) => x.name === h);
    if (t) return { kind: 'text', id: t.id };
    if (!hasName && NAME_COLUMNS.includes(h.toLowerCase())) {
      hasName = true;
      return { kind: 'name' };
    }
    if (!hasCount && COUNT_COLUMNS.includes(h.toLowerCase())) {
      hasCount = true;
      return { kind: 'count' };
    }
    if (h) unknown.push(h);
    return null;
  });
  if (unknown.length) {
    const can = [...params.map((x) => x.label), ...vars, ...texts.map((t) => t.name)].join('、');
    return { rows: [], error: `不認得的欄位：${unknown.join('、')}（可用：檔名、數量、${can}）` };
  }

  const used = new Set<string>();
  const unique = (stem: string) => {
    let name = stem;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem}-${n}`;
    used.add(name.toLowerCase());
    return name;
  };
  const rows: StudioBatchRow[] = [];
  table.slice(1).forEach((cells, r) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    let fileName = '';
    let copies = 1;
    let next: Project = structuredClone(p);
    cols.forEach((c, i) => {
      const raw = (cells[i] ?? '').trim();
      if (!c) return;
      if (c.kind === 'name') return void (fileName = raw);
      if (c.kind === 'count') {
        if (raw === '') return;
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 1) errors.push(`「${header[i]}」要是 1 以上的整數（收到「${raw}」）`);
        else if (n > MAX_COPIES) {
          warnings.push(`「${header[i]}」最多 ${MAX_COPIES} 份，已改為 ${MAX_COPIES}`);
          copies = MAX_COPIES;
        } else copies = n;
        return;
      }
      if (raw === '') return; // keep the project's value
      if (c.kind === 'param') {
        const res = setParamValue(next, c.param, raw);
        if ('error' in res) errors.push(res.error);
        else next = res.project;
      } else if (c.kind === 'var') {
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
    // Several copies: one file each, numbered.
    for (let k = 1; k <= copies; k++) {
      const name = unique(copies > 1 ? `${stem}-${k}` : stem);
      rows.push({ line: r + 2, name, project: applied.project, errors, warnings });
    }
  });
  return { rows };
}
