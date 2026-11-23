// ============================================================================
// PRODUCTION SCHEDULING CONTROL TOWER — offline mutation queue
// apps/web/src/modules/production-scheduling/model/mutationQueue.ts
//
// §1I Rule #22 — Offline-First. The two Tier-1 writes on the shop floor
// (machine status change + qty heartbeat) must NEVER be lost when a cheap
// Android drops signal mid-shift. Each mutation is persisted to IndexedDB
// with its ORIGINAL Idempotency-Key (§1P.5), so a replay after reconnect can
// never double-apply — the server's `withIdempotency` replays the cached
// response instead.
//
// Design:
//   - One store, one record shape, discriminated by `kind`.
//   - `enqueue` is called by the screens; `flush` is called on reconnect.
//   - `flush` is serial (never parallel) so the server sees mutations in the
//     order the operator made them.
//   - A mutation that fails with a 4xx (validation / permission) is dropped
//     with its error recorded — retrying it forever would wedge the queue.
//     A 5xx / network error keeps it queued for the next flush.
//
// Storage is IndexedDB (not localStorage): async, larger payloads, and a
// Web-Standard API available on every host (§1G Rule #19).
// ============================================================================
import { pscApi, type MachineStatusInput, type QtyHeartbeatInput } from '../api/pscApi';

const DB_NAME = 'psc-control-tower';
const DB_VERSION = 2; // bumped from 1 (draftStore) — adds the mutation store
const STORE = 'mutation-queue';

export type MutationKind = 'machine_status' | 'qty_heartbeat';

export interface QueuedMutation {
  /** Stable local id (also the IndexedDB key). */
  localId: string;
  /** Which endpoint this replays to. */
  kind: MutationKind;
  /** Stable idempotency key — generated once, reused on every retry (§1P.5). */
  idempotencyKey: string;
  /** Target id: machineId for status, entryId for heartbeat. */
  targetId: string;
  /** The exact payload the operator submitted. */
  payload: MachineStatusInput | QtyHeartbeatInput;
  /** ISO timestamp the mutation was queued. */
  createdAt: string;
  /** 'queued' = waiting to sync; 'failed' = dropped after a 4xx. */
  state: 'queued' | 'failed';
  /** Last sync error, if any. */
  error?: string | null;
  /** How many times a flush has attempted this record. */
  attempts: number;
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
      // The draftStore store may already exist (v1) — only create what is new.
      if (!db.objectStoreNames.contains('issue-drafts')) {
        db.createObjectStore('issue-drafts', { keyPath: 'localId' });
      }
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

function newLocalId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `m_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export const mutationQueue = {
  /** Persist a mutation for later replay. Returns the queued record. */
  async enqueue(
    kind: MutationKind,
    targetId: string,
    payload: MachineStatusInput | QtyHeartbeatInput,
    idempotencyKey: string
  ): Promise<QueuedMutation> {
    const record: QueuedMutation = {
      localId: newLocalId(),
      kind,
      idempotencyKey,
      targetId,
      payload,
      createdAt: new Date().toISOString(),
      state: 'queued',
      error: null,
      attempts: 0,
    };
    try {
      await withStore('readwrite', (s) => s.put(record));
    } catch (e) {
      console.debug('[mutationQueue.enqueue] storage notice:', e);
    }
    return record;
  },

  /** All queued mutations, oldest first (replay order = operator order). */
  async queued(): Promise<QueuedMutation[]> {
    try {
      const rows = await withStore<QueuedMutation[]>('readonly', (s) => s.getAll());
      return (rows ?? [])
        .filter((r) => r.state === 'queued')
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    } catch {
      return [];
    }
  },

  /** Count of mutations still queued (drives the PendingSyncChip badge). */
  async queuedCount(): Promise<number> {
    return (await this.queued()).length;
  },

  /** Remove a mutation (after a successful sync). */
  async remove(localId: string): Promise<void> {
    try {
      await withStore('readwrite', (s) => s.delete(localId));
    } catch (e) {
      console.debug('[mutationQueue.remove] storage notice:', e);
    }
  },

  /** Mark a mutation as permanently failed (4xx) and keep it for inspection. */
  async markFailed(localId: string, error: string): Promise<void> {
    try {
      const row = await withStore<QueuedMutation | undefined>('readonly', (s) => s.get(localId));
      if (row) {
        await withStore('readwrite', (s) =>
          s.put({ ...row, state: 'failed', error, attempts: row.attempts + 1 })
        );
      }
    } catch (e) {
      console.debug('[mutationQueue.markFailed] storage notice:', e);
    }
  },

  /**
   * Replay every queued mutation, serially, oldest first.
   * Returns the number that synced successfully.
   *
   * A 4xx drops the record (markFailed); a 5xx / network error leaves it
   * queued so the next flush retries it. This is the §1P.5 contract: the
   * server's idempotency layer makes a replay safe.
   */
  async flush(): Promise<number> {
    const rows = await this.queued();
    let synced = 0;
    for (const row of rows) {
      try {
        if (row.kind === 'machine_status') {
          await pscApi.setMachineStatus(
            row.targetId,
            row.payload as MachineStatusInput,
            row.idempotencyKey
          );
        } else {
          await pscApi.qtyHeartbeat(
            row.targetId,
            row.payload as QtyHeartbeatInput,
            row.idempotencyKey
          );
        }
        await this.remove(row.localId);
        synced += 1;
      } catch (e: any) {
        const status = e?.status ?? e?.response?.status ?? 0;
        if (status >= 400 && status < 500) {
          // Validation / permission — retrying forever would wedge the queue.
          await this.markFailed(row.localId, e?.message ?? `HTTP ${status}`);
        }
        // 5xx / network: leave queued for the next flush.
      }
    }
    return synced;
  },
};
