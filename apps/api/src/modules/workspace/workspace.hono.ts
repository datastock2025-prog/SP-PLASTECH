/**
 * Workspace module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy `workspaceRoutes(r)` Express-style registrar.
 * Composes:
 *   - 3 resource route groups (workspace tasks, notifications, workspace presets)
 *   - 3 custom endpoints: mark-notification-read (2 aliases), approvals inbox,
 *     approvals decision (multi-step workflow advance + audit)
 *
 * The sub-app is chained (`.use().route()...`) so `hc<AppType>` can infer the
 * full route surface for the frontend typed client.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, desc, eq, gt, isNull } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { writeAudit } from '../../core/audit.js';
import { patchRow, snakeSelect, type ScopedTable } from '../../core/query.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import * as zod from '../../schema/zod.js';
import {
  notifications,
  approvalRequests,
  approvalWorkflows,
  approvalSteps,
  approvalActions,
} from '../../schema/index.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, fn as any, { readOnly }) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete' | 'approve', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

function buildWorkspaceActionsApp() {
  // Mark notification as read
  const handleMarkAsRead = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');

    const row = await tx(a, async (db) => patchRow(db, notifications as ScopedTable, a, id, { is_read: true }));

    return c.json({ data: row });
  };

  // Workspace Approvals Proxy / Inbox
  const handleApprovalsInbox = async (c: any) => {
    const a = c.get('actor') as Actor;
    const status = c.req.query('status') ? String(c.req.query('status')) : undefined;
    const requests = await tx(a, async (db) => {
      const conditions = [
        eq(approvalRequests.tenantId, a.tenantId),
        isNull(approvalRequests.deletedAt),
      ];
      if (status) conditions.push(eq(approvalRequests.status, status));

      return db
        .select({
          ...snakeSelect(approvalRequests),
          workflow_name: approvalWorkflows.name,
          workflow_code: approvalWorkflows.code,
        })
        .from(approvalRequests)
        .leftJoin(approvalWorkflows, eq(approvalWorkflows.id, approvalRequests.workflowId))
        .where(and(...conditions))
        .orderBy(desc(approvalRequests.createdAt))
        .limit(100);
    }, true);

    return c.json({ data: requests });
  };

  // Approvals decision (multi-step workflow advance)
  const handleApprovalDecision = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const b = z
      .object({
        decision: z.enum(['APPROVED', 'REJECTED']),
        comments: z.string().trim().max(300).optional(),
      })
      .parse(await c.req.json().catch(() => ({})));

    const action = b.decision === 'APPROVED' ? 'APPROVE' : 'REJECT';

    const result = await tx(a, async (db, client) => {
      const [reqRow] = await db
        .select(snakeSelect(approvalRequests))
        .from(approvalRequests)
        .where(and(eq(approvalRequests.id, id), eq(approvalRequests.tenantId, a.tenantId)))
        .for('update');

      if (!reqRow) throw new AppError(404, 'NOT_FOUND', 'Approval request not found');
      const currentStatus = String(reqRow.status);
      if (currentStatus !== 'PENDING') {
        throw new AppError(400, 'ALREADY_DECIDED', `Request has already been ${currentStatus.toLowerCase()}`);
      }

      let currentStepNumber = Number(reqRow.current_step_number);

      // Record approval action
      await db.insert(approvalActions).values({
        tenantId: a.tenantId,
        requestId: id,
        stepNumber: currentStepNumber,
        action,
        performedBy: a.userId,
        comments: b.comments || null,
      });

      let nextStatus: string = currentStatus;
      if (action === 'REJECT') {
        nextStatus = 'REJECTED';
      } else {
        const [nextStep] = await db
          .select({ stepNumber: approvalSteps.stepNumber })
          .from(approvalSteps)
          .where(
            and(
              eq(approvalSteps.workflowId, reqRow.workflow_id),
              gt(approvalSteps.stepNumber, currentStepNumber)
            )
          )
          .orderBy(asc(approvalSteps.stepNumber))
          .limit(1);

        if (nextStep) {
          currentStepNumber = nextStep.stepNumber;
        } else {
          nextStatus = 'APPROVED';
        }
      }

      const updated = await patchRow(db, approvalRequests as ScopedTable, a, id, {
        status: nextStatus,
        current_step_number: currentStepNumber,
      });

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'approval_request',
        entityId: id,
        action,
        performedBy: a.userId,
        newValues: { status: nextStatus, currentStepNumber: currentStepNumber, comments: b.comments },
        ip: a.ip,
      });

      return updated;
    });

    return c.json({ data: result });
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    .patch('/notifications/:id/read', guard('update', 'Dashboard'), handleMarkAsRead)
    .patch('/workspace/notifications/:id/read', guard('update', 'Dashboard'), handleMarkAsRead)
    .get('/workspace/approvals', guard('read', 'ApprovalRequest'), handleApprovalsInbox)
    .post('/workspace/approvals/:id/decision', guard('approve', 'ApprovalRequest'), handleApprovalDecision);
}

export function buildWorkspaceHonoApp(auth: Auth) {
  // 1. Workspace Tasks
  const workspaceTaskConfig = {
    subject: 'Dashboard' as const,
    table: 'workspace_tasks',
    columns: [
      'id', 'tenant_id', 'plant_id', 'title', 'description', 'status',
      'priority', 'assigned_to', 'due_date', 'version',
      'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['title', 'description', 'status', 'priority', 'assigned_to'],
    filterColumns: ['status', 'priority', 'assigned_to', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'due_date', 'priority', 'status'],
    createSchema: zod.workspaceTaskCreateSchema,
    updateSchema: zod.workspaceTaskUpdateSchema,
  };

  // 2. Notifications
  const notificationConfig = {
    subject: 'Dashboard' as const,
    table: 'notifications',
    columns: [
      'id', 'tenant_id', 'user_id', 'type', 'title', 'message', 'is_read',
      'link', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['title', 'message', 'type'],
    filterColumns: ['user_id', 'type', 'is_read'],
    sortAllowlist: ['created_at', 'updated_at', 'type'],
    createSchema: zod.notificationCreateSchema,
    updateSchema: zod.notificationUpdateSchema,
  };

  // 4. Workspace Presets
  const workspacePresetConfig = {
    subject: 'Dashboard' as const,
    table: 'workspace_presets',
    columns: [
      'id', 'tenant_id', 'user_id', 'view_name', 'preset_name', 'filters',
      'columns', 'is_default', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['view_name', 'preset_name'],
    filterColumns: ['view_name', 'user_id', 'is_default'],
    sortAllowlist: ['created_at', 'updated_at', 'preset_name'],
    createSchema: zod.workspacePresetCreateSchema,
    updateSchema: zod.workspacePresetUpdateSchema,
  };

  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildWorkspaceActionsApp())
    .route('/', registerResourceRoutesHono('/workspace-tasks', workspaceTaskConfig))
    .route('/', registerResourceRoutesHono('/workspace_tasks', workspaceTaskConfig))
    .route('/', registerResourceRoutesHono('/workspace/tasks', workspaceTaskConfig))
    .route('/', registerResourceRoutesHono('/notifications', notificationConfig))
    .route('/', registerResourceRoutesHono('/workspace/notifications', notificationConfig))
    .route('/', registerResourceRoutesHono('/workspace-presets', workspacePresetConfig))
    .route('/', registerResourceRoutesHono('/workspace_presets', workspacePresetConfig))
    .route('/', registerResourceRoutesHono('/workspace/presets', workspacePresetConfig));
}
