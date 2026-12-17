import printers from '@/config/printers.json';

/** A printer's build volume, from config/printers.json. */
export type Printer = { id: string; name: string; bed: [number, number, number] };

export const PRINTERS = printers as Printer[];

/** localStorage key shared by the template editor and the studio. */
const KEY = 'p3d:printer';

export function printerById(id: string | null | undefined): Printer | undefined {
  return PRINTERS.find((p) => p.id === id);
}

/**
 * The printer picked last time, on any page. `note` is set when a saved choice
 * no longer exists in the config (the default is used instead).
 */
export function loadPrinter(): { printer: Printer; note: string | null } {
  let saved: string | null = null;
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(KEY) : null;
    saved = raw ? (JSON.parse(raw) as string) : null;
  } catch {
    saved = null;
  }
  if (!saved) return { printer: PRINTERS[0], note: null };
  const found = printerById(saved);
  if (found) return { printer: found, note: null };
  return { printer: PRINTERS[0], note: `找不到上次選的印表機「${saved}」，改用 ${PRINTERS[0].name}` };
}

export function savePrinterId(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(id));
  } catch {
    /* storage unavailable: only a convenience */
  }
}
