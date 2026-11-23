// ============================================================================
// MASTER DATA ROUTE CONTENT — Row 11 strangler, Step 1 (per-module).
// ============================================================================
// Mounts the Master Data module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Master Data screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { MasterDataViews } from './screens/MasterDataViews';
import {
  persistMachine,
  removeMachine,
  persistBom,
  removeBom,
  persistItem,
  removeItem,
} from './api/masterDataMutations';

export interface MasterDataRouteContentProps {
  /** The view to render (e.g. 'itemList', 'itemDetail', 'machineList', 'items'). */
  view: string;
  /** Route params (e.g. { code, id }) forwarded to the screen. */
  params?: Record<string, any>;
}

/**
 * Views owned by the Master Data module. MUST stay in sync with the module's
 * screen dispatcher. `bomList` / `bomDetail` belong to Engineering, NOT Master
 * Data, so they are intentionally excluded.
 */
const MASTERDATA_VIEWS = new Set<string>(['itemList', 'itemDetail', 'machineList', 'items']);

const ROUTE_PATH = '/masterdata';

const log = (op: string) => (e: unknown) => console.debug(`[masterdata] ${op}:`, e);

export const MasterDataRouteContent: React.FC<MasterDataRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: MASTERDATA_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate, currentUser) => (
      <MasterDataViews
        view={v}
        items={[]}
        boms={[]}
        machines={[]}
        currentUser={currentUser}
        selectedCode={p?.code}
        selectedId={p?.id}
        onNavigate={onNavigate}
        onUpdateItem={(item) => void persistItem(item).catch(log('updateItem'))}
        onDeleteItem={(code) => void removeItem(code).catch(log('deleteItem'))}
        onCreateItem={(item) => void persistItem(item).catch(log('createItem'))}
        onUpdateBom={(bom) => void persistBom(bom).catch(log('updateBom'))}
        onDeleteBom={(id) => void removeBom(id).catch(log('deleteBom'))}
        onCreateBom={(bom) => void persistBom(bom).catch(log('createBom'))}
        onUpdateMachine={(m) => void persistMachine(m).catch(log('updateMachine'))}
        onDeleteMachine={(id) => void removeMachine(id).catch(log('deleteMachine'))}
        onCreateMachine={(m) => void persistMachine(m).catch(log('createMachine'))}
        openDrawer={() => {}}
        closeDrawer={() => {}}
        openConfirm={() => {}}
        showToast={() => {}}
      />
    ),
  });
