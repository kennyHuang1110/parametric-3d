import type { RatioId, SizeId } from './types';

/**
 * Pictures made on the AI page, kept in this browser's IndexedDB
 * (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-01). Every result is a new version;
 * nothing is overwritten, and a version is removed only when the user asks.
 */
export interface Version {
  id: string;
  /** Running number shown to the user (#1, #2…). */
  no: number;
  at: string;
  /** Made by changing a picture (a file or an earlier version), not from text alone. */
  edit: boolean;
  /** The version this one was changed from. */
  parent?: number;
  template: string;
  subject: string;
  prompt: string;
  ratio: RatioId;
  size: SizeId;
  model: string;
  usd: number;
  width: number;
  height: number;
  blob: Blob;
}

const DB = 'parametric-3d-ai';
const STORE = 'versions';

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const t = db.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      t.oncomplete = () => {
        db.close();
        resolve(r.result);
      };
      t.onerror = t.onabort = () => {
        db.close();
        reject(t.error ?? r.error);
      };
    };
  });
}

/** Newest first. */
export async function listVersions(): Promise<Version[]> {
  const all = (await run('readonly', (s) => s.getAll() as IDBRequest<Version[]>)) ?? [];
  return all.filter((v) => v && v.blob instanceof Blob && Number.isFinite(v.no)).sort((a, b) => b.no - a.no);
}
export const saveVersion = (v: Version) => run('readwrite', (s) => s.put(v)).then(() => {});
export const removeVersion = (id: string) => run('readwrite', (s) => s.delete(id)).then(() => {});
