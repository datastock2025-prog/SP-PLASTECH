# SSOT Layer 1 — Derive-Don't-Duplicate Schemas (`drizzle-zod`)

**Status:** Reference slice implemented (row 10d)
**Rule:** §1G Rule #15 — Database Schema & Validation SSOT
**Related:** §1G Rule #7 (Zero Cross-Contamination), §1G Rule #16 (API Contract SSOT)

---

## 1. The rule

A database table is declared **exactly once** as a Drizzle `pgTable`. Every
validation schema (insert / update / select) is **derived** from that table via
`drizzle-zod`. Neither `apps/api` nor `apps/web` may hand-write a parallel
interface or Zod object for the same entity.

```
pgTable  ──derive──▶  insertSchema / updateSchema / selectSchema  ──infer──▶  TS types
   ▲                                                                              │
   └──────────────────── single source of truth ─────────────────────────────────┘
```

## 2. Where the SSOT lives

```
packages/shared/src/schema/
  identity.ts     ← reference slice (tenants)
  index.ts        ← barrel
```

Exposed to both apps through the `@erp/shared` package exports:

```jsonc
// packages/shared/package.json
"exports": {
  ".": "./src/index.ts",
  "./permissions": "./src/permissions.ts",
  "./schema": "./src/schema/index.ts",
  "./schema/*": "./src/schema/*.ts"
}
```

Consumers import the derived schemas/types — never a re-declared copy:

```ts
import { tenants, insertTenantSchema, type Tenant } from '@erp/shared/schema/identity';
```

## 3. The reference slice

```ts
// packages/shared/src/schema/identity.ts
import { pgTable, text, boolean, timestamp, uuid, integer } from 'drizzle-orm/pg-core';
import { createInsertSchema, createSelectSchema, createUpdateSchema } from 'drizzle-zod';
import { z } from 'zod';

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
});

export const selectTenantSchema = createSelectSchema(tenants);
export const insertTenantSchema = createInsertSchema(tenants, {
  code: (s) => s.min(1).max(64),
  name: (s) => s.min(1).max(200),
  slug: (s) => s.min(1).max(200),
}).strict();
export const updateTenantSchema = createUpdateSchema(tenants, {
  code: (s) => s.min(1).max(64),
  name: (s) => s.min(1).max(200),
  slug: (s) => s.min(1).max(200),
}).partial().extend({ version: z.number().int().min(1) }).strict();

export type Tenant = z.infer<typeof selectTenantSchema>;
export type NewTenant = z.infer<typeof insertTenantSchema>;
export type TenantUpdate = z.infer<typeof updateTenantSchema>;
```

### Conventions baked into the slice

| Concern | Convention |
|---|---|
| Primary key | `uuid('id').primaryKey().defaultRandom()` |
| Soft delete | nullable `deleted_at` timestamp (never a hard delete) |
| OCC | `version integer notNull default 1`; `updateSchema` requires `version` |
| Timestamps | `timestamp(..., { withTimezone: true, mode: 'date' })` |
| Insert/update strictness | `.strict()` so unknown keys are rejected at the boundary |
| Update shape | `.partial()` + required `version` (optimistic concurrency) |

## 4. Migration path (remaining entities)

The reference slice proves the pattern. The remaining entities migrate
**module-by-module**, each as its own file under `packages/shared/src/schema/`:

| Source (legacy) | Target (SSOT) | Notes |
|---|---|---|
| `apps/api/src/schema/identity.ts` | `packages/shared/src/schema/identity.ts` | ✅ reference slice (tenants) |
| `apps/api/src/schema/business.ts` (1452 lines) | `packages/shared/src/schema/business.ts` | split per aggregate |
| `apps/api/src/schema/platform.ts` (75 lines) | `packages/shared/src/schema/platform.ts` | |
| `apps/api/src/schema/documentHub.ts` (78 lines) | `packages/shared/src/schema/documentHub.ts` | |
| `apps/api/src/schema/zod.ts` (3051 lines) | derive from the tables above | replace hand-written `z.preprocess` normalizers with `drizzle-zod` derives where the table is the SSOT |

Each migration step must keep **all three typechecks green**:

```
pnpm --filter @erp/shared run typecheck
pnpm --filter sp-plastech-middleware run typecheck
pnpm --filter sp-plastech-frontend run typecheck
```

## 5. Contributor rules

1. **Never** declare a `pgTable` outside `packages/shared/src/schema/`.
2. **Never** hand-write a Zod object or TS interface for an entity that has a
   `pgTable` — derive it.
3. **Never** import `apps/api/src/schema/*` from `apps/web` (Rule #7).
4. When adding a column, add it to the `pgTable` only; the derived schemas and
   inferred types update automatically.
5. Keep `.strict()` on insert/update schemas so the API boundary rejects
   unknown keys.

## 6. Verification (row 10d reference slice)

| Check | Result |
|---|---|
| `pnpm install` (drizzle-orm, drizzle-zod, zod wired into `@erp/shared`) | exit 0 |
| `@erp/shared` typecheck | exit 0 |
| `sp-plastech-middleware` (api) typecheck | exit 0 |
| `sp-plastech-frontend` (web) typecheck | exit 0 |
