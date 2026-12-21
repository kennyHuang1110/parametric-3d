'use client';

import Link from 'next/link';
import MoreMenu from './MoreMenu';

/**
 * The page header: back to the library, a one-line title (full name on
 * hover), a few always-visible actions, and everything else in "更多".
 * On narrow screens only back, the title and the menu remain.
 */
export default function TopBar({
  title,
  fullTitle,
  printer,
  actions,
  menu,
  menuLabel = '更多',
  menuClassName,
}: {
  title: string;
  fullTitle?: string;
  /** Short printer name shown on wide screens (the choice itself lives in the menu). */
  printer?: string;
  /** Always-visible actions (undo / redo, mode switch). */
  actions?: React.ReactNode;
  menu: React.ReactNode;
  menuLabel?: string;
  menuClassName?: string;
}) {
  return (
    <header className="topbar">
      <Link href="/" className="back" aria-label="回模板庫" title="回模板庫">
        <span aria-hidden="true">←</span>
        <span className="back-text">模板庫</span>
      </Link>
      <h1 title={fullTitle ?? title}>{title}</h1>
      {actions && <div className="topbar-actions">{actions}</div>}
      {printer && (
        <span className="printer-chip" title="印表機（在「更多」裡更改）">
          {printer}
        </span>
      )}
      <MoreMenu label={menuLabel} title="印表機、開啟／儲存、批次…" itemsClassName={menuClassName}>
        {menu}
      </MoreMenu>
    </header>
  );
}
