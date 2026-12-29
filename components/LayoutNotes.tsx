'use client';

import type { Note } from '@/lib/notes';

const ICON: Record<Note['level'], string> = { info: 'i', warn: '!', error: '✕' };
const WORD: Record<Note['level'], string> = { info: '資訊', warn: '提醒', error: '放不下' };

/**
 * The model's own layout remarks (text shrunk, merged, not fitting, outside
 * the shape) in the check list: the same ones the status line counts and the
 * batch report judges by. Click one to go to its field and look from above.
 */
export default function LayoutNotes({
  notes,
  labels,
  onGo,
  offer,
  trial,
  title = '文字排版',
}: {
  /** Heading of the section (the relief template's remarks are about the picture and the layers, not lettering). */
  title?: string;
  /** `owner`: the body a remark belongs to (studio); `label`: its field's label when not in `labels`. */
  notes: (Note & { owner?: string; label?: string })[];
  /** Field labels by param key. */
  labels: Record<string, string>;
  onGo?: (note: Note) => void;
  /** A change worth trying for one of the remarks (a lighter bold). */
  offer?: { label: string; onTry: () => void } | null;
  /** A change being tried: keep it or go back (one step). */
  trial?: { label: string; onKeep: () => void; onUndo: () => void } | null;
}) {
  if (!notes.length && !trial) return null;
  return (
    <section className="layout-notes" aria-label={`${title}檢查`}>
      <h2>{title}</h2>
      {notes.length > 0 ? (
        <ul>
          {notes.map((n, i) => (
            <li key={i} data-level={n.level} data-code={n.code} data-field={n.field ?? ''} data-owner={n.owner ?? ''}>
              <span className="check-icon" aria-hidden="true">
                {ICON[n.level]}
              </span>
              <button type="button" className="link" disabled={!onGo || (!n.field && !n.owner)} onClick={() => onGo?.(n)} title={n.field ? '到這個欄位，並從正上方看' : undefined}>
                <span className="visually-hidden">{WORD[n.level]}：</span>
                {n.owner && <strong className="note-owner">{n.owner}</strong>}
                {n.field && (n.label ?? labels[n.field]) && <strong>{n.label ?? labels[n.field]}</strong>}
                {n.text}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="help">目前沒有{title === '文字排版' ? '排版' : ''}提醒。</p>
      )}
      {trial ? (
        <p className="layout-trial" role="status">
          正在試用{trial.label}
          <button type="button" className="secondary" onClick={trial.onKeep}>
            保留
          </button>
          <button type="button" className="secondary" onClick={trial.onUndo}>
            還原
          </button>
        </p>
      ) : (
        offer && (
          <button type="button" className="secondary layout-offer" onClick={offer.onTry}>
            試用{offer.label}
          </button>
        )
      )}
    </section>
  );
}
