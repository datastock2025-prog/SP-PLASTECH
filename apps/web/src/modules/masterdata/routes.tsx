import React from 'react';

import type { RouteObject } from '../../shared/types/route';
import {
  persistMachine,
  removeMachine,
  persistBom,
  removeBom,
  persistItem,
  removeItem,
} from './api/masterDataMutations';

export const MasterDataViews = React.lazy(() =>
  import('./screens/MasterDataViews').then((m) => ({ default: m.MasterDataViews }))
);

// Real persistence sinks (previously no-ops). These route-level handlers POST /
// PATCH the live master-data API so standalone `/masterdata/*` mounts persist
// to PostgreSQL instead of silently dropping the mutation.
const handleCreateMachine = (machine: any) => {
  persistMachine(machine).catch((e) => console.debug('[masterDataRoutes] createMachine:', e));
};
const handleUpdateMachine = (machine: any) => {
  persistMachine(machine).catch((e) => console.debug('[masterDataRoutes] updateMachine:', e));
};
const handleDeleteMachine = (id: string) => {
  removeMachine(id).catch((e) => console.debug('[masterDataRoutes] deleteMachine:', e));
};
const handleCreateBom = (bom: any) => {
  persistBom(bom).catch((e) => console.debug('[masterDataRoutes] createBom:', e));
};
const handleUpdateBom = (bom: any) => {
  persistBom(bom).catch((e) => console.debug('[masterDataRoutes] updateBom:', e));
};
const handleDeleteBom = (id: string) => {
  removeBom(id).catch((e) => console.debug('[masterDataRoutes] deleteBom:', e));
};
const handleCreateItem = (item: any) => {
  persistItem(item).catch((e) => console.debug('[masterDataRoutes] createItem:', e));
};
const handleUpdateItem = (item: any) => {
  persistItem(item).catch((e) => console.debug('[masterDataRoutes] updateItem:', e));
};
const handleDeleteItem = (code: string) => {
  removeItem(code).catch((e) => console.debug('[masterDataRoutes] deleteItem:', e));
};

export const masterDataRoutes: RouteObject[] = [
  {
    path: '/masterdata/*',
    element: React.createElement(MasterDataViews, {
      view: 'items',
      items: [],
      boms: [],
      machines: [],
      onNavigate: () => {},
      onUpdateItem: handleUpdateItem,
      onDeleteItem: handleDeleteItem,
      onCreateItem: handleCreateItem,
      onUpdateBom: handleUpdateBom,
      onDeleteBom: handleDeleteBom,
      onCreateBom: handleCreateBom,
      onUpdateMachine: handleUpdateMachine,
      onDeleteMachine: handleDeleteMachine,
      onCreateMachine: handleCreateMachine,
      openDrawer: () => {},
      closeDrawer: () => {},
      openConfirm: () => {},
      showToast: () => {},
    }),
  },
];
