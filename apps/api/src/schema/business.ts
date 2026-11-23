// §1G Rule #15 — Database Schema & Validation SSOT.
// The business pgTables are declared ONCE in `@erp/shared/schema/business`.
// This file is a thin re-export shim so existing `../../schema/business.js`
// imports keep working with zero duplication.
export * from '@erp/shared/schema/business';
