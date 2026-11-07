import React, { useState } from 'react';
import { Sidebar, Topbar, Drawer, ConfirmModal } from '../core';
import {
  CookieConsentModal,
  MfaVerificationModal,
  SessionTimeoutModal,
} from '../security';
import { AuthUser } from '../types';
import { useDashboardKpis } from '../hooks/useDashboard';
import { useUI } from '../shared/context/UIContext';

export interface AppLayoutProps {
  currentUser: AuthUser;
  currentView: string;
  onNavigate: (view: string, param?: any, isNavTraversing?: boolean) => void;
  openArchitectureGuide?: () => void;
  onSwitchUser?: () => void;
  onLogout?: () => void;
  onPlantChange?: (plantId: string, plantName: string) => void;
  onRoleChange?: (roleId: string) => void;
  breadcrumbs?: string[];
  canGoBack?: boolean;
  canGoForward?: boolean;
  onGoBack?: () => void;
  onGoForward?: () => void;
  navHistory?: any[];
  historyIndex?: number;
  onJumpToHistoryIndex?: (index: number) => void;
  drawerState?: {
    isOpen: boolean;
    title: string;
    content: React.ReactNode;
    footer?: React.ReactNode;
  };
  closeDrawer?: () => void;
  confirmState?: {
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  };
  closeConfirm?: () => void;
  toastMsg?: string | null;
  showToast?: (msg: string) => void;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  currentUser,
  currentView,
  onNavigate,
  openArchitectureGuide,
  onSwitchUser,
  onLogout,
  onPlantChange,
  onRoleChange,
  breadcrumbs = [],
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  navHistory = [],
  historyIndex = 0,
  onJumpToHistoryIndex,
  drawerState,
  closeDrawer,
  confirmState,
  closeConfirm,
  toastMsg,
  showToast,
  children,
}) => {
  const ui = useUI();
  const effectiveDrawerState = drawerState ?? ui.drawerState;
  const effectiveCloseDrawer = closeDrawer ?? ui.closeDrawer;
  const effectiveConfirmState = confirmState ?? ui.confirmState;
  const effectiveCloseConfirm = closeConfirm ?? ui.closeConfirm;
  const effectiveToastMsg = toastMsg !== undefined ? toastMsg : ui.toastMsg;
  const effectiveShowToast = showToast ?? ui.showToast;

  // Local layout chrome state: toggles and search do NOT trigger page view re-renders
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(true);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Fetch telemetry KPIs directly via TanStack Query for badge indicators (deduplicated SSOT)
  const { data: dashboardKpis } = useDashboardKpis(undefined, { enabled: !!currentUser });
  const activeWOCount = dashboardKpis?.activeWorkOrders ?? 0;
  const lowStockCount = dashboardKpis?.lowStockItemsCount ?? 0;
  const openPOCount = 0;

  return (
    <div className="flex flex-col h-screen w-full max-w-full overflow-hidden bg-[var(--paper)] text-[var(--text)] font-['Plus_Jakarta_Sans'] transition-colors duration-200">
      {/* Topbar: Fixed at top, full width */}
      <Topbar
        breadcrumbs={breadcrumbs}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        currentView={currentView}
        onNavigate={onNavigate}
        openArchitectureGuide={openArchitectureGuide || (() => onNavigate('architectureGuide'))}
        currentUser={currentUser}
        onLogout={onLogout}
        onSwitchUser={onSwitchUser}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onGoBack={onGoBack}
        onGoForward={onGoForward}
        navHistory={navHistory}
        historyIndex={historyIndex}
        onJumpToHistoryIndex={onJumpToHistoryIndex}
        onToggleSidebar={() => {
          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setIsMobileSidebarOpen((prev) => !prev);
          } else {
            setIsSidebarCollapsed((prev) => !prev);
          }
        }}
        onPlantChange={onPlantChange}
        onRoleChange={onRoleChange}
        showToast={effectiveShowToast}
      />

      {/* Workspace Body: Sidebar on left + Content on right */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative w-full max-w-full">
        {/* Sidebar */}
        <Sidebar
          currentView={currentView}
          onNavigate={onNavigate}
          openArchitectureGuide={openArchitectureGuide || (() => onNavigate('architectureGuide'))}
          currentUser={currentUser}
          isOpenMobile={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
          activeWOCount={activeWOCount}
          lowStockCount={lowStockCount}
          openPOCount={openPOCount}
          showToast={effectiveShowToast}
        />

        {/* View Container */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 md:p-6 min-w-0 transition-all w-full max-w-full">
          {children}
        </main>
      </div>

      {/* Global Slide-Over Drawer Portal */}
      <Drawer
        isOpen={effectiveDrawerState.isOpen}
        title={effectiveDrawerState.title}
        onClose={effectiveCloseDrawer}
        footer={effectiveDrawerState.footer}
      >
        {effectiveDrawerState.content}
      </Drawer>

      {/* Global Confirmation Modal Portal */}
      <ConfirmModal
        isOpen={effectiveConfirmState.isOpen}
        title={effectiveConfirmState.title}
        message={effectiveConfirmState.message}
        onConfirm={effectiveConfirmState.onConfirm}
        onClose={effectiveCloseConfirm}
      />

      {/* Security Modals & GDPR Banners */}
      <SessionTimeoutModal />
      <MfaVerificationModal />
      <CookieConsentModal />

      {/* Toast Notification Banner */}
      {effectiveToastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#14213D] text-white px-4 py-2.5 rounded-lg shadow-xl text-xs font-semibold flex items-center gap-2.5 border border-white/10 animate-fade-in">
          <div className="w-2 h-2 rounded-full bg-[#0F8B8D]" />
          <span>{effectiveToastMsg}</span>
        </div>
      )}
    </div>
  );
};
