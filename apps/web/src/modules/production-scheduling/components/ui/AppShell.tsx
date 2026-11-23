// ============================================================================
// AppShell chrome — TopBar, BottomNav, FAB, OfflineBanner, PendingSyncChip.
// apps/web/src/modules/production-scheduling/components/ui/AppShell.tsx
//
// Mobile-first shell for the control tower. The top bar is sticky; the bottom
// nav is thumb-reachable; the FAB is the primary "Report Issue" action
// (<=3 taps / <=20s, §1 mission). Desktop hides the bottom nav and widens.
// ============================================================================
import React from 'react';
import { WifiOff, CloudUpload, Plus, ChevronLeft, type LucideIcon } from 'lucide-react';
import { LAYOUT, TOUCH_TARGET_PX } from '../../model/tokens';

// ---------------------------------------------------------------------------
// TopBar
// ---------------------------------------------------------------------------
export interface TopBarProps {
  title: string;
  subtitle?: string;
  /** Show a back chevron (detail screens). */
  onBack?: () => void;
  /** Right-aligned actions. */
  actions?: React.ReactNode;
  className?: string;
}

export const TopBar: React.FC<TopBarProps> = ({
  title,
  subtitle,
  onBack,
  actions,
  className = '',
}) => (
  <header
    className={`sticky top-0 z-30 flex items-center gap-2 border-b border-[#E4E0D6] bg-white/95 px-3 backdrop-blur ${className}`}
    style={{ minHeight: LAYOUT.topBarPx }}
  >
    {onBack ? (
      <button
        type="button"
        onClick={onBack}
        aria-label="Back"
        className="-ml-1 flex items-center justify-center rounded-lg text-[#1C2B4D] active:scale-95 transition"
        style={{ width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX }}
      >
        <ChevronLeft size={22} strokeWidth={2.5} />
      </button>
    ) : null}
    <div className="min-w-0 flex-1">
      <div className="truncate text-base font-semibold text-[#1C2B4D]">{title}</div>
      {subtitle ? <div className="truncate text-[11px] text-[#6B7280]">{subtitle}</div> : null}
    </div>
    {actions ? <div className="flex items-center gap-1">{actions}</div> : null}
  </header>
);

// ---------------------------------------------------------------------------
// BottomNav
// ---------------------------------------------------------------------------
export interface BottomNavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  /** Optional badge count (e.g. open issues). */
  badge?: number;
}

export interface BottomNavProps {
  items: BottomNavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  className?: string;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  items,
  activeKey,
  onSelect,
  className = '',
}) => (
  <nav
    className={`fixed inset-x-0 bottom-0 z-30 flex border-t border-[#E4E0D6] bg-white md:hidden ${className}`}
    style={{ height: LAYOUT.bottomNavPx }}
  >
    {items.map((it) => {
      const active = it.key === activeKey;
      const Icon = it.icon;
      return (
        <button
          key={it.key}
          type="button"
          onClick={() => onSelect(it.key)}
          className="relative flex flex-1 flex-col items-center justify-center gap-0.5 transition"
          style={{ color: active ? '#0F8B8D' : '#6B7280' }}
          aria-current={active ? 'page' : undefined}
        >
          <Icon size={20} strokeWidth={active ? 2.6 : 2} />
          <span className="text-[10px] font-semibold">{it.label}</span>
          {typeof it.badge === 'number' && it.badge > 0 ? (
            <span className="absolute right-[22%] top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C4433A] px-1 text-[9px] font-bold text-white">
              {it.badge > 99 ? '99+' : it.badge}
            </span>
          ) : null}
        </button>
      );
    })}
  </nav>
);

// ---------------------------------------------------------------------------
// FAB — primary action
// ---------------------------------------------------------------------------
export interface FabProps {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  className?: string;
}

export const Fab: React.FC<FabProps> = ({ label, icon: Icon = Plus, onClick, className = '' }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    className={`fixed bottom-20 right-4 z-40 flex items-center gap-2 rounded-full bg-[#E8622C] px-4 text-white shadow-lg active:scale-95 transition md:bottom-6 ${className}`}
    style={{ height: LAYOUT.fabPx }}
  >
    <Icon size={22} strokeWidth={2.6} />
    <span className="text-sm font-semibold">{label}</span>
  </button>
);

// ---------------------------------------------------------------------------
// OfflineBanner — shown when the device is offline (offline-first queue)
// ---------------------------------------------------------------------------
export interface OfflineBannerProps {
  /** Number of actions queued locally. */
  pendingCount?: number;
  className?: string;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ pendingCount = 0, className = '' }) => (
  <div
    className={`flex items-center gap-2 bg-[#FBF0D6] px-3 py-1.5 text-[11px] font-semibold text-[#B9790A] ${className}`}
    role="status"
  >
    <WifiOff size={13} strokeWidth={2.5} />
    <span>Offline — changes are saved on this device</span>
    {pendingCount > 0 ? (
      <span className="ml-auto rounded-full bg-white px-2 py-0.5 tabular-nums">
        {pendingCount} queued
      </span>
    ) : null}
  </div>
);

// ---------------------------------------------------------------------------
// PendingSyncChip — a single queued action awaiting sync
// ---------------------------------------------------------------------------
export interface PendingSyncChipProps {
  label: string;
  className?: string;
}

export const PendingSyncChip: React.FC<PendingSyncChipProps> = ({ label, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full bg-[#DCF0EF] px-2 py-0.5 text-[10px] font-semibold text-[#0F8B8D] ${className}`}
    title="Waiting to sync"
  >
    <CloudUpload size={11} strokeWidth={2.5} />
    {label}
  </span>
);

export default TopBar;
