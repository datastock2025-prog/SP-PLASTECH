import { useEffect, useState } from 'react';
import { getModuleChunkLoader, getModuleExportName, primeModuleComponent } from '../routes/moduleChunks';

// Module-level cache of already-resolved chunks. Once a chunk has loaded it
// stays loaded for the lifetime of the page, so subsequent view switches (and
// the boot gate) resolve synchronously without a network round-trip.
const resolvedChunks = new Set<string>();

/**
 * Resolves the lazy-loaded chunk for the given view and reports whether it is
 * ready to render synchronously.
 *
 * Why: `React.lazy` in ViewRouter suspends on a cold refresh until the module
 * chunk downloads. If the boot gate releases before that chunk is in memory,
 * the app shell paints with the Suspense fallback and then the module paints
 * once the chunk arrives — the "two screens" flash. Holding the boot gate on
 * this flag makes the shell paint only when the active module can render
 * immediately, so a refresh transitions straight to the final screen.
 *
 * @param view  The active `currentView` (may be null before navigation settles).
 * @returns `true` when the active view's chunk is loaded (or the view has no
 *          code-split chunk and therefore needs no waiting).
 */
export function useModulePreload(view: string | null | undefined): boolean {
  // Track WHICH view the `ready` flag describes, not just the boolean. The
  // boot gate calls this with `view = null` while the session probe is in
  // flight, then with the real view once the user is known. A plain
  // `useState(() => ...)` initializer only runs on MOUNT, so it captured the
  // `null`-view answer (`true`) and kept returning it for the first render
  // after `view` became `'itemList'` — releasing the gate one render early and
  // painting the shell with the un-primed module (the residual APP_SHELL ->
  // ITEM_MASTER flash). Keying the state on the view makes the stale answer
  // impossible: a `ready` value only counts for the view it was computed for.
  const [state, setState] = useState<{ view: string | null | undefined; ready: boolean }>(() => ({
    view,
    ready: isViewReady(view),
  }));

  useEffect(() => {
    if (!view) {
      setState({ view, ready: true });
      return;
    }
    const loader = getModuleChunkLoader(view);
    if (!loader) {
      setState({ view, ready: true });
      return;
    }
    if (resolvedChunks.has(view)) {
      setState({ view, ready: true });
      return;
    }

    let cancelled = false;
    setState({ view, ready: false });

    // Prime the RESOLVED component (not just the chunk) so that when the gate
    // releases, `getModuleComponent` returns the real component synchronously
    // on the very first commit — no Suspense fallback, no shell flash.
    const exportName = getModuleExportName(view);
    const load = exportName
      ? primeModuleComponent(view, exportName) ?? loader()
      : loader();

    load
      .then(() => {
        resolvedChunks.add(view);
        if (!cancelled) setState({ view, ready: true });
      })
      .catch(() => {
        // On failure, release the gate so the ErrorBoundary / Suspense can
        // surface the error instead of hanging on a blank screen forever.
        if (!cancelled) setState({ view, ready: true });
      });

    return () => {
      cancelled = true;
    };
  }, [view]);

  // Only trust the stored answer when it was computed for the CURRENT view.
  // Otherwise fall back to a synchronous check (which is correct for the
  // already-resolved / no-chunk cases and conservatively `false` while a
  // chunk is still loading).
  return state.view === view ? state.ready : isViewReady(view);
}

/** Synchronous readiness check for a view (no chunk, or already resolved). */
function isViewReady(view: string | null | undefined): boolean {
  if (!view) return true;
  const loader = getModuleChunkLoader(view);
  if (!loader) return true; // synchronous view — nothing to wait for
  return resolvedChunks.has(view);
}

export default useModulePreload;
