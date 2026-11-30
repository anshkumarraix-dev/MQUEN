import { Comment } from '../core/types';
import { sanitizeStoredComment } from '../core/storage';

const DB_NAME = 'mquen_local_db';
const DB_VERSION = 1;
const STORE_NAME = 'comments';

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      return reject(new Error('IndexedDB is not supported in this environment.'));
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;

      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };

      db.onclose = () => {
        dbPromise = null;
      };

      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Failed to open IndexedDB database.'));
    };

    request.onblocked = () => {
      console.warn('IndexedDB database upgrade blocked by another active connection.');
    };
  });

  return dbPromise;
}

/**
 * Loads all comments from IndexedDB, validating schema integrity and recovering
 * interrupted `'running'` items back to `'queued'` while discarding unrecoverable corrupt rows.
 */
export async function getAllComments(): Promise<Comment[]> {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    let recoveredComments: Comment[] = [];

    request.onsuccess = () => {
      const rawRecords: unknown[] = Array.isArray(request.result) ? request.result : [];
      recoveredComments = [];

      for (const raw of rawRecords) {
        const { comment, modified } = sanitizeStoredComment(raw);
        if (!comment) {
          // Best-effort cleanup of corrupt row if it has a valid string primary key
          if (raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string') {
            store.delete((raw as { id: string }).id);
          }
          continue;
        }

        recoveredComments.push(comment);
        if (modified) {
          store.put(comment);
        }
      }

      recoveredComments.sort((a, b) => b.createdAt - a.createdAt);
    };

    transaction.oncomplete = () => resolve(recoveredComments);
    transaction.onerror = () => {
      reject(transaction.error || request.error || new Error('Failed to read comments from IndexedDB.'));
    };
    request.onerror = () => {
      reject(request.error || new Error('Failed to read comments from IndexedDB.'));
    };
  });
}

/**
 * Upserts a single comment into IndexedDB.
 */
export async function saveComment(comment: Comment): Promise<void> {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.put(comment);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => {
        const error = transaction.error || request.error;
        if (error && error.name === 'QuotaExceededError') {
          reject(new Error('IndexedDB storage quota exceeded. Please clear old comments.'));
        } else {
          reject(error || new Error('Failed to save comment to IndexedDB.'));
        }
      };
      request.onerror = (e) => {
        const error = request.error || (e.target as IDBRequest).error;
        if (error && error.name === 'QuotaExceededError') {
          reject(new Error('IndexedDB storage quota exceeded. Please clear old comments.'));
        } else {
          reject(error || new Error('Failed to save comment to IndexedDB.'));
        }
      };
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Upserts multiple comments in a single atomic transaction.
 */
export async function saveComments(comments: Comment[]): Promise<void> {
  if (comments.length === 0) return;
  const db = await openDB();

  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);

      for (const comment of comments) {
        store.put(comment);
      }

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => {
        const error = transaction.error;
        if (error && error.name === 'QuotaExceededError') {
          reject(new Error('IndexedDB storage quota exceeded.'));
        } else {
          reject(error || new Error('Failed to batch save comments.'));
        }
      };
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Deletes a single comment by id.
 */
export async function deleteComment(id: string): Promise<void> {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);

    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || request.error || new Error(`Failed to delete comment ${id}`));
    request.onerror = () => reject(request.error || new Error(`Failed to delete comment ${id}`));
  });
}

/**
 * Clears all comments from the database.
 */
export async function clearAllComments(): Promise<void> {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.clear();

    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || request.error || new Error('Failed to clear all comments.'));
    request.onerror = () => reject(request.error || new Error('Failed to clear all comments.'));
  });
}
