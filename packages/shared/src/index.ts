/**
 * @erp/shared — Single Source of Truth for cross-cutting contracts imported by
 * BOTH `apps/web` (React) and `apps/api` (Hono). §1G Rule #6 / #17.
 *
 * Keep this barrel thin: only genuinely shared, dependency-free contracts belong
 * here (RBAC permissions, shared Zod schemas, common DTOs). No React, no Hono,
 * no Drizzle runtime — types and pure constants only.
 */

export * from './permissions.js';
