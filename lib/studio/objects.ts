import type { PrintObject, Project } from './types';

/**
 * Print objects: each is one placeable item in the 3MF (a multi-part object),
 * so two key rings in one project can be moved apart in the slicer. Bodies
 * that name no object share the default one.
 */
export const DEFAULT_OBJECT = '模型';

/** The 3MF grouping key and display name for a body's parts. */
export function partObject(project: Project, bodyId: string): { object: string; objectName: string } {
  const body = project.bodies.find((b) => b.id === bodyId);
  const o = body?.object ? project.objects?.find((x) => x.id === body.object) : undefined;
  // The key carries the id, so two objects with the same name stay apart.
  return o ? { object: `obj:${o.id}`, objectName: o.name || DEFAULT_OBJECT } : { object: DEFAULT_OBJECT, objectName: DEFAULT_OBJECT };
}

/** Display name of a print object id (the default name when unknown). */
export function objectName(project: Project, id: string | undefined): string {
  return (id && project.objects?.find((o) => o.id === id)?.name) || DEFAULT_OBJECT;
}

/** The project without print objects no body belongs to. */
export function dropOrphanObjects(project: Project): Project {
  if (!project.objects?.length) return project;
  const used = new Set(project.bodies.map((b) => b.object).filter(Boolean));
  const objects = project.objects.filter((o) => used.has(o.id));
  if (objects.length === project.objects.length) return project;
  const out: Project = { ...project, objects };
  if (!objects.length) delete out.objects;
  return out;
}

/** A name for a new object that no existing one has. */
export function newObjectName(objects: PrintObject[]): string {
  for (let n = objects.length + 1; ; n++) {
    const name = `物件 ${n}`;
    if (!objects.some((o) => o.name === name)) return name;
  }
}
