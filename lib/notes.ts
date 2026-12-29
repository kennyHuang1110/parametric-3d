/**
 * Remarks a model build makes about its own layout (text shrunk to fit, text
 * that does not fit, strokes merged by bolding, lettering outside the shape).
 *
 * They carry a code, a level and the field they are about, so the editor's
 * status, the check list and the batch report all judge a model the same way
 * without matching sentences. Plain strings from older templates still work:
 * they are shown as before and count as information.
 *
 *   info   nothing to do (the text was shrunk and fits)
 *   warn   may hurt legibility: look before printing (merged strokes, inside the safety margin)
 *   error  the layout does not do what was asked (wider than its room at the smallest size, outside the solid)
 */
export type NoteLevel = 'info' | 'warn' | 'error';

export interface Note {
  /** Stable id of the kind of remark, e.g. "text.overflow". */
  code: string;
  level: NoteLevel;
  /** The parameter it is about (a template's param key), when known. */
  field?: string;
  text: string;
  /** Figures behind the sentence (mm), for reports and tests. */
  data?: Record<string, number>;  /** The characters it is about, as [start, end) positions in the text as typed (spaces count), when known. */
  range?: [number, number];
  /** A table behind the remark (one row per level, layer or item), for the panels that show one. */
  rows?: number[][];
}

/** A remark bound to the studio body it came from. */
export type BodyNote = Note & { bodyId: string };

export type NoteLike = string | Note;

export const toNote = (n: NoteLike): Note => (typeof n === 'string' ? { code: 'note', level: 'info', text: n } : n);
export const noteText = (n: NoteLike): string => (typeof n === 'string' ? n : n.text);

const RANK: Record<NoteLevel, number> = { info: 0, warn: 1, error: 2 };

/** The most serious level among the notes, or null when there are none. */
export function worstLevel(notes: NoteLike[]): NoteLevel | null {
  let worst: NoteLevel | null = null;
  for (const n of notes) {
    const l = toNote(n).level;
    if (worst === null || RANK[l] > RANK[worst]) worst = l;
  }
  return worst;
}

export const notesAt = (notes: NoteLike[], level: NoteLevel): Note[] => notes.map(toNote).filter((n) => n.level === level);

/**
 * What a batch does with a row: a row with an error is reported and skipped,
 * a row with a warning is packed only when rows with warnings are asked for.
 */
export function batchVerdict(notes: NoteLike[], otherWarnings: string[] = []): { status: 'ok' | 'warn' | 'error'; reasons: string[]; info: string[] } {
  const all = notes.map(toNote);
  const errors = all.filter((n) => n.level === 'error');
  const warns = all.filter((n) => n.level === 'warn');
  const info = all.filter((n) => n.level === 'info').map((n) => n.text);
  if (errors.length) return { status: 'error', reasons: [...errors, ...warns].map((n) => n.text).concat(otherWarnings), info };
  if (warns.length || otherWarnings.length) return { status: 'warn', reasons: warns.map((n) => n.text).concat(otherWarnings), info };
  return { status: 'ok', reasons: [], info };
}

/** Lettering against the shape it sits on: beyond the solid is an error, inside it but within the safety margin a warning. */
export function layoutNote(outsideArea: number, marginArea: number, field: string, what: string, advice: string): Note | null {
  if (outsideArea > 0.5) return { code: 'layout.outside', level: 'error', field, text: `${what}超出實體（約 ${outsideArea.toFixed(0)} mm² 在外面）：${advice}`, data: { outside: outsideArea } };
  if (marginArea > 0.5) return { code: 'layout.margin', level: 'warn', field, text: `${what}太靠近邊緣（約 ${marginArea.toFixed(0)} mm² 在安全邊距內）：${advice}`, data: { margin: marginArea } };
  return null;
}
