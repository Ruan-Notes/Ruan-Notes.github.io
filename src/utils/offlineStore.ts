import type { NoteDocument, VaultManifest } from '../types/vault';

const DB_NAME = 'ruan_annotations_offline';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_NOTES = 'notes';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
        if (!db.objectStoreNames.contains(STORE_NOTES)) {
          db.createObjectStore(STORE_NOTES, { keyPath: 'path' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function runRead<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function runWrite(storeName: string, value: unknown, key?: IDBValidKey): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      if (key !== undefined) {
        tx.objectStore(storeName).put(value, key);
      } else {
        tx.objectStore(storeName).put(value);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveCachedManifest(manifest: VaultManifest): Promise<void> {
  await runWrite(STORE_META, manifest, 'manifest');
}

export async function loadCachedManifest(): Promise<VaultManifest | null> {
  return runRead<VaultManifest>(STORE_META, 'manifest');
}

export async function saveCachedNote(doc: NoteDocument): Promise<void> {
  await runWrite(STORE_NOTES, doc);
}

export async function loadCachedNote(notePath: string): Promise<NoteDocument | null> {
  return runRead<NoteDocument>(STORE_NOTES, notePath);
}

export async function deleteCachedNotes(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NOTES, 'readwrite');
      const store = tx.objectStore(STORE_NOTES);
      for (const p of paths) {
        store.delete(p);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveLocalVault(
  manifest: VaultManifest,
  notes: Map<string, string>
): Promise<void> {
  await runWrite(
    STORE_META,
    { manifest, notes: Array.from(notes.entries()) },
    'localVault'
  );
}

export async function loadLocalVault(): Promise<{
  manifest: VaultManifest;
  notes: Map<string, string>;
} | null> {
  const data = await runRead<{ manifest: VaultManifest; notes: Array<[string, string]> }>(
    STORE_META,
    'localVault'
  );
  if (!data?.manifest || !Array.isArray(data.notes)) return null;
  return {
    manifest: data.manifest,
    notes: new Map(data.notes),
  };
}

export async function clearLocalVault(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).delete('localVault');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
