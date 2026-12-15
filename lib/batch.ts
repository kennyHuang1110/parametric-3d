import { parseCsv, toCsv } from './csv';
import { safeFileName } from './names';
import type { ParamDef, ParamSchema, Values } from './template';

export interface BatchRow {
  /** 1-based line number in the CSV (header is line 1). */
  line: number;
  /** File name without extension, unique within the batch. */
  name: string;
  values: Values;
  warnings: string[];
  errors: string[];
}

const NAME_COLUMNS = ['name', '名稱', '檔名'];
const TRUE = ['true', '1', 'yes', 'y', '是', 'v', '✓'];
const FALSE = ['false', '0', 'no', 'n', '否', ''];

/**
 * Parse a variant table: header row of parameter keys (or labels), one row per
 * variant, optional name column. Empty cells keep the base values.
 */
export function parseBatch(
  text: string,
  schema: ParamSchema,
  base: Values,
  fallbackName: (i: number) => string,
): { rows: BatchRow[]; error?: string } {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], error: 'CSV 至少要有標題列和一列資料' };

  const header = table[0].map((h) => h.trim());
  let nameCol = -1;
  const cols: (string | null)[] = [];
  const unknown: string[] = [];
  header.forEach((h, i) => {
    // A file-name column, unless it's a parameter of that name (five templates
    // have a "name" text). Older template CSVs had "name" twice: the first is the file name.
    const isParam = Object.hasOwn(schema, h) && !(nameCol < 0 && header.indexOf(h, i + 1) > i);
    if (nameCol < 0 && !isParam && NAME_COLUMNS.includes(h.toLowerCase())) {
      nameCol = i;
      cols.push(null);
      return;
    }
    const key = Object.hasOwn(schema, h) ? h : Object.keys(schema).find((k) => schema[k].label === h);
    if (key) cols.push(key);
    else {
      cols.push(null);
      if (h) unknown.push(h);
    }
  });
  const imageCols = cols.filter((k): k is string => !!k && (schema[k].type === 'image' || schema[k].type === 'mesh'));
  if (imageCols.length) {
    return { rows: [], error: `圖片和模型參數不能用 CSV 設定：${imageCols.join('、')}（會沿用編輯器目前的檔案）` };
  }
  if (unknown.length) {
    return { rows: [], error: `不認得的欄位：${unknown.join('、')}（可用：${Object.keys(schema).join(', ')}）` };
  }

  const used = new Map<string, number>();
  const rows = table.slice(1).map((cells, r): BatchRow => {
    const values: Values = { ...base };
    const warnings: string[] = [];
    const errors: string[] = [];
    cols.forEach((key, i) => {
      if (!key) return;
      const raw = (cells[i] ?? '').trim();
      if (raw === '') return;
      const res = parseCell(schema[key], raw);
      if ('error' in res) errors.push(`${key}：${res.error}`);
      else {
        values[key] = res.value;
        if (res.warning) warnings.push(`${key}：${res.warning}`);
      }
    });

    // Unique, case-insensitively (Windows): "a, a, a-2" → a, a-2, a-2-2.
    const stem = safeFileName((nameCol >= 0 ? cells[nameCol] ?? '' : '').trim() || fallbackName(r + 1));
    let name = stem;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem}-${n}`;
    used.set(name.toLowerCase(), 1);
    return { line: r + 2, name, values, warnings, errors };
  });
  return { rows };
}

function parseCell(def: ParamDef, raw: string): { value: Values[string]; warning?: string } | { error: string } {
  switch (def.type) {
    case 'number':
    case 'integer': {
      const n = Number(raw);
      if (!Number.isFinite(n)) return { error: `「${raw}」不是數字` };
      let v = Math.min(def.max, Math.max(def.min, n));
      if (def.type === 'integer') v = Math.round(v);
      return v === n ? { value: v } : { value: v, warning: `${raw} 超出範圍或不是整數，改用 ${v}` };
    }
    case 'boolean': {
      const s = raw.toLowerCase();
      if (TRUE.includes(s)) return { value: true };
      if (FALSE.includes(s)) return { value: false };
      return { error: `「${raw}」要填 true / false` };
    }
    case 'select': {
      const o = def.options.find((o) => o.value === raw || o.label === raw);
      return o ? { value: o.value } : { error: `「${raw}」不是選項（${def.options.map((o) => o.value).join(' / ')}）` };
    }
    case 'text': {
      const chars = [...raw];
      if (def.maxLength && chars.length > def.maxLength) {
        return { value: chars.slice(0, def.maxLength).join(''), warning: `超過 ${def.maxLength} 字，已截斷` };
      }
      return { value: raw };
    }
    case 'color': {
      const m = /^#?([0-9a-f]{6})$/i.exec(raw);
      return m ? { value: `#${m[1].toLowerCase()}` } : { error: `「${raw}」不是 #rrggbb 顏色` };
    }
    case 'image':
    case 'mesh':
      return { error: '圖片和模型參數不能用 CSV 設定' };
  }
}

/** Template CSV: header of keys plus one row per given variant. */
export function batchTemplate(schema: ParamSchema, variants: { name: string; values: Values }[]) {
  // Images stay as in the editor; a data URL in a spreadsheet cell helps no one.
  const keys = Object.keys(schema).filter((k) => schema[k].type !== 'image' && schema[k].type !== 'mesh');
  // "檔名" for the file name: "name" is a parameter in some templates.
  return toCsv([['檔名', ...keys], ...variants.map((v) => [v.name, ...keys.map((k) => v.values[k] ?? '')])]);
}
