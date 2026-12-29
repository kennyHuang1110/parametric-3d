import type { BodyNote, Note } from './notes';
import type { CheckOptions, PartAnalysis } from './analysis';
import type { Issue } from './issues';
import type { Values } from './template';
import type { Op, Project } from './studio/types';
import type { StepNote } from './studio/build';
import type { ImageLayout, ImageShape } from './studio/image-body';
import type { ColorPlan } from './studio/colors';

export type ImageRegionsResult = { ok: true; layout: ImageLayout } | { ok: false; error: string };

export interface MeshPart {
  name: string;
  color: string;
  /** Parts sharing this key form one multi-part object in 3MF. */
  object: string;
  /** That object's display name (the key when missing). */
  objectName?: string;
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
  | { ok: true; buildId: number; parts: MeshPart[]; stats: BuildStats; notes: string[]; /** The same remarks with code, level and field (lib/notes.ts). */ issues: Note[] }
  | { ok: false; error: string };

export interface AnalysisResult {
  buildId: number;
  /** Same order as the build's parts. */
  parts: PartAnalysis[];
  /** Problems by place, to list and go to. */
  issues: Issue[];
  ms: number;
}

/** Free-form design build: parts carry the body they came from. */
export interface ScenePart extends MeshPart {
  bodyId: string;
}
/** A body's mesh without volume stats: cut/intersect ghosts and gizmo proxies. */
export interface SceneMesh {
  bodyId: string;
  op?: Op;
  positions: Float32Array;
  indices: Uint32Array;
}
export type SceneResult =
  | { ok: true; buildId: number; parts: ScenePart[]; tools: SceneMesh[]; local: SceneMesh[]; stats: BuildStats; notes: string[]; /** Layout remarks of template bodies, bound to their body. */ issues: BodyNote[]; ref: [number, number][][]; steps: StepNote[] }
  | { ok: false; error: string };

export interface GeometryApi {
  /** Free-form design (lib/studio): parts stay where the bodies put them. */
  /** focus: a body to report the sketch-plane outline for (see SceneOut.ref). */
  buildScene(project: Project, focus?: string | null, opts?: { cache?: boolean }): Promise<SceneResult>;
  /** `cache: false` for batch builds, so they don't replace the mesh kept for analyze(). */
  build(templateId: string, values: Values, opts?: { cache?: boolean }): Promise<BuildResult>;
  /** Printability checks on the last cached build; null if a newer build replaced it. */
  analyze(buildId: number, opts: CheckOptions): Promise<AnalysisResult | null>;
  /** An image body's regions (mm) and roles, for picking. */
  imageRegions(shape: ImageShape): Promise<ImageRegionsResult>;
  /** Parts cut into colour-by-height bands, one part per band. */
  bandParts(parts: BandInput[], plan: ColorPlan): Promise<MeshPart[]>;
  /** Parts joined into one solid (single-colour STL of a model whose parts share faces). */
  mergeParts(parts: BandInput[], name: string): Promise<MeshPart>;
}

/** What colour-by-height splitting needs from a part: its mesh and which print object it belongs to. */
export interface BandInput {
  positions: Float32Array;
  indices: Uint32Array;
  object?: string;
  objectName?: string;
}

/** Bounding-box size of each printable object (parts grouped by `object`). */
export function objectSizes(parts: MeshPart[]): Map<string, [number, number, number]> {
  const boxes = new Map<string, { min: number[]; max: number[] }>();
  for (const part of parts) {
    let b = boxes.get(part.object);
    if (!b) boxes.set(part.object, (b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
    const p = part.positions;
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const x = p[i + k];
        if (x < b.min[k]) b.min[k] = x;
        if (x > b.max[k]) b.max[k] = x;
      }
    }
  }
  const out = new Map<string, [number, number, number]>();
  for (const [name, b] of boxes) out.set(name, [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]);
  return out;
}
