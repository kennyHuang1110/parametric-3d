import type { StepNote } from './build';

/**
 * One rule for "can this be downloaded?", shared by the studio's export
 * buttons and the batch dialog, so neither hands out a model that is older,
 * partial or missing a part.
 */
export type GateInput = {
  /** A build is running or queued: the parts on screen are from an older project. */
  busy: boolean;
  /** The whole build failed. */
  error: string | null;
  /** Previewing only up to a step. */
  partial: boolean;
  partCount: number;
  /** What the build found, per step. */
  steps: StepNote[];
  /** Formulas that could not be evaluated (their fields keep the last value). */
  formulaErrors: { bodyId: string | null; key: string; msg: string }[];
  /** Printer name when the model is bigger than its bed, else null. */
  overBed?: string | null;
  /** Body id → display name. */
  name: (bodyId: string) => string;
};

export type Gate = {
  /** Reasons the download is refused; empty means it may go ahead. */
  blocked: string[];
  /** Things worth knowing that do not stop the download. */
  warnings: string[];
  /** The body to go to for the first blocking reason (a formula or a failed step), if any. */
  focus?: string;
};

export function exportGate(i: GateInput): Gate {
  const blocked: string[] = [];
  const warnings: string[] = [];
  if (i.busy) blocked.push('還在計算，等預覽更新後再匯出');
  if (i.error) blocked.push(`建模失敗：${i.error}`);
  if (i.partial) blocked.push('目前只預覽到某一步，先按「顯示全部」');
  for (const e of i.formulaErrors) blocked.push(`公式錯誤${e.bodyId ? `「${i.name(e.bodyId)}」` : `（變數 ${e.key}）`}：${e.msg}`);
  for (const n of i.steps) (n.level === 'error' ? blocked : warnings).push(`「${i.name(n.bodyId)}」：${n.msg}`);
  if (!i.busy && !i.error && i.partCount === 0) blocked.push('模型是空的');
  if (i.overBed) warnings.push(`超出 ${i.overBed} 的成型範圍`);
  const focus = i.formulaErrors.find((e) => e.bodyId)?.bodyId ?? i.steps.find((n) => n.level === 'error')?.bodyId;
  return focus ? { blocked, warnings, focus } : { blocked, warnings };
}

/** Tooltip text for a disabled export button. */
export function gateTitle(g: Gate): string {
  return g.blocked.length ? `不能匯出：\n${g.blocked.join('\n')}` : g.warnings.length ? `提醒：\n${g.warnings.join('\n')}` : '';
}
