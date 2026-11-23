/**
 * §1H Layer 3 (P2) — Live open-tab recovery + graceful update notification.
 *
 * Two responsibilities:
 *  (a) Loop-safe chunk recovery: a stale lazy chunk 404 after a deploy triggers
 *      ONE guarded reload (never an infinite reload loop on a broken deploy).
 *  (b) Version polling: compare the tab's baked-in __APP_BUILD_ID__ against the
 *      server's /api/health/version; on mismatch, emit `app:new-version-available`
 *      so the UI can offer a refresh (never auto-reload a tab with unsaved work).
 *
 * Replaces the previous HTML-scrape heuristic, which broke once Layer 1 renamed
 * the entry chunk to `app-[hash].js` (it matched `index-*.js`).
 */

const RELOAD_KEY = 'sp_chunk_reload_at';
const RELOAD_GUARD_MS = 10_000;

let checkIntervalTimer: ReturnType<typeof setInterval> | null = null;

/**
 * (a) Loop-safe recovery for stale lazy chunks. Vite fires `vite:preloadError`
 * when a dynamic import 404s (the old hashed file is gone after a deploy).
 * We reload once; the sessionStorage timestamp prevents a reload storm if the
 * deploy is genuinely broken.
 */
export function installChunkRecovery(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    } catch {
      /* sessionStorage unavailable — fall through to reload */
    }
    if (Date.now() - last > RELOAD_GUARD_MS) {
      try {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
      window.location.reload();
    }
  });
}

/** The build id baked into THIS tab at build time (see vite.config.ts `define`). */
function currentBuildId(): string | null {
  try {
    return typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : null;
  } catch {
    return null;
  }
}

/** Ask the server which build is live right now. */
async function fetchServerBuildId(): Promise<string | null> {
  try {
    const res = await fetch('/api/health/version', { cache: 'no-store' });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.data?.buildId ?? body?.buildId ?? null;
  } catch {
    return null;
  }
}

/**
 * (b) Poll for a new deploy on tab focus + every `intervalMs`. Emits
 * `app:new-version-available` on mismatch. Returns a cleanup function.
 */
export async function initVersionCheck(intervalMs: number = 5 * 60 * 1000): Promise<() => void> {
  if (typeof window === 'undefined') return () => {};

  const initialBuildId = currentBuildId();

  const checkForUpdate = async () => {
    if (document.hidden) return; // don't poll a backgrounded tab
    const latest = await fetchServerBuildId();
    if (initialBuildId && latest && latest !== initialBuildId) {
      window.dispatchEvent(
        new CustomEvent('app:new-version-available', {
          detail: { currentVersion: initialBuildId, latestVersion: latest },
        })
      );
    }
  };

  checkIntervalTimer = setInterval(checkForUpdate, intervalMs);

  const onVisibilityChange = () => {
    if (!document.hidden) checkForUpdate();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    if (checkIntervalTimer) clearInterval(checkIntervalTimer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

export function reloadToLatestVersion(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
  window.location.reload();
}
