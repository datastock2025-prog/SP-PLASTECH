/**
 * HR module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy Express-style `hrRoutes(r)`. Chaining `.get().post()...`
 * is what lets `hc<AppType>` infer route types on the frontend.
 *
 * Preserved verbatim:
 *  - 4 resource route groups with all aliases (employees, attendance_records x3,
 *    shift_rosters x2, operator_skills x2)
 *  - 1 custom endpoint: POST /attendance/import (bulk attendance import)
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { withDrizzleTx } from '../../database.js';
import { attendanceRecords } from '../../schema/business.js';
import { AppError } from '../../core/errors.js';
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

// ---------------------------------------------------------------------------
// Custom actions sub-app: bulk attendance import
// ---------------------------------------------------------------------------
function buildHrActionsApp() {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  /**
   * Audit finding HR-M1: `POST /attendance/import` is a Tier-2 bulk write (N
   * `insertRow` calls) with NO incoming idempotency — a retried import (network
   * retry / double-click) inserted every attendance record twice, creating
   * duplicate attendance rows. It now carries `idempotencyMiddleware()` (no-op
   * when the client omits the `Idempotency-Key` header, per §1P.9).
   *
   * Audit finding HR-M2: the import loop had no intra-batch dedupe — a payload
   * that listed the same `(employee_id, date)` twice inserted two rows. It now
   * dedupes the batch on `(employee_id, date)` before inserting (the last row
   * for a given key wins). Full set-based batching is tracked as HR-N2.
   *
   * Audit finding HR-S1: the import route guarded on the `User` subject (a
   * user-management subject) for an *attendance* mutation — a subject mismatch.
   * It now guards on `AttendanceRecord`.
   */
  const handleAttendanceImport = async (c: any) => {
    const a = c.get('actor') as Actor;
    const body = z.object({
      records: z.array(z.object({
        employee_id: z.string().trim().min(1),
        employee_name: z.string().trim().optional().nullable(),
        date: z.string().optional(),
        check_in: z.union([z.string(), z.date()]).optional().nullable(),
        check_out: z.union([z.string(), z.date()]).optional().nullable(),
        status: z.string().optional().default('PRESENT'),
        shift: z.string().optional().nullable(),
      })).min(1),
    }).parse(await c.req.json());

    const toDate = (v?: string | Date | null) => (v ? new Date(v) : null);
    const today = new Date().toISOString().slice(0, 10);

    // HR-M2: dedupe the batch on (employee_id, date) — last row wins.
    const deduped = new Map<string, (typeof body.records)[number]>();
    for (const rec of body.records) {
      const key = `${rec.employee_id}::${rec.date || today}`;
      deduped.set(key, rec);
    }

    // HR-N1: set-based bulk insert — ONE statement for the whole batch instead
    // of N `insertRow` round-trips (the previous N+1). Actor stamping mirrors
    // `insertRow`: tenantId + plantId + createdBy + version.
    const plantId = (a as any).activePlantId ?? (a as any).plantIds?.[0] ?? null;
    const values = Array.from(deduped.values()).map((rec) => ({
      tenantId: a.tenantId,
      plantId,
      employeeId: rec.employee_id,
      employeeName: rec.employee_name || null,
      date: rec.date || today,
      checkIn: toDate(rec.check_in),
      checkOut: toDate(rec.check_out),
      status: rec.status,
      shift: rec.shift || null,
      version: 1,
      createdBy: a.userId,
      updatedBy: a.userId,
    }));

    const insertedCount = await tx(a, async (db: any) => {
      const rows = await db
        .insert(attendanceRecords)
        .values(values)
        .returning({ id: attendanceRecords.id });
      return (rows as any[]).length;
    });

    c.header('X-Invalidate', 'attendance_records');
    return c.json({ data: { imported: insertedCount } }, 201);
  };

  return app
    .post('/attendance/import', idempotencyMiddleware(), guard('create', 'AttendanceRecord'), handleAttendanceImport);
}

// ---------------------------------------------------------------------------
// Root HR sub-app
// ---------------------------------------------------------------------------
export function buildHrHonoApp(auth: Auth) {
  const employeeConfig = {
    subject: 'User' as const,
    table: 'employees',
    columns: [
      'id', 'tenant_id', 'plant_id', 'employee_code', 'first_name', 'last_name',
      'email', 'phone', 'gender', 'department', 'designation', 'employment_type',
      'status', 'date_of_joining', 'aadhaar_masked', 'pan_masked', 'bank_account_masked',
      'skills', 'certifications', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['employee_code', 'first_name', 'last_name', 'email', 'department', 'designation'],
    filterColumns: ['employee_code', 'department', 'designation', 'employment_type', 'status', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'employee_code', 'first_name', 'department', 'date_of_joining'],
    createSchema: zod.employeeCreateSchema,
    updateSchema: zod.employeeUpdateSchema,
  };

  const attendanceConfig = {
    subject: 'User' as const,
    table: 'attendance_records',
    columns: [
      'id', 'tenant_id', 'plant_id', 'employee_id', 'employee_name', 'date',
      'check_in', 'check_out', 'status', 'shift', 'version',
      'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['employee_id', 'employee_name', 'status', 'shift'],
    filterColumns: ['employee_id', 'date', 'status', 'shift', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'date', 'employee_id'],
    createSchema: zod.attendanceRecordCreateSchema,
    updateSchema: zod.attendanceRecordUpdateSchema,
  };

  const shiftRosterConfig = {
    subject: 'User' as const,
    table: 'shift_rosters',
    columns: [
      'id', 'tenant_id', 'plant_id', 'employee_id', 'employee_name', 'week_start_date',
      'schedule', 'status', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['employee_id', 'employee_name', 'status'],
    filterColumns: ['employee_id', 'week_start_date', 'status', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'week_start_date', 'employee_id'],
    createSchema: zod.shiftRosterCreateSchema,
    updateSchema: zod.shiftRosterUpdateSchema,
  };

  const operatorSkillConfig = {
    subject: 'User' as const,
    table: 'operator_skills',
    columns: [
      'id', 'tenant_id', 'plant_id', 'operator_id', 'machine_id', 'skill_name',
      'competency_level', 'is_certified', 'certified_date', 'version',
      'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['operator_id', 'machine_id', 'skill_name'],
    filterColumns: ['operator_id', 'machine_id', 'skill_name', 'is_certified', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'competency_level', 'operator_id'],
    createSchema: zod.operatorSkillCreateSchema,
    updateSchema: zod.operatorSkillUpdateSchema,
  };

  // HR-N2 (intentional legacy alias): the frontend calls `/attendance-records`
  // (hrApi.ts, useHr.ts), `/attendance_records`, and `/attendance`
  // (services/hr/hr.api.ts, hooks/useHr.ts). All three forms are load-bearing —
  // do NOT collapse them without a coordinated frontend migration.
  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildHrActionsApp())
    .route('/', registerResourceRoutesHono('/employees', employeeConfig))
    .route('/', registerResourceRoutesHono('/attendance-records', attendanceConfig))
    .route('/', registerResourceRoutesHono('/attendance_records', attendanceConfig))
    .route('/', registerResourceRoutesHono('/attendance', attendanceConfig))
    .route('/', registerResourceRoutesHono('/shift-rosters', shiftRosterConfig))
    .route('/', registerResourceRoutesHono('/shift_rosters', shiftRosterConfig))
    .route('/', registerResourceRoutesHono('/operator-skills', operatorSkillConfig))
    .route('/', registerResourceRoutesHono('/operator_skills', operatorSkillConfig));
}
