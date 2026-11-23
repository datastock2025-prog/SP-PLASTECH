/**
 * Maintenance module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy `maintenanceRoutes(r)` Express-style registrar.
 * Composes:
 *   - 2 resource route groups (preventive maintenance schedules, breakdown tickets)
 *   - 1 custom endpoint: POST /breakdown-tickets/:id/close
 *
 * The sub-app is chained (`.use().route()...`) so `hc<AppType>` can infer the
 * full route surface for the frontend typed client.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { patchRow, type ScopedTable } from '../../core/query.js';
import { breakdownTickets } from '../../schema/business.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import * as zod from '../../schema/zod.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, fn as any, { readOnly }) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

function buildMaintenanceActionsApp() {
  /**
   * Audit finding MEP-M1: `POST /breakdown-tickets/:id/close` is a Tier-2 workflow
   * mutation (it stamps `end_downtime`, which feeds OEE / downtime analytics) but had
   * NO incoming idempotency and NO status precondition — a retried close re-wrote the
   * ticket, and a close on an already-CLOSED ticket still wrote. It now carries
   * `idempotencyMiddleware()` (no-op when the client omits the `Idempotency-Key`
   * header, per §1P.9) and asserts the ticket is not already closed.
   *
   * Audit finding MEP-M2: the handler had no row lock — a concurrent close + PATCH
   * could interleave. It now takes a `SELECT … FOR UPDATE` lock on the ticket row.
   *
   * Audit finding MEP-S1: the close route guarded on the `PreventiveMaintenance`
   * subject (a PM-schedule subject) for a *breakdown ticket* mutation — a subject
   * mismatch. It now guards on `BreakdownTicket`.
   */
  return new Hono<{ Variables: { actor: Actor } }>()
    .post(
      '/breakdown-tickets/:id/close',
      idempotencyMiddleware(),
      guard('update', 'BreakdownTicket'),
      async (c) => {
        const a = c.get('actor') as Actor;
        const id = c.req.param('id');
        const body = z
          .object({ action_taken: z.string().trim().optional() })
          .parse(await c.req.json().catch(() => ({})));

        const row = await tx(a, async (db) => {
          // MEP-M2: lock the ticket row so a concurrent close/PATCH cannot interleave.
          const [current] = await db
            .select({ id: breakdownTickets.id, status: breakdownTickets.status })
            .from(breakdownTickets)
            .where(
              and(
                eq(breakdownTickets.id, id),
                eq(breakdownTickets.tenantId, a.tenantId),
                isNull(breakdownTickets.deletedAt)
              )
            )
            .limit(1)
            .for('update');
          if (!current) throw new AppError(404, 'NOT_FOUND', 'Breakdown ticket not found');
          // MEP-M1: an already-closed ticket cannot be closed again.
          if (String(current.status) === 'CLOSED') {
            throw new AppError(409, 'INVALID_STATE', 'Breakdown ticket is already closed');
          }

          const patchData: Record<string, unknown> = {
            status: 'CLOSED',
            end_downtime: sql`COALESCE(${breakdownTickets.endDowntime}, now())`,
          };
          if (body.action_taken !== undefined) {
            patchData.action_taken = body.action_taken;
          }

          return patchRow(db, breakdownTickets as ScopedTable, a, id, patchData, undefined, {
            naturalKey: 'ticket_number',
          });
        });

        c.header('X-Invalidate', 'breakdown_tickets');
        return c.json({ data: row });
      }
    );
}

export function buildMaintenanceHonoApp(auth: Auth) {
  // Preventive Maintenance Schedules
  const pmConfig = {
    subject: 'PreventiveMaintenance' as const,
    table: 'maintenance_schedules',
    columns: [
      'id', 'tenant_id', 'plant_id', 'machine_id', 'mold_id', 'frequency_type',
      'threshold_value', 'task_description', 'last_completed_date', 'next_due_date',
      'status', 'version', 'created_at', 'updated_at',
    ],
    searchColumns: ['machine_id', 'mold_id', 'task_description', 'status'],
    sortAllowlist: ['created_at', 'updated_at', 'machine_id', 'next_due_date'],
    createSchema: zod.insertMaintenanceScheduleSchema,
    updateSchema: zod.updateMaintenanceScheduleSchema,
  };

  // Breakdown Tickets
  const breakdownConfig = {
    subject: 'PreventiveMaintenance' as const,
    table: 'breakdown_tickets',
    columns: [
      'id', 'tenant_id', 'plant_id', 'ticket_number', 'machine_id', 'fault_category',
      'symptom', 'severity', 'start_downtime', 'end_downtime', 'action_taken',
      'status', 'version', 'created_at', 'updated_at',
    ],
    searchColumns: ['ticket_number', 'machine_id', 'fault_category', 'symptom', 'status'],
    sortAllowlist: ['created_at', 'updated_at', 'ticket_number', 'start_downtime'],
    createSchema: zod.insertBreakdownTicketSchema,
    updateSchema: zod.updateBreakdownTicketSchema,
  };

  // MEP-N1: `/maintenance-work-orders` (+ snake_case) is a legacy URL alias that
  // the maintenance frontend still calls (see apps/web/src/modules/maintenance/
  // api/maintenanceApi.ts). It intentionally maps to the `maintenance_schedules`
  // table — the frontend's "work order" payload carries schedule fields
  // (machine_id, task_description, frequency_type, threshold_value). Kept for
  // backward compatibility; the canonical URL is `/maintenance-schedules`.
  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildMaintenanceActionsApp())
    .route('/', registerResourceRoutesHono('/maintenance-schedules', pmConfig))
    .route('/', registerResourceRoutesHono('/maintenance_schedules', pmConfig))
    .route('/', registerResourceRoutesHono('/maintenance-work-orders', pmConfig))
    .route('/', registerResourceRoutesHono('/maintenance_work_orders', pmConfig))
    .route('/', registerResourceRoutesHono('/breakdown-tickets', breakdownConfig))
    .route('/', registerResourceRoutesHono('/breakdown_tickets', breakdownConfig));
}
