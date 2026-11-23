import React from 'react';
import { AbilityProvider as SharedAbilityProvider } from '@/src/shared/providers/AbilityProvider';
import { usePermissionCatalog } from '../api/useIdentity';

/**
 * Identity-module ability provider: fetches the RBAC permission catalog and
 * injects it into the shared CASL ability context. The shared layer stays free
 * of any domain-module import (layering rule `shared-and-core-know-no-module`).
 */
export function AbilityProvider({
  rules,
  children,
}: {
  rules?: any[];
  children: React.ReactNode;
}) {
  const { data: catalog } = usePermissionCatalog();
  return (
    <SharedAbilityProvider rules={rules} catalog={catalog}>
      {children}
    </SharedAbilityProvider>
  );
}
