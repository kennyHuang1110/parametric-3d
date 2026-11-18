import type { Values } from './template';

/** Make a string safe as a file name on Windows/macOS/Linux. */
export function safeFileName(s: string) {
  return s.replace(/[\/:*?"<>|\s]+/g, '_').replace(/^\.+|\.+$/g, '') || '_';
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
