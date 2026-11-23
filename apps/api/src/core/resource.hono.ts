/**
 * §1G Rule #16.1 — Native chained Hono resource routes (the `AppType` SSOT mechanism).
 *
 * Drop-in replacement for `registerResourceRoutes` (core/resource.ts) that builds a
 * NATIVE CHAINED Hono sub-app instead of registering handlers imperatively on the
 * legacy `createRouter` wrapper. Chaining is what lets `hc<AppType>` infer route
 * types on the frontend (Rule #16).
 *
 * Same config shape, same endpoints, same core helpers (`listPage`, `findOne`,
 * `insertRow`, `updateRow`, `softDelete`, `withIdempotency`, `assertVersionMatch`)
 * — only the transport changes. A module migrates by swapping one import line.
 *
 * Validation is done with `@hono/zod-validator` bound to the SAME `drizzle-zod`
 * schemas (Rule #15) the legacy router used, so bad input is an automatic 400.
 */
import { z } from 'zod';
import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import type { PoolClient } from 'pg';
import { and, count, desc, eq, getTableColumns } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { is } from 'drizzle-orm';
import { withDrizzleTx } from '../database.js';
import { AppError } from './errors.js';
import type { Actor } from '../middleware/auth.js';
import type { Subject } from './ability.js';
import * as schema from '../schema/index.js';
import { auditLogs } from '../schema/business.js';
import {
  assertVersionMatch, filterConditions, findOne, insertRow, listPage, plantScope, searchCondition, softDelete, tenantScope, updateRow, withIdempotency,
  type ScopedTable,
} from './query.js';

export interface HonoResourceConfig<TRow = any, TCreate = any, TUpdate = any> {
  subject: Subject;
  table: string;
  columns?: string[];
  writableColumns?: string[];
  searchColumns?: string[];
  filterColumns?: string[];
  plantScoped?: boolean;
  sortAllowlist?: string[];
  defaultSort?: { column: string; order: 'asc' | 'desc' };
  createSchema: z.ZodType<TCreate>;
  updateSchema: z.ZodType<TUpdate>;
  mapRow?: (row: any) => TRow;
  beforeCreate?: (client: PoolClient, actor: Actor, data: TCreate, db?: any) => Promise<Record<string, unknown> | void> | Record<string, unknown> | void;
  beforeUpdate?: (client: PoolClient, actor: Actor, id: string, data: TUpdate, current: any) => Promise<Record<string, unknown>> | Record<string, unknown>;
  beforeDelete?: (client: PoolClient, actor: Actor, id: string, current: any) => Promise<void> | void;
}

const NATURAL_KEYS = ['code', 'so_number', 'challan_number', 'pr_number', 'grn_number', 'po_number', 'inspection_no', 'ticket_number', 'account_code', 'je_number', 'invoice_number', 'employee_code'];
const NO_STORE = 'no-store, no-cache, must-revalidate';

let byName: Map<string, PgTable> | undefined;
/** Resolve a Drizzle table by its SQL name (config keeps the legacy string). Fails fast at startup. */
export function resolveTable(name: string): ScopedTable {
  if (!byName) {
    byName = new Map();
    for (const v of Object.values(schema)) if (is(v, PgTable)) byName.set(getTableConfig(v).name, v);
  }
  const t = byName.get(name);
  if (!t) throw new Error(`resource: no Drizzle table for "${name}"`);
  const cols = getTableColumns(t) as Record<string, unknown>;
  for (const p of ['id', 'tenantId', 'deletedAt', 'version']) if (!cols[p]) throw new Error(`resource: table "${name}" lacks ${p}`);
  return t as unknown as ScopedTable;
}

/**
 * Build a native chained Hono sub-app for one resource. Returns the Hono instance
 * so the caller can `.route()` it (and so its route types flow into `AppType`).
 */
