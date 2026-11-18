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
  | { ok: true; parts: MeshPart[]; stats: BuildStats }
  | { ok: false; error: string };

export interface GeometryApi {
  build(templateId: string, values: Values): Promise<BuildResult>;
}
