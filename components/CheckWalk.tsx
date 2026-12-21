'use client';

/**
 * The bar shown over the preview while stepping through the print problems:
 * which one, previous / next, and the way back to editing (camera and
 * selection as they were).
 */
export default function CheckWalk({
  at,
  total,
  part,
  text,
  kind,
  onPrev,
  onNext,
  onBack,
  onEdit,
}: {
  at: number;
  total: number;
  part: string;
  text: string;
  kind: string;
  onPrev: () => void;
  onNext: () => void;
  onBack: () => void;
  /** Studio: stay on this body and edit it (keeps this view and selection). */
  onEdit?: () => void;
}) {
  return (
    <div className="banner check-walk" role="region" aria-label="逐項檢查" data-kind={kind}>
      <span className="walk-at" aria-live="polite">
        第 {at + 1}／{total} 項
      </span>
      <span className="walk-text">
        <strong>{part}</strong> {text}
      </span>
      <span className="walk-actions">
        <button type="button" className="secondary" onClick={onPrev} disabled={total < 2} aria-label="上一項">
          ‹ 上一項
        </button>
        <button type="button" className="secondary" onClick={onNext} disabled={total < 2} aria-label="下一項">
          下一項 ›
        </button>
        {onEdit && (
          <button type="button" className="secondary" onClick={onEdit} title="留在這個位置，選取這個物件來修改">
            修改這個物件
          </button>
        )}
        <button type="button" className="walk-back" onClick={onBack} title="回到檢查前的視角與選取">
          返回編輯
        </button>
      </span>
    </div>
  );
}
