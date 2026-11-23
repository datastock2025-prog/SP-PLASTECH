// ============================================================================
// IDENTITY MODULE: PUBLIC API
// Modular Monolithic Architecture — apps/web/src/modules/identity/index.ts
// ============================================================================

export { AdminViews, LoginScreen, UserProfilePreferencesView, identityRoutes } from './routes';

// Identity-domain shared components (moved out of shared/ to satisfy the layering rule).
export { AbilityProvider } from './components/AbilityProvider';
export { ApprovalPanel } from './components/ApprovalPanel';
export type { ApprovalPanelProps } from './components/ApprovalPanel';
export { ImportWizard } from './components/ImportWizard';
export type { ImportWizardProps } from './components/ImportWizard';
// CASL primitives live in the shared layer; re-exported here for identity consumers.
export { AbilityContext, useCan, Can, useAbility } from '@/src/shared/providers/AbilityProvider';
export type { AppAbility } from '@/src/shared/providers/AbilityProvider';

export {
  useMe,
  useBootstrap,
  useLogin,
  useLogout,
  useChangePassword,
  useSelectContext,
  useSelectPlantShift,
  useUsers,
  useUser,
  useCreateUser,
  useUpdateUser,
  useResetPassword,
  useRoles,
  usePlants,
  useAuditEntries,
  usePreferences,
  useUpdatePreferences,
  useUpdateMe,
} from './api/useIdentity';
export { useAdmin } from './api/useAdmin';
export { AuthProvider, useAuth } from './api/AuthProvider';

export type {
  AdminUser,
  AdminRole,
  CompanyProfile,
  NumberingSequence,
  ApprovalWorkflow,
  SecurityPolicySettings,
  AuditLogEntry,
  Me,
  ManagedUser,
  Plant,
  Role,
  UserStatus,
  Preferences,
  AuditEntry,
  PageMeta,
} from './model/types';
