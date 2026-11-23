import React, { useEffect, useState } from 'react';
import { reloadToLatestVersion } from '../shared/utils/versionCheck';

/**
 * §1H Layer 3 (P2) — graceful update notification.
 *
 * Listens for `app:new-version-available` (dispatched by versionCheck.ts when the
 * server's build id diverges from this tab's baked-in __APP_BUILD_ID__) and offers
 * a manual refresh. It NEVER auto-reloads: a tab with unsaved work must not lose it.
 *
 * Dirty-tab guard: any screen with unsaved edits sets `sessionStorage['sp_tab_dirty']`
 * to '1' (and clears it on save). While set, the banner shows a warning instead of
 * the refresh action, so the user saves first.
 */
const DIRTY_KEY = 'sp_tab_dirty';

export const AppUpdateBanner: React.FC = () => {
  const [stale, setStale] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const onNewVersion = () => {
      let isDirty = false;
      try {
        isDirty = sessionStorage.getItem(DIRTY_KEY) === '1';
      } catch {
        /* ignore */
      }
      setDirty(isDirty);
      setStale(true);
    };
    window.addEventListener('app:new-version-available', onNewVersion);
    return () => window.removeEventListener('app:new-version-available', onNewVersion);
  }, []);

  if (!stale) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 max-w-sm rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"
    >
      {dirty ? (
        <span>
          A new version is available. Save your unsaved changes before refreshing.
        </span>
      ) : (
        <span>
          A new version is available.{' '}
          <button
            type="button"
            className="underline font-semibold hover:text-slate-200"
            onClick={reloadToLatestVersion}
          >
            Refresh
          </button>
        </span>
      )}
    </div>
  );
};

export default AppUpdateBanner;
