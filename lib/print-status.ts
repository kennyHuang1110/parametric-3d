import type { AnalysisResult } from './geometry-types';

/**
 * One line of "where things stand" for the action bar, shared by the template
 * editor and the studio: rebuilding, blocked (with the reason), not checked
 * yet, N warnings, or nothing found. It never says "no problems" before the
 * printability analysis of the current build has come back.
 */

/** Areas below this (mm²) are specks: sharp tips always measure thin and slicers drop them. */
export const SPECK_AREA = 4;

export interface CheckOptionsLite {
  overhangDeg: number;
  minWall: number;
  minRing: number;
}

/** The analysis findings worth a warning, as short sentences (same thresholds as the print panel). */
export function checkWarnings(a: AnalysisResult, o: CheckOptionsLite, partCount: number): string[] {
  const out: string[] = [];
  const sum = (f: (p: AnalysisResult['parts'][number]) => number) => a.parts.reduce((n, p) => n + f(p), 0);
  const overhang = sum((p) => p.overhangArea);
  const thin = sum((p) => p.thinArea);
  const issues = a.issues ?? [];
  if (overhang >= SPECK_AREA) out.push(`懸空超過 ${o.overhangDeg}°，可能要支撐`);
  if (thin >= SPECK_AREA) out.push(`有壁厚低於 ${o.minWall} mm 的地方`);
  const narrow = issues.filter((i) => i.kind === 'narrow').length;
  if (narrow) out.push(`${narrow} 處線條細於 ${o.minWall} mm`);
  const overlaps = issues.filter((i) => i.kind === 'overlap').length;
  if (partCount > 1 && overlaps) out.push(`${overlaps} 對部件互相重疊`);
  const rings = issues.filter((i) => i.kind === 'ring').length;
  if (rings) out.push(`${rings} 個孔離邊緣不到 ${o.minRing} mm`);
  return out;
}

export type StatusLevel = 'empty' | 'busy' | 'blocked' | 'pending' | 'warn' | 'ok';
export interface PrintStatus {
  level: StatusLevel;
  /** What the action bar shows. */
  text: string;
  /** Everything behind it (the reasons or the warnings). */
  items: string[];
}

export function printStatus(i: {
  partCount: number;
  /** A build is running or queued. */
  busy: boolean;
  /** Reasons the model may not be exported (from the export gate). */
  blocked: string[];
  /** The analysis of the parts on screen has come back. */
  analysed: boolean;
  /** Step warnings, over-the-bed and analysis findings. */
  warnings: string[];
}): PrintStatus {
  if (i.busy) return { level: 'busy', text: '更新模型中', items: [] };
  if (i.blocked.length) {
    const more = i.blocked.length > 1 ? `（還有 ${i.blocked.length - 1} 項）` : '';
    return { level: 'blocked', text: `${i.blocked[0]}${more}`, items: i.blocked };
  }
  if (!i.partCount) return { level: 'empty', text: '還沒有模型', items: [] };
  if (!i.analysed) return { level: 'pending', text: '檢查中', items: i.warnings };
  if (i.warnings.length) return { level: 'warn', text: `${i.warnings.length} 項提醒 · 查看`, items: i.warnings };
  return { level: 'ok', text: '未發現列印問題', items: [] };
}

/** "Bambu Lab A2L（330 × 320 × 325）" → "Bambu Lab A2L". */
export function shortPrinterName(name: string): string {
  return name.replace(/[（(].*$/, '').trim() || name;
}
