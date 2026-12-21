/**
 * Library state kept in this browser: favourite templates and the designs
 * opened most recently ("continue where you left off"). Separate from the
 * models themselves; losing it loses nothing but the shortcuts.
 */

const FAVS = 'p3d:favs';
const RECENT = 'p3d:recent';
const MAX_RECENT = 6;

export interface RecentItem {
  /** Where to go back to: /t/<id> (the editor restores its last values) or /studio (the autosaved project). */
  href: string;
  title: string;
  kind: 'template' | 'studio';
  /** ISO time. */
  at: string;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(key) : null;
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: shortcuts are optional.
  }
}

export function readFavs(): string[] {
  const v = read<unknown>(FAVS, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

export function toggleFav(id: string): string[] {
  const cur = readFavs();
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  write(FAVS, next);
  return next;
}

export function readRecent(): RecentItem[] {
  const v = read<unknown>(RECENT, []);
  if (!Array.isArray(v)) return [];
  return v.filter(
    (x): x is RecentItem =>
      !!x && typeof x === 'object' && typeof x.href === 'string' && typeof x.title === 'string' && typeof x.at === 'string' && (x.kind === 'template' || x.kind === 'studio'),
  );
}

/** Put (or move) an entry to the front; one entry per address. */
export function recordRecent(item: Omit<RecentItem, 'at'>) {
  const rest = readRecent().filter((r) => r.href !== item.href);
  write(RECENT, [{ ...item, at: new Date().toISOString() }, ...rest].slice(0, MAX_RECENT));
}

export function forgetRecent(href: string): RecentItem[] {
  const next = readRecent().filter((r) => r.href !== href);
  write(RECENT, next);
  return next;
}

/** "5 分鐘前" style age of an ISO time. */
export function ago(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.round((now - t) / 60000);
  if (min < 1) return '剛剛';
  if (min < 60) return `${min} 分鐘前`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} 小時前`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} 天前`;
  return new Date(t).toLocaleDateString('zh-TW');
}
