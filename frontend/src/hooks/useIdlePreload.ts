import { useEffect } from 'react';
import { AuthUser } from '../types';

export function useIdlePreload(currentUser: AuthUser | null): void {
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;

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
        setTimeout(() => {
          if (!cancelled) loader().catch(() => {});
        }, index * 700);
      });
    }, 3500);

    return () => {
      cancelled = true;
      clearTimeout(idleTimer);
    };
  }, [currentUser]);
}

