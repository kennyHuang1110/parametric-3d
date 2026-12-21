'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';

export type PaneId = 'objects' | 'props' | 'check';

/**
 * The tab row that switches the side panel between 物件／屬性／檢查 (or
 * 參數／檢查 on template pages). Which tabs show depends on the width (CSS);
 * each pane keeps its own scroll position across switches.
 */
export default function PaneTabs({
  tabs,
  active,
  onChange,
  extra,
}: {
  tabs: { id: PaneId; label: string; badge?: string }[];
  active: PaneId;
  onChange: (id: PaneId) => void;
  extra?: React.ReactNode;
}) {
  return (
    <nav className="pane-tabs" role="tablist" aria-label="側欄">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          data-pane-tab={t.id}
          aria-selected={active === t.id}
          className={active === t.id ? 'on' : ''}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.badge && <span className="tab-badge">{t.badge}</span>}
        </button>
      ))}
      {extra}
    </nav>
  );
}

/**
 * Remember each pane's scroll position: panes are display:none while another
 * tab shows, which loses scrollTop, so it is saved on scroll and put back when
 * the pane shows again. `register(id)` gives the pane its ref and onScroll.
 */
export function usePaneScroll(active: PaneId) {
  const els = useRef(new Map<PaneId, HTMLElement>());
  const tops = useRef(new Map<PaneId, number>());
  useLayoutEffect(() => {
    for (const [id, el] of els.current) if (el.offsetParent !== null) el.scrollTop = tops.current.get(id) ?? 0;
  }, [active]);
  const register = useCallback(
    (id: PaneId) => ({
      ref: (el: HTMLElement | null) => {
        if (el) els.current.set(id, el);
        else els.current.delete(id);
      },
      onScroll: (e: React.UIEvent<HTMLElement>) => tops.current.set(id, e.currentTarget.scrollTop),
    }),
    [],
  );
  /** Scroll a pane back to the top (e.g. a different body was selected). */
  const toTop = useCallback((id: PaneId) => {
    tops.current.set(id, 0);
    const el = els.current.get(id);
    if (el) el.scrollTop = 0;
  }, []);
  return { register, toTop };
}
