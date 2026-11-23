import React from 'react';
import { HomeView } from '../components/HomeView';
import { useDashboardKpis } from '../hooks/useDashboard';
import { AuthUser } from '../types';

export interface HomePageProps {
  onNavigate: (view: string, param?: any) => void;
  openArchitectureGuide?: () => void;
  currentUser?: AuthUser | null;
}

export const HomePage: React.FC<HomePageProps> = ({
  onNavigate,
  openArchitectureGuide,
  currentUser,
}) => {
  // Direct TanStack Query SSOT data fetching — zero prop drilling from App.tsx
  const { data: dashboardKpis } = useDashboardKpis(undefined, { enabled: !!currentUser });

  const activeWOCount = dashboardKpis?.activeWorkOrders ?? 0;
  const lowStockCount = dashboardKpis?.lowStockItemsCount ?? 0;
  const openPOCount = 0;

  return (
    <HomeView
      onNavigate={onNavigate}
      openArchitectureGuide={openArchitectureGuide}
      activeWOCount={activeWOCount}
      lowStockCount={lowStockCount}
      openPOCount={openPOCount}
      currentUser={currentUser}
    />
  );
};

export default HomePage;

