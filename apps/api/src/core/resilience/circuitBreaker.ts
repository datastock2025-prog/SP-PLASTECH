/**
 * §1V.4 / §1P.4 — Circuit Breaker (Tier 1 reliability primitive).
 *
 * Wraps a flaky outbound dependency (the GSP/IRP endpoint, a payment gateway, a
 * third-party API) so a failing remote cannot be hammered by the outbox retry
 * worker. When the dependency trips, calls fail FAST with a typed
 * `CircuitOpenError` instead of waiting on a socket timeout — the outbox then
 * backs off cleanly and the row stays `PENDING` for a later sweep.
 *
 * ── Why this lives in `core/` ────────────────────────────────────────────────
 * It is a pure, dependency-free primitive (Web-Standard only: `Date.now`,
 * `setTimeout`). Zero `node:*` imports, zero `process.env`, zero vendor SDKs, so
 * it runs unchanged on Node, Bun, Deno, and Cloudflare Workers (§1Q.3, §1V.6).
 *
 * ── State machine ────────────────────────────────────────────────────────────
 *   CLOSED    → normal. Consecutive failures are counted; at `failureThreshold`
 *               the breaker trips to OPEN.
 *   OPEN      → fail fast. After `resetTimeoutMs` it moves to HALF_OPEN.
 *   HALF_OPEN → probe. A single trial call is allowed; success closes the
 *               breaker, failure re-opens it (and restarts the reset timer).
 *
 * The breaker is per-instance (one per dependency). Create one per remote
 * endpoint and share it across all callers of that endpoint.
 */

/** Thrown when a call is rejected because the breaker is OPEN. */
export class CircuitOpenError extends Error {
  constructor(
    public readonly breakerName: string,
    public readonly retryAfterMs: number,
  ) {
    super(
      `Circuit '${breakerName}' is OPEN — failing fast (retry in ~${Math.ceil(retryAfterMs / 1000)}s)`,
    );
    this.name = 'CircuitOpenError';
  }
}

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  /** Human-readable name (used in logs + the error message). */
  name: string;
  /** Consecutive failures that trip CLOSED → OPEN. Default 5. */
  failureThreshold?: number;
  /** How long OPEN stays open before a HALF_OPEN probe. Default 30s. */
  resetTimeoutMs?: number;
  /** Injectable clock (tests). Defaults to `Date.now`. */
  now?: () => number;
}

export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitState;
  failures: number;
  /** Epoch ms when the breaker last tripped OPEN (0 if never). */
  openedAt: number;
}

/**
 * A single-dependency circuit breaker. Not a singleton — construct one per
 * remote endpoint and reuse it for every call to that endpoint.
 */
export class CircuitBreaker {
  private readonly name: string;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly now: () => number;

  private state: CircuitState = 'CLOSED';
  private failures = 0;
  private openedAt = 0;
  /** Guards HALF_OPEN so only ONE probe call is in flight at a time. */
  private probeInFlight = false;

  constructor(opts: CircuitBreakerOptions) {
    this.name = opts.name;
    this.failureThreshold = opts.failureThreshold ?? 5;
    this.resetTimeoutMs = opts.resetTimeoutMs ?? 30_000;
    this.now = opts.now ?? Date.now;
  }

  /** Current state, advancing OPEN → HALF_OPEN once the reset window elapses. */
  getState(): CircuitState {
    if (this.state === 'OPEN' && this.now() - this.openedAt >= this.resetTimeoutMs) {
      this.state = 'HALF_OPEN';
      this.probeInFlight = false;
    }
    return this.state;
  }

  /** A read-only snapshot for health endpoints / dashboards. */
  snapshot(): CircuitBreakerSnapshot {
    return {
      name: this.name,
      state: this.getState(),
      failures: this.failures,
      openedAt: this.openedAt,
    };
  }

  /** Manually reset to CLOSED (ops tooling / tests). */
  reset(): void {
    this.state = 'CLOSED';
    this.failures = 0;
    this.openedAt = 0;
    this.probeInFlight = false;
  }

  /**
   * Run `fn` through the breaker.
   *
   * - CLOSED: run it; a throw increments the failure count (tripping at the
   *   threshold), a success resets the count.
   * - OPEN: throw `CircuitOpenError` immediately (no call).
   * - HALF_OPEN: allow exactly one probe; success closes, failure re-opens.
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const state = this.getState();

    if (state === 'OPEN') {
      throw new CircuitOpenError(this.name, this.resetTimeoutMs - (this.now() - this.openedAt));
    }

    if (state === 'HALF_OPEN') {
      if (this.probeInFlight) {
        // Another probe is already testing the dependency — fail fast.
        throw new CircuitOpenError(this.name, this.resetTimeoutMs);
      }
      this.probeInFlight = true;
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure();
      throw err;
    } finally {
      this.probeInFlight = false;
    }
  }

  private onSuccess(): void {
    this.failures = 0;
    this.state = 'CLOSED';
    this.openedAt = 0;
  }

  private onFailure(): void {
    this.failures += 1;
    if (this.state === 'HALF_OPEN' || this.failures >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = this.now();
    }
  }
}

/**
 * Registry so a single breaker instance is shared per dependency name across
 * the process (e.g. one breaker for the IRP endpoint, one for the payment
 * gateway). `getBreaker('irp')` always returns the same instance.
 */
const registry = new Map<string, CircuitBreaker>();

export function getBreaker(name: string, opts?: Omit<CircuitBreakerOptions, 'name'>): CircuitBreaker {
  let breaker = registry.get(name);
  if (!breaker) {
    breaker = new CircuitBreaker({ name, ...opts });
    registry.set(name, breaker);
  }
  return breaker;
}

/** Snapshot every registered breaker (for a health/ops endpoint). */
export function allBreakerSnapshots(): CircuitBreakerSnapshot[] {
  return [...registry.values()].map((b) => b.snapshot());
}
