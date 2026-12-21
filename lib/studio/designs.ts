import { normalizeProject, type Project } from './types';

/**
 * "My designs": free-form projects saved as reusable templates in this
 * browser (localStorage). Their model and font files are already in this
 * browser's IndexedDB; to carry a design elsewhere, export a project file.
 */
export interface SavedDesign {
  id: string;
  name: string;
  /** ISO time of the last save. */
  savedAt: string;
  project: Project;
  /** Small JPEG data URL of the preview at save time (optional). */
  thumb?: string;
}

const KEY = 'p3d:designs';
const MAX = 50;

export function listDesigns(): SavedDesign[] {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(KEY) : null;
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(arr)) return [];
    return arr
      .map((d) => {
        if (!d || typeof d !== 'object') return null;
        const x = d as Partial<SavedDesign>;
        const project = normalizeProject(x.project);
        if (typeof x.id !== 'string' || typeof x.name !== 'string' || !project) return null;
        const thumb = typeof x.thumb === 'string' && x.thumb.startsWith('data:image/') && x.thumb.length < 200_000 ? x.thumb : undefined;
        return { id: x.id, name: x.name.slice(0, 60), savedAt: typeof x.savedAt === 'string' ? x.savedAt : '', project, ...(thumb ? { thumb } : {}) };
      })
      .filter((d): d is SavedDesign => !!d);
  } catch {
    return [];
  }
}

function write(list: SavedDesign[]): { ok: true } | { ok: false; error: string } {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    return { ok: true };
  } catch {
    return { ok: false, error: '瀏覽器的儲存空間不夠（圖片很大的設計請改存成專案檔）' };
  }
}

/** Save (or overwrite by name) a design. */
export function saveDesign(name: string, project: Project, id?: string, thumb?: string): { ok: true; id: string } | { ok: false; error: string } {
  const list = listDesigns();
  const clean = name.trim().slice(0, 60);
  if (!clean) return { ok: false, error: '請給這個設計一個名稱' };
  const existing = list.find((d) => (id ? d.id === id : d.name === clean));
  const entry: SavedDesign = { id: existing?.id ?? Math.random().toString(36).slice(2, 10), name: clean, savedAt: new Date().toISOString(), project };
  const pic = thumb ?? existing?.thumb;
  if (pic) entry.thumb = pic;
  const put = (e: SavedDesign) => write(existing ? list.map((d) => (d.id === e.id ? e : d)) : [e, ...list]);
  let r = put(entry);
  // Out of room: the picture is the expendable part.
  if (!r.ok && entry.thumb) {
    delete entry.thumb;
    r = put(entry);
  }
  return r.ok ? { ok: true, id: entry.id } : r;
}

export function removeDesign(id: string) {
  write(listDesigns().filter((d) => d.id !== id));
}

export function getDesign(id: string): SavedDesign | undefined {
  return listDesigns().find((d) => d.id === id);
}
