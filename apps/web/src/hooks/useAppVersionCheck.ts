import { useEffect } from 'react';
import { initVersionCheck } from '../shared/utils/versionCheck';

export function useAppVersionCheck(showToast?: (msg: string) => void): void {
  useEffect(() => {
    let cleanupVersionCheck: (() => void) | undefined;
    initVersionCheck().then((cleanup) => {
      cleanupVersionCheck = cleanup;
    });

    const handleNewVersion = () => {
      if (showToast) {
        showToast('A new version of SP-PLASTECH ERP is available. Refresh to update.');
      }
    };

    window.addEventListener('app:new-version-available', handleNewVersion);
    return () => {
      window.removeEventListener('app:new-version-available', handleNewVersion);
      cleanupVersionCheck?.();
    };
  }, [showToast]);
}

