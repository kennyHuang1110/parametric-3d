/*
 * Imported model files, kept in this browser's IndexedDB by SHA-256 so a
 * mesh param's value is just "mesh:<hash>/<name>". Works in the page (when a
 * file is chosen) and in the geometry worker (when building).
 */
const DB = 'parametric-3d';
const STORE = 'meshes';
export const MAX_MESH_BYTES = 200 * 1024 * 1024;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        t.onerror = t.onabort = () => {
          db.close();
          reject(t.error ?? req.error);
        };
      }),
  );
}

export async function sha256(buf: ArrayBuffer) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Store a file; returns the param value that refers to it. */
export async function putMesh(name: string, buf: ArrayBuffer) {
  const hash = await sha256(buf);
  await tx('readwrite', (s) => s.put(buf, hash));
  // Keep the value short and parseable: no slashes in the name part's head.
  const clean = name.replace(/[\x00-\x1f]/g, '').slice(-200) || 'model';
  return `mesh:${hash}/${clean}`;
}

/** Store a font file; returns the value a text body keeps (`font:<hash>/<name>`). */
export async function putFont(name: string, buf: ArrayBuffer) {
  const hash = await sha256(buf);
  await tx('readwrite', (s) => s.put(buf, hash));
  const clean = name.replace(/[\x00-\x1f]/g, '').slice(-200) || 'font';
  return `font:${hash}/${clean}`;
}

export function getMesh(hash: string): Promise<ArrayBuffer | undefined> {
  return tx('readonly', (s) => s.get(hash) as IDBRequest<ArrayBuffer | undefined>);
}
