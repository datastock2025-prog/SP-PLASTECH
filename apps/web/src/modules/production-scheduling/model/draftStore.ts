// ============================================================================
// PRODUCTION SCHEDULING CONTROL TOWER — offline draft store
// apps/web/src/modules/production-scheduling/model/draftStore.ts
//
// §1I Rule #22 — Offline-First Draft Persistence. The Report Issue wizard
// writes its in-progress draft to IndexedDB so a dropped connection, a phone
// call, or a browser kill never loses the operator's work. On reconnect the
// queued draft is replayed with its ORIGINAL Idempotency-Key (§1P.5), so a
// replay can never double-create.
//
// Storage is IndexedDB (not localStorage) because:
//   - it is async (never blocks the main thread on a cheap Android),
//   - it survives larger payloads (a photo blob),
//   - §1G Rule #19 — it is a Web-Standard API, available on every host.
// ============================================================================
import type { IssueInput } from '../api/pscApi';

const DB_NAME = 'psc-control-tower';
const DB_VERSION = 1;
const STORE = 'issue-drafts';

export interface IssueDraft {
  /** Stable local id (also the IndexedDB key). */
  localId: string;
  /** Stable idempotency key — generated once, reused on every retry (§1P.5). */
  idempotencyKey: string;
  /** The issue payload as the operator filled it. */
  input: IssueInput;
  /** ISO timestamp the draft was created. */
  createdAt: string;
  /** 'draft' = still being edited; 'queued' = ready to sync; 'synced' = done. */
  state: 'draft' | 'queued' | 'synced';
  /** Last sync error, if any. */
  error?: string | null;
}

// ---------------------------------------------------------------------------
// IndexedDB plumbing — tiny promise wrapper, no dependency
// ---------------------------------------------------------------------------
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'localId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export const draftStore = {
  /** Persist (create or update) a draft. */
  async put(draft: IssueDraft): Promise<void> {
    try {
      await withStore('readwrite', (s) => s.put(draft));
    } catch (e) {
      // Never let a storage failure break the wizard — the in-memory state
      // still holds the draft for this session.
      console.debug('[draftStore.put] storage notice:', e);
    }
  },

  /** Read one draft by local id. */
  async get(localId: string): Promise<IssueDraft | undefined> {
    try {
      return await withStore<IssueDraft | undefined>('readonly', (s) => s.get(localId));
    } catch {
      return undefined;
    }
  },

  /** All drafts, newest first. */
  async all(): Promise<IssueDraft[]> {
    try {
      const rows = await withStore<IssueDraft[]>('readonly', (s) => s.getAll());
      return (rows ?? []).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    } catch {
      return [];
    }
  },

  /** Drafts waiting to sync (state === 'queued'). */
  async queued(): Promise<IssueDraft[]> {
    const rows = await this.all();
    return rows.filter((d) => d.state === 'queued');
  },

  /** Remove a draft (after a successful sync). */
  async remove(localId: string): Promise<void> {
    try {
      await withStore('readwrite', (s) => s.delete(localId));
    } catch (e) {
      console.debug('[draftStore.remove] storage notice:', e);
    }
  },

  /** Count of drafts still queued (drives the PendingSyncChip badge). */
  async queuedCount(): Promise<number> {
    return (await this.queued()).length;
  },
};