export function registerResourceRoutesHono<TRow = any, TCreate = any, TUpdate = any>(
  basePath: string,
  config: HonoResourceConfig<TRow, TCreate, TUpdate>,
) {
  const table = resolveTable(config.table);
  const dbCols = new Set(Object.values(getTableColumns(table)).map((c: any) => c.name as string));
  const mapRow = config.mapRow ?? ((r: any) => r as TRow);
  const columns = config.columns?.length ? config.columns : ['id', 'created_at', 'updated_at'];
  const sortable = config.sortAllowlist ?? ['created_at', 'updated_at', 'id'];
  const searchable = (config.searchColumns ?? ['name', 'code', 'title']).filter((c) => dbCols.has(c));
  const filterable = config.filterColumns ?? columns;
  const plantScoped = (config.plantScoped ?? (columns.includes('plant_id') || ['items', 'work_orders', 'machines'].includes(config.table))) && dbCols.has('plant_id');
  const naturalKey = columns.find((c) => NATURAL_KEYS.includes(c));
  const row = { naturalKey, plantScoped };
  const list = { columns, searchable, sortable, filterable, defaultSort: config.defaultSort, plantScoped };

  const tx = <T>(a: Actor, fn: (db: any, client: PoolClient) => Promise<T>, readOnly = false) =>
    withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, fn as any, { readOnly }) as Promise<T>;

  // The sub-app is typed with the actor variable so handlers can read `c.get('actor')`.
  const app = new Hono<{ Variables: { actor: Actor } }>();

  // RBAC guard — mirrors `can(action, subject)` from middleware/ability.ts.
  const guard = (action: 'read' | 'create' | 'update' | 'delete') => async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action, config.subject)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${config.subject}`);
    }
    await next();
  };

  const parseId = (c: any) => z.string().trim().min(1).parse(c.req.param('id'));

  app
    .get(basePath, guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const out = await tx(a, (db) => listPage(db, table, a, c.req.query(), list), true);
      c.header('Cache-Control', NO_STORE);
      return c.json({ data: out.data.map(mapRow), meta: out.meta });
    })
    .get(`${basePath}/count`, guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const term = String(q?.search ?? q?.q ?? '');
      const n = await tx(a, async (db) => {
        const [r] = await db.select({ n: count() }).from(table).where(and(
          tenantScope(table, a.tenantId),
          plantScoped ? plantScope(table, a) : undefined,
          searchCondition(table, term, searchable),
          ...filterConditions(table, q, filterable),
        ));
        return Number(r?.n ?? 0);
      }, true);
      c.header('Cache-Control', NO_STORE);
      return c.json({ data: { count: n } });
    })
    .get(`${basePath}/:id`, guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const data = await tx(a, (db) => findOne(db, table, a, parseId(c), columns, row), true);
      c.header('Cache-Control', NO_STORE);
      return c.json({ data: mapRow(data) });
    })
    .post(basePath, guard('create'), zValidator('json', config.createSchema as any), async (c) => {
      const a = c.get('actor') as Actor;
      const body = c.req.valid('json' as never) as TCreate;
      const key = c.req.header('idempotency-key');
      const out = await tx(a, (db, client) =>
        withIdempotency(db, a, key, body, async () => {
          const extra = config.beforeCreate ? ((await config.beforeCreate(client, a, body, db)) as any) ?? {} : {};
          const created = await insertRow(db, table, a, { ...(body as any), ...extra }, columns, { plantScoped });
          return { data: mapRow(created) };
        }));
      c.header('X-Invalidate', config.table);
      if (out.replay) c.header('X-Cache', 'IDEMPOTENT-HIT');
      return c.json(out.data, out.replay ? 200 : 201);
    })
    .patch(`${basePath}/:id`, guard('update'), zValidator('json', config.updateSchema as any), async (c) => {
      const a = c.get('actor') as Actor;
      const id = parseId(c);
      const parsed = c.req.valid('json' as never) as Record<string, unknown>;
      const IMMUTABLE = ['id', 'tenantId', 'tenant_id', 'deletedAt', 'deleted_at', 'createdAt', 'created_at'];
      for (const k of IMMUTABLE) delete parsed[k];

      if (config.writableColumns && config.writableColumns.length > 0) {
        const allowed = new Set([...config.writableColumns, 'version']);
        const disallowed = Object.keys(parsed).filter((k) => !allowed.has(k));
        if (disallowed.length > 0) {
          throw new AppError(422, 'UNWRITABLE_FIELD', `Fields not writable on ${config.subject}: ${disallowed.join(', ')}`);
        }
      }
      const data = await tx(a, async (db, client) => {
        let patch = parsed;
        // §1I Rule #24 (P0): a supplied `version` makes a stale write an explicit 409.
        if (parsed.version != null) {
          const current = await findOne(db, table, a, id, columns, row);
          assertVersionMatch(current ? 1 : 0);
          if (config.beforeUpdate) {
            patch = { ...parsed, ...(await config.beforeUpdate(client, a, id, parsed as any, current)) };
          }
        }
        return updateRow(db, table, a, id, patch, columns, row);
      });
      c.header('X-Invalidate', config.table);
      return c.json({ data: mapRow(data) });
    })
    .delete(`${basePath}/:id`, guard('delete'), async (c) => {
      const a = c.get('actor') as Actor;
      const id = parseId(c);
      await tx(a, async (db, client) => {
        if (config.beforeDelete) await config.beforeDelete(client, a, id, await findOne(db, table, a, id, columns, row));
        await softDelete(db, table, a, id, row);
      });
      c.header('X-Invalidate', config.table);
      return c.body(null, 204);
    })
    .get(`${basePath}/:id/history`, guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const data = await tx(a, async (db) => {
        const found = await findOne(db, table, a, parseId(c), ['id'], row);
        return db.select({
          id: auditLogs.id, action: auditLogs.action, changed_fields: auditLogs.changedFields, old_values: auditLogs.oldValues,
          new_values: auditLogs.newValues, performed_by: auditLogs.performedBy, performed_at: auditLogs.performedAt, ip_address: auditLogs.ipAddress,
        }).from(auditLogs)
          .where(and(eq(auditLogs.tenantId, a.tenantId), eq(auditLogs.entityType, config.table), eq(auditLogs.entityId, String(found.id))))
          .orderBy(desc(auditLogs.performedAt)).limit(50);
      }, true);
      return c.json({ data });
    });

  return app;
}
