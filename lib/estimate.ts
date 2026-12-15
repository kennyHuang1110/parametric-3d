import materials from '@/config/materials.json';

export type Material = { id: string; name: string; density: number };
export const MATERIALS = materials as Material[];

export interface PrintSettings {
  material: string;
  /** Perimeter count. */
  walls: number;
  /** Extrusion line width in mm. */
  lineWidth: number;
  /** Infill, 0–100 %. */
  infill: number;
  /** Overhang limit from vertical, degrees. */
  overhangDeg: number;
  /** Thinnest wall to accept, mm. */
  minWall: number;
  /** Least material beside a hanging hole, mm. */
  minRing: number;
}

export const DEFAULT_PRINT: PrintSettings = {
  material: 'pla',
  walls: 2,
  lineWidth: 0.42,
  infill: 15,
  overhangDeg: 45,
  minWall: 0.8,
  minRing: 1.5,
};

export function normalizePrint(input: Partial<PrintSettings> | null): PrintSettings {
  const s = { ...DEFAULT_PRINT, ...(input ?? {}) };
  const num = (v: unknown, d: number, lo: number, hi: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  return {
    material: MATERIALS.some((m) => m.id === s.material) ? s.material : DEFAULT_PRINT.material,
    walls: Math.round(num(s.walls, DEFAULT_PRINT.walls, 1, 10)),
    lineWidth: num(s.lineWidth, DEFAULT_PRINT.lineWidth, 0.1, 2),
    infill: num(s.infill, DEFAULT_PRINT.infill, 0, 100),
    overhangDeg: num(s.overhangDeg, DEFAULT_PRINT.overhangDeg, 10, 89),
    minWall: num(s.minWall, DEFAULT_PRINT.minWall, 0.1, 10),
    minRing: num(s.minRing, DEFAULT_PRINT.minRing, 0.2, 20),
  };
}

const FILAMENT_AREA = Math.PI * (1.75 / 2) ** 2; // mm², 1.75 mm filament

/**
 * Rough filament use: shell (surface area × wall thickness) is solid, the rest
 * is filled at the infill ratio. Volume in mm³, area in mm². The slicer has
 * the final word; this is for comparing variants.
 */
export function estimate(volume: number, area: number, s: PrintSettings) {
  const density = (MATERIALS.find((m) => m.id === s.material) ?? MATERIALS[0]).density;
  const shell = Math.min(volume, area * s.walls * s.lineWidth);
  const used = shell + (volume - shell) * (s.infill / 100); // mm³
  return {
    grams: (used / 1000) * density,
    meters: used / FILAMENT_AREA / 1000,
  };
}
