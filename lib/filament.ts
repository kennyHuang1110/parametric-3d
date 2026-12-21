/** Filament per colour, for the estimate. Pure (no config import), so tests load it directly. */
export interface FilamentUse {
  /** #rrggbb, lower case. */
  color: string;
  grams: number;
  meters: number;
  /** Names of the parts printed in this colour. */
  parts: string[];
}

/** Slots in one AMS / AMS Lite: more colours than this need a second unit or manual swaps. */
export const AMS_SLOTS = 4;

/** Parts in the same colour share a spool; heaviest first. `est` is lib/estimate's estimate with the print settings applied. */
export function byFilament(
  parts: { name: string; color: string; volume: number; area: number }[],
  est: (volume: number, area: number) => { grams: number; meters: number },
): FilamentUse[] {
  const out = new Map<string, FilamentUse>();
  for (const p of parts) {
    const color = p.color.toLowerCase();
    const e = est(p.volume, p.area);
    const u = out.get(color) ?? { color, grams: 0, meters: 0, parts: [] };
    u.grams += e.grams;
    u.meters += e.meters;
    if (!u.parts.includes(p.name)) u.parts.push(p.name);
    out.set(color, u);
  }
  return [...out.values()].sort((a, b) => b.grams - a.grams);
}
