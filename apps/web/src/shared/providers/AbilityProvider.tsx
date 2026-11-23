import React, { createContext, useContext, useMemo } from 'react';
import { createMongoAbility, MongoAbility, RawRuleOf } from '@casl/ability';
import { AbilityProvider as CaslAbilityProvider, useAbility, Can } from '@casl/react';
import type { ErpAction, ErpSubjectCode, PermissionCatalog } from '../contracts/permissions';
import { assertSubjectCode } from '../contracts/permissions';

export type AppAbility = MongoAbility<[ErpAction, ErpSubjectCode | 'all' | (string & {})]>;

const defaultAbility = createMongoAbility<AppAbility>([]);

/**
 * Shared CASL ability context. Holds the ability AND the (optional) permission
 * catalog. The catalog is injected by the identity module's `AbilityProvider`
 * so this shared layer never imports a domain module (layering rule).
 */
export interface AbilityContextValue {
  ability: AppAbility;
  catalog?: PermissionCatalog;
}

export const AbilityContext = createContext<AbilityContextValue>({
  ability: defaultAbility,
});

export function AbilityProvider({
  rules,
  catalog,
  children,
}: {
  rules?: RawRuleOf<AppAbility>[];
  catalog?: PermissionCatalog;
  children: React.ReactNode;
}) {
  const value = useMemo<AbilityContextValue>(() => {
    return { ability: createMongoAbility<AppAbility>(rules || []), catalog };
  }, [rules, catalog]);

  return (
    <CaslAbilityProvider value={value.ability as any}>
      <AbilityContext.Provider value={value}>
        {children}
      </AbilityContext.Provider>
    </CaslAbilityProvider>
  );
}

export function useCan() {
  const { ability, catalog } = useContext(AbilityContext);
  return (action: string, subject: string, field?: string) => {
    // Dev-only: catch a typo'd subject code here instead of a silent 403 in prod.
    assertSubjectCode(subject, catalog);
    return ability.can(action as any, subject as any, field);
  };
}

export { Can, useAbility };
