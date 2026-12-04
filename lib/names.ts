import type { Values } from './template';

/**
 * Make a string safe as a file name on Windows/macOS/Linux: no path
 * separators (either slash), reserved characters, control characters or
 * Windows device names (CON, NUL, COM1…).
 */
export function safeFileName(s: string) {
  const t = s
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\s\x00-\x1f\x7f]+/g, '_')
    .replace(/^\.+|\.+$/g, '');
  if (!t) return '_';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(t) ? `_${t}` : t;
}

/** Short, stable hash of the parameter values for export file names. */
export function hashValues(values: Values) {
  const s = JSON.stringify(Object.keys(values).sort().map((k) => [k, values[k]]));
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
