import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  buildPaginatedItemsKey,
  fetchItemsWorkspacePage,
  fetchCustomersList,
  DEFAULT_ITEM_PAGE_SIZE,
  DEFAULT_ITEM_SORT_FIELD,
  DEFAULT_ITEM_SORT_ORDER,
} from '../modules/masterdata/api/useMasterData';
import { queryKeys } from '../shared/queryKeys';
import type { AuthUser } from '../types';

const MASTERDATA_VIEWS = new Set(['itemList', 'itemDetail', 'machineList', 'items']);
const CUSTOMER_VIEWS = new Set(['customerList', 'customers']);

function isSuperAdminUser(user: AuthUser | null | undefined): boolean {
  if (!user) return true;
  return (
    user.roleType === 'admin' ||
    (user.role || '').toLowerCase().includes('admin') ||
    (user.role || '').toLowerCase().includes('director')
  );
}

export function useModuleDataPrefetch(
  view: string | null | undefined,
  currentUser?: AuthUser | null,
): boolean {
  const queryClient = useQueryClient();
  const isMasterDataView = !!view && MASTERDATA_VIEWS.has(view);
  const isCustomerView = !!view && CUSTOMER_VIEWS.has(view);
  const [timedOut, setTimedOut] = useState(false);

  const params = {
    page: 1,
    limit: DEFAULT_ITEM_PAGE_SIZE,
    search: '',
    category: '',
    itemType: '',
    status: '',
    approval: '',
    plant: '',
    excludeRejected: !isSuperAdminUser(currentUser),
    sortBy: DEFAULT_ITEM_SORT_FIELD,
    sortOrder: DEFAULT_ITEM_SORT_ORDER,
  };

  const query = useQuery({
    queryKey: buildPaginatedItemsKey(params),
    queryFn: () => fetchItemsWorkspacePage(queryClient, params),
    enabled: isMasterDataView,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });

  const customerQuery = useQuery({
    queryKey: queryKeys.sales.customers(),
    queryFn: fetchCustomersList,
    enabled: isCustomerView,
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    setTimedOut(false);
    if (!isMasterDataView && !isCustomerView) return;
    // Safety release so a slow database/network call never holds the screen blank for minutes.
    const timer = setTimeout(() => setTimedOut(true), 1200);
    return () => clearTimeout(timer);
  }, [view, isMasterDataView, isCustomerView]);

  if (timedOut) return true;

  if (isMasterDataView) {
    return query.isSuccess || query.isError;
  }

  if (isCustomerView) {
    return customerQuery.isSuccess || customerQuery.isError;
  }

  return true;
}

export default useModuleDataPrefetch;
