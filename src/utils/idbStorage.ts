import type { StateStorage } from 'zustand/middleware';

const DB_NAME = 'pigeon-db';
const STORE_NAME = 'keyval';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbGet(key: string): Promise<string | null> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
      })
  );
}

function idbSet(key: string, value: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
      })
  );
}

function idbRemove(key: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
      })
  );
}

/**
 * IndexedDB-backed StateStorage for Zustand persist to avoid localStorage's ~5MB quota limit
 * on large OpenAPI/collection imports and security scan histories.
 * Automatically migrates any existing localStorage entry on first read.
 */
export const pigeonStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (typeof indexedDB === 'undefined') {
      try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(name) : null;
      } catch {
        return null;
      }
    }

    try {
      const idbVal = await idbGet(name);
      if (idbVal !== null) return idbVal;

      // Migrate legacy localStorage data if present
      if (typeof localStorage !== 'undefined') {
        const lsVal = localStorage.getItem(name);
        if (lsVal !== null) {
          await idbSet(name, lsVal);
          localStorage.removeItem(name);
          return lsVal;
        }
      }
      return null;
    } catch {
      try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(name) : null;
      } catch {
        return null;
      }
    }
  },

  setItem: async (name: string, value: string): Promise<void> => {
    if (typeof indexedDB === 'undefined') {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(name, value);
      } catch (err) {
        console.warn('[Storage] Failed to persist state to localStorage:', err);
      }
      return;
    }

    try {
      await idbSet(name, value);
    } catch (err) {
      console.warn('[Storage] Failed to persist state to IndexedDB:', err);
    }
  },

  removeItem: async (name: string): Promise<void> => {
    if (typeof indexedDB !== 'undefined') {
      try {
        await idbRemove(name);
      } catch {
        // ignore
      }
    }
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(name);
    } catch {
      // ignore
    }
  },
};
