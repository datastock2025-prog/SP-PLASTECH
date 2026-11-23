/**
 * Runtime portability adapter (B1-005, B1-015).
 *
 * Core modules must not import `node:*` directly — that pins them to Node and
 * breaks the edge/Workers target. This module is the single place that touches
 * the Node built-ins, and it degrades gracefully to Web-platform equivalents
 * (or a safe no-op) when they are absent.
 *
 * - `randomUUID()`  → Web Crypto `crypto.randomUUID()` (Node ≥19, Workers, browsers).
 * - `sha256Hex()`   → Web Crypto `crypto.subtle.digest` (async, available everywhere).
 * - `AsyncLocalStorage` → Node's `node:async_hooks` when present; otherwise a
 *   minimal synchronous fallback that keeps the query-counter API working
 *   (single-request scope) without the Node dependency.
 */

// ---------------------------------------------------------------------------
// randomUUID — Web Crypto first, Node fallback.
// ---------------------------------------------------------------------------
export function randomUUID(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Last-resort RFC-4122 v4 from Math.random (non-cryptographic; only reached
  // on runtimes with no Web Crypto at all).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ---------------------------------------------------------------------------
// sha256Hex — Web Crypto `subtle.digest` (async, universal).
// ---------------------------------------------------------------------------
export async function sha256Hex(input: string): Promise<string> {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && c.subtle) {
    const bytes = new TextEncoder().encode(input);
    const digest = await c.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // No Web Crypto: fall back to a deterministic non-cryptographic hash so the
  // caller still gets a stable key (never used for security decisions).
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------------------
// AsyncLocalStorage — Node when available, else a synchronous shim.
// ---------------------------------------------------------------------------
interface AsyncStore<T> {
  run<R>(store: T, fn: () => R): R;
  getStore(): T | undefined;
}

class SyncFallbackStore<T> implements AsyncStore<T> {
  private current: T | undefined;
  run<R>(store: T, fn: () => R): R {
    const prev = this.current;
    this.current = store;
    try {
      return fn();
    } finally {
      this.current = prev;
    }
  }
  getStore(): T | undefined {
    return this.current;
  }
}

type AsyncLocalStorageCtor = new <T>() => AsyncStore<T>;

let AsyncLocalStorageImpl: AsyncLocalStorageCtor = SyncFallbackStore as unknown as AsyncLocalStorageCtor;

// Resolve Node's implementation lazily without a static `node:` import, so the
// bundler does not hard-link the module on edge targets.
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = (await import('node:async_hooks')) as { AsyncLocalStorage: AsyncLocalStorageCtor };
  if (mod?.AsyncLocalStorage) AsyncLocalStorageImpl = mod.AsyncLocalStorage;
} catch {
  // Edge/Workers: keep the synchronous fallback.
}

export function createAsyncLocalStorage<T>(): AsyncStore<T> {
  return new AsyncLocalStorageImpl<T>();
}
