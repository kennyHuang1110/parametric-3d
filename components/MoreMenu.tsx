'use client';

import { useEffect, useId, useRef, useState } from 'react';

/**
 * A "更多" menu: a button and a popover of actions. The items stay in the DOM
 * while closed (hidden), so their state (a file input, the printer select) is
 * kept. Esc or a click outside closes it and focus returns to the button;
 * choosing an action closes it, editing a field inside it does not.
 */
export default function MoreMenu({
  label = '更多',
  title,
  ariaLabel,
  className,
  itemsClassName,
  children,
}: {
  label?: React.ReactNode;
  title?: string;
  /** Accessible name of the button (when the label is an icon). */
  ariaLabel?: string;
  className?: string;
  /** Class of the item container (kept for tests and styling). */
  itemsClassName?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    // Focus the first item, for keyboard users.
    box.current?.querySelector<HTMLElement>('button:not([disabled]), select, input')?.focus();
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div className={`more-menu${className ? ` ${className}` : ''}`}>
      <button
        ref={btn}
        type="button"
        className="secondary more-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        title={title}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
      </button>
      <div
        ref={box}
        id={id}
        role="menu"
        className={`more-items${itemsClassName ? ` ${itemsClassName}` : ''}`}
        hidden={!open}
        onClick={(e) => {
          // Picking an action closes the menu; working a field inside it does not.
          const t = e.target as HTMLElement;
          if (t.closest('[data-keep-open], select, input, label, form')) return;
          if (t.closest('button')) {
            setOpen(false);
            btn.current?.focus();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
