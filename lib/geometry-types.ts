import type { CheckOptions, PartAnalysis } from './analysis';
import type { Values } from './template';

export interface MeshPart {
  name: string;
  color: string;
  /** Parts sharing this name form one multi-part object in 3MF. */
  object: string;
  /** xyz triplets, already placed on the bed (centred in XY, min Z = 0). */
  positions: Float32Array;
  /** Triangle vertex indices (CCW from outside). */
  indices: Uint32Array;
  /** mm³ */
  volume: number;
  /** mm² */
  area: number;
}

export interface BuildStats {
  /** Bounding box size in mm. */
  size: [number, number, number];
  /** Volume in mm³. */
  volume: number;
  /** Surface area in mm². */
  area: number;
  triangles: number;
  ms: number;
}

export type BuildResult =
  | { ok: true; buildId: number; parts: MeshPart[]; stats: BuildStats }
  | { ok: false; error: string };

export interface AnalysisResult {
  buildId: number;
  /** Same order as the build's parts. */
  parts: PartAnalysis[];
  ms: number;
}

export interface GeometryApi {
  /** `cache: false` for batch builds, so they don't replace the mesh kept for analyze(). */
  build(templateId: string, values: Values, opts?: { cache?: boolean }): Promise<BuildResult>;
  /** Printability checks on the last cached build; null if a newer build replaced it. */
  analyze(buildId: number, opts: CheckOptions): Promise<AnalysisResult | null>;
}
