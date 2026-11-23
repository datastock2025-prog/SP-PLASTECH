// ============================================================================
// EngineeringRouteContent — Row 11 strangler, Step 1
// ----------------------------------------------------------------------------
// Mounts the Engineering module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Engineering screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { EngineeringViews } from './routes';

// Engineering view ids (mirrors the view branches in EngineeringViews.tsx).
const ENGINEERING_VIEWS = new Set<string>([
  'bomDash',
  'engineeringDash',
  'bomList',
  'bomBuilder',
  'bomTree',
  'recipeFormula',
  'ecrList',
  'ecoList',
  'bomCompare',
  'bomVersions',
  'routingList',
  'whereUsed',
]);

const ROUTE_PATH = '/engineering';

export interface EngineeringRouteContentProps {
  view: string;
  params?: Record<string, any>;
}

export const EngineeringRouteContent: React.FC<EngineeringRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: ENGINEERING_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <EngineeringViews
        view={v}
        items={[]}
        boms={[]}
        selectedId={p?.id}
        onNavigate={onNavigate}
        onUpdateBom={() => {}}
        onDeleteBom={() => {}}
        onCreateBom={() => {}}
        openDrawer={() => {}}
        closeDrawer={() => {}}
        openConfirm={() => {}}
        showToast={() => {}}
      />
    ),
  });
