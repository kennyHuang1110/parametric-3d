'use client';

import { create } from 'zustand';
import { getTemplate } from '@/templates';
import { applyFormulas } from './formulas';
import { dropOrphanObjects, newObjectName } from './objects';
import { emptyProject, makeBody, newId, normalizeProject, type Body, type Project, type ShapeKind } from './types';

/** Template param schemas, for formulas on template fields. */
export const tplSchema = (id: string) => getTemplate(id)?.params;

const KEY = 'p3d:studio';
const HISTORY = 100;

export type GizmoMode = 'translate' | 'rotate' | 'scale';

interface StudioState {
  project: Project;
  selected: string | null;
  /** Further bodies picked with Ctrl+click (the aligning anchor stays `selected`). */
  multi: string[];
  past: Project[];
  future: Project[];
  mode: GizmoMode;
  snap: boolean;
  /** Last history key and time, so a run of edits to one field is one undo step. */
  lastKey: string | null;
  lastAt: number;

  /** Replace the project. `key`: edits with the same key within a second merge into one undo step. */
  commit: (next: Project, key?: string) => void;
  update: (id: string, patch: Partial<Body>, key?: string) => void;
  add: (kind: ShapeKind, patch?: Partial<Body>) => void;
  remove: (id: string) => void;
  duplicate: (id: string) => void;
  reorder: (id: string, dir: -1 | 1) => void;
  select: (id: string | null) => void;
  /** Add or remove a body from the multi-selection (Ctrl+click). */
  toggleMulti: (id: string) => void;
  /** Put bodies in one editing group (null: take them out of theirs). */
  setGroup: (ids: string[], group: string | null) => void;
  undo: () => void;
  redo: () => void;
  setMode: (m: GizmoMode) => void;
  setSnap: (s: boolean) => void;
  load: (p: Project) => void;
  /** Put a body's parts in a print object: an object id, null for the default one, or 'new' to create one. */
  setObject: (id: string, object: string | null | 'new') => void;
  renameObject: (object: string, name: string) => void;
}

function initial(): Project {
  if (typeof window === 'undefined') return emptyProject();
  try {
    const raw = localStorage.getItem(KEY);
    return (raw && normalizeProject(JSON.parse(raw))) || emptyProject();
  } catch {
    return emptyProject();
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let unsaved: Project | null = null;
function flush() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!unsaved) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(unsaved));
  } catch {
    /* quota: keep working in memory */
  }
  unsaved = null;
}
function save(p: Project) {
  unsaved = p;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 400);
}
// Closing or hiding the tab right after an edit still keeps it.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
}

export const useStudio = create<StudioState>((set, get) => ({
  project: initial(),
  selected: null,
  multi: [],
  past: [],
  future: [],
  mode: 'translate',
  snap: true,
  lastKey: null,
  lastAt: 0,

  commit: (raw, key) => {
    const { project, past, lastKey, lastAt } = get();
    // Bound fields follow the variables (and a formula just typed takes effect).
    const next = applyFormulas(raw, tplSchema).project;
    const now = Date.now();
    const merge = key !== undefined && key === lastKey && now - lastAt < 1000;
    save(next);
    set({
      project: next,
      past: merge ? past : [...past, project].slice(-HISTORY),
      future: [],
      lastKey: key ?? null,
      lastAt: now,
    });
  },
  update: (id, patch, key) => {
    const { project, commit } = get();
    commit({ ...project, bodies: project.bodies.map((b) => (b.id === id ? { ...b, ...patch } : b)) }, key && `${id}:${key}`);
  },
  add: (kind, patch) => {
    const { project, commit } = get();
    const body = makeBody(kind, project.bodies, patch);
    commit({ ...project, bodies: [...project.bodies, body] });
    set({ selected: body.id });
  },
  remove: (id) => {
    const { project, commit, selected } = get();
    commit({ ...project, bodies: project.bodies.filter((b) => b.id !== id) });
    if (selected === id) set({ selected: null, multi: [] });
    else set({ multi: get().multi.filter((x) => x !== id) });
  },
  duplicate: (id) => {
    const { project, commit } = get();
    const i = project.bodies.findIndex((b) => b.id === id);
    if (i < 0) return;
    const src = project.bodies[i];
    // Offset the copy so it doesn't hide exactly behind the original.
    const copy: Body = { ...structuredClone(src), id: newId(), name: `${src.name} 複製`, pos: [src.pos[0] + 10, src.pos[1] + 10, src.pos[2]] };
    const bodies = [...project.bodies];
    bodies.splice(i + 1, 0, copy);
    commit({ ...project, bodies });
    set({ selected: copy.id });
  },
  reorder: (id, dir) => {
    const { project, commit } = get();
    const i = project.bodies.findIndex((b) => b.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= project.bodies.length) return;
    const bodies = [...project.bodies];
    [bodies[i], bodies[j]] = [bodies[j], bodies[i]];
    commit({ ...project, bodies });
  },
  select: (id) => set({ selected: id, multi: [] }),
  toggleMulti: (id) => {
    const { selected, multi } = get();
    if (!selected) return set({ selected: id, multi: [] });
    if (id === selected) {
      // Dropping the anchor: the next one takes over.
      return set({ selected: multi[0] ?? null, multi: multi.slice(1) });
    }
    set({ multi: multi.includes(id) ? multi.filter((x) => x !== id) : [...multi, id] });
  },
  setGroup: (ids, group) => {
    const { project, commit } = get();
    const bodies = project.bodies.map((b) => {
      if (!ids.includes(b.id)) return b;
      const { group: _old, ...rest } = b;
      return group ? { ...rest, group } : rest;
    });
    commit({ ...project, bodies });
  },
  undo: () => {
    const { past, project, future } = get();
    if (!past.length) return;
    const prev = past[past.length - 1];
    save(prev);
    set({ project: prev, past: past.slice(0, -1), future: [project, ...future], lastKey: null });
  },
  redo: () => {
    const { past, project, future } = get();
    if (!future.length) return;
    save(future[0]);
    set({ project: future[0], past: [...past, project], future: future.slice(1), lastKey: null });
  },
  setMode: (mode) => set({ mode }),
  setSnap: (snap) => set({ snap }),
  load: (p) => {
    get().commit(p);
    set({ selected: null });
  },
  setObject: (id, object) => {
    const { project, commit } = get();
    let objects = project.objects ?? [];
    let target = object;
    if (object === 'new') {
      const o = { id: newId(), name: newObjectName(objects) };
      objects = [...objects, o];
      target = o.id;
    }
    const bodies = project.bodies.map((b) => {
      if (b.id !== id) return b;
      const { object: _old, ...rest } = b;
      return target ? { ...rest, object: target } : rest;
    });
    commit(dropOrphanObjects({ ...project, bodies, objects }));
  },
  renameObject: (object, name) => {
    const { project, commit } = get();
    commit({ ...project, objects: (project.objects ?? []).map((o) => (o.id === object ? { ...o, name: name.slice(0, 40) } : o)) }, `obj:${object}`);
  },
}));
