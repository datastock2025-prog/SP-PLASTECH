// §1G Rule #15 — Database Schema & Validation SSOT barrel.
// Every entity's pgTable + derived drizzle-zod schemas live in a sibling file;
// both apps import from `@erp/shared/schema` (or `@erp/shared/schema/<entity>`).
export * from './identity.js';
export * from './business.js';
export * from './platform.js';
export * from './documentHub.js';
export * from './productionScheduling.js';
