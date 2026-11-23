// §1G Rule #15 — Database Schema & Validation SSOT.
// The identity pgTables are declared ONCE in `@erp/shared/schema/identity`.
// This file is a thin re-export shim so existing `./identity.js` imports keep
// working with zero duplication.
export * from '@erp/shared/schema/identity';
