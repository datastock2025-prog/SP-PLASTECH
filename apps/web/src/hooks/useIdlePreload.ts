import { useEffect } from 'react';
import { AuthUser } from '../types';

export function useIdlePreload(currentUser: AuthUser | null): void {
  const isAuthenticated = !!currentUser?.id;

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    const subTimers: Array<ReturnType<typeof setTimeout>> = [];

    // Defer background chunk preloading until well after LCP (12s) so initial
    // route rendering never contends with secondary module chunk evaluation.
    const idleTimer = setTimeout(() => {
      if (cancelled) return;
      const idleLoaders = [
        () => import('../modules/finance/screens/FinanceViews'),
        () => import('../modules/masterdata/screens/MasterDataViews'),
        () => import('../modules/procurement/screens/ProcurementViews'),
        () => import('../modules/warehouse/screens/WarehouseViews'),
        () => import('../modules/sales/screens/SalesViews'),
        () => import('../modules/engineering/screens/EngineeringViews'),
      ];

      idleLoaders.forEach((loader, index) => {
        const t = setTimeout(() => {
          if (!cancelled) loader().catch(() => {});
        }, (index + 1) * 1200);
        subTimers.push(t);
      });
    }, 12000);

    return () => {
      cancelled = true;
      clearTimeout(idleTimer);
      subTimers.forEach((t) => clearTimeout(t));
    };
  }, [isAuthenticated]);
}

