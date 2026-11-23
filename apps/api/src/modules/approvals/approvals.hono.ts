/**
 * Approvals module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy Express `approvalsRoutes(r)` router (Protocol 1E:
 * Approvals, Governance, Audit Logs & Search). All handler logic, guards, SoD
 * protection, and error semantics are preserved verbatim.
 *
 * Endpoints:
 *   GET  /approval-workflows              (read ApprovalWorkflow)
 *   POST /approval-workflows              (create ApprovalWorkflow)
 *   GET  /approval-requests               (read ApprovalRequest)
 *   POST /approval-requests               (no guard)
 *   POST /approval-requests/:id/decide    (no guard; SoD-protected)
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { eq, and, isNull, desc, asc, gt, sql } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { writeAudit } from '../../core/audit.js';
import { ctx, idCondition, snakeSelect, type ScopedTable } from '../../core/query.js';
import { honoSession } from '../../middleware/honoSession.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const str = (max = 200) => z.string().trim().min(1).max(max);
const optStr = (max = 200) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>) =>
  withDrizzleTx(ctx(a), fn as any) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: `You are not permitted to ${action} ${subject}` } },
        403
      );
    }
    await next();
  };

export function buildApprovalsHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  app.use('*', honoSession(auth));

  // ---------- Protocol 1E: Approvals, Governance, Audit Logs & Search ----------
  app.get('/approval-workflows', guard('read', 'ApprovalWorkflow'), async (c) => {
    const a = c.get('actor') as Actor;
    const workflows = await tx(a, async (db) => {
      const wfList = await db
        .select()
        .from(schema.approvalWorkflows)
        .where(isNull(schema.approvalWorkflows.deletedAt))
        .orderBy(asc(schema.approvalWorkflows.code));
      const steps = await db
        .select()
        .from(schema.approvalSteps)
        .orderBy(asc(schema.approvalSteps.stepNumber));
      return wfList.map((w: any) => ({
        ...w,
        steps: steps.filter((s: any) => s.workflowId === w.id),
      }));
    });
    return c.json({ data: workflows });
  });

  app.post('/approval-workflows', guard('create', 'ApprovalWorkflow'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      code: str(30).transform((v) => v.toUpperCase()),
      name: str(120),
      entityType: str(40),
      minAmount: z.coerce.number().optional().nullable(),
      maxAmount: z.coerce.number().optional().nullable(),
      steps: z.array(z.object({
        stepNumber: z.number().int().min(1),
        stepName: str(60),
        approverType: z.enum(['ROLE', 'USER', 'GROUP']).default('ROLE'),
        approverId: str(64),
        isMandatory: z.boolean().default(true),
      })).min(1),
    }).parse(await c.req.json().catch(() => ({})));

    const created = await tx(a, async (db, client) => {
      const [wf] = await db
        .insert(schema.approvalWorkflows)
        .values({
          tenantId: a.tenantId,
          code: b.code,
          name: b.name,
          entityType: b.entityType,
          minAmount: b.minAmount ? String(b.minAmount) : null,
          maxAmount: b.maxAmount ? String(b.maxAmount) : null,
        })
        .returning();

      for (const s of b.steps) {
        await db.insert(schema.approvalSteps).values({
          tenantId: a.tenantId,
          workflowId: wf.id,
          stepNumber: s.stepNumber,
          stepName: s.stepName,
          approverType: s.approverType,
          approverId: s.approverId,
          isMandatory: s.isMandatory,
        });
      }

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'approval_workflow',
        entityId: wf.id,
        action: 'CREATE',
        performedBy: a.userId,
        newValues: { ...wf, steps: b.steps },
        ip: a.ip,
      });

      return wf;
    });

    return c.json({ data: created }, 201);
  });

  app.get('/approval-requests', guard('read', 'ApprovalRequest'), async (c) => {
    const a = c.get('actor') as Actor;
    const status = c.req.query('status') ? String(c.req.query('status')) : undefined;
    const entityType = c.req.query('entityType') ? String(c.req.query('entityType')) : undefined;
    const requests = await tx(a, async (db) => {
      const conditions = [
        eq(schema.approvalRequests.tenantId, a.tenantId),
        isNull(schema.approvalRequests.deletedAt),
      ];
      if (status) conditions.push(eq(schema.approvalRequests.status, status));
      if (entityType) conditions.push(eq(schema.approvalRequests.entityType, entityType));

      const rows = await db
        .select({
          ...snakeSelect(schema.approvalRequests),
          workflow_name: schema.approvalWorkflows.name,
          workflow_code: schema.approvalWorkflows.code,
        })
        .from(schema.approvalRequests)
        .innerJoin(
          schema.approvalWorkflows,
          eq(schema.approvalWorkflows.id, schema.approvalRequests.workflowId)
        )
        .where(and(...conditions))
        .orderBy(desc(schema.approvalRequests.createdAt))
        .limit(100);
      return rows;
    });
    return c.json({ data: requests });
  });

  app.post('/approval-requests', async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      workflowId: z.string().uuid(),
      entityType: str(40),
      entityId: str(64),
      amount: z.coerce.number().optional().nullable(),
      metadata: z.record(z.string(), z.any()).optional().default({}),
    }).parse(await c.req.json().catch(() => ({})));

    const created = await tx(a, async (db, client) => {
      const [reqRow] = await db
        .insert(schema.approvalRequests)
        .values({
          tenantId: a.tenantId,
          workflowId: b.workflowId,
          entityType: b.entityType,
          entityId: b.entityId,
          amount: b.amount ? String(b.amount) : null,
          metadata: b.metadata,
          requestedBy: a.userId,
        })
        .returning();

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'approval_request',
        entityId: reqRow.id,
        action: 'CREATE',
        performedBy: a.userId,
        newValues: reqRow,
        ip: a.ip,
      });

      return reqRow;
    });

    return c.json({ data: created }, 201);
  });

  app.post('/approval-requests/:id/decide', async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const b = z.object({
      action: z.enum(['APPROVE', 'REJECT']),
      comments: optStr(300),
    }).parse(await c.req.json().catch(() => ({})));

    const result = await tx(a, async (db, client) => {
      const [reqRow] = await db
        .select(snakeSelect(schema.approvalRequests))
        .from(schema.approvalRequests)
        .where(
          and(
            eq(schema.approvalRequests.id, id),
            eq(schema.approvalRequests.tenantId, a.tenantId)
          )
        )
        .for('update');
      if (!reqRow) throw new AppError(404, 'NOT_FOUND', 'Approval request not found');
      const currentStatus = String(reqRow.status);
      if (currentStatus !== 'PENDING') throw new AppError(400, 'ALREADY_DECIDED', `Request has already been ${currentStatus.toLowerCase()}`);

      // SoD Protection: Submitter cannot approve their own request unless superadmin
      if (b.action === 'APPROVE' && reqRow.requested_by === a.userId && a.roleCode !== 'admin' && a.roleCode !== 'director') {
        throw new AppError(403, 'SOD_VIOLATION', 'Segregation of Duties: You cannot approve a request submitted by yourself.');
      }

      let currentStepNumber = Number(reqRow.current_step_number);

      // Record approval action
      await db.insert(schema.approvalActions).values({
        tenantId: a.tenantId,
        requestId: id,
        stepNumber: currentStepNumber,
        action: b.action,
        performedBy: a.userId,
        comments: b.comments || null,
      });

      let nextStatus: string = currentStatus;
      if (b.action === 'REJECT') {
        nextStatus = 'REJECTED';
      } else {
        // Check if there is another step
        const [nextStep] = await db
          .select({ stepNumber: schema.approvalSteps.stepNumber })
          .from(schema.approvalSteps)
          .where(
            and(
              eq(schema.approvalSteps.workflowId, reqRow.workflow_id),
              gt(schema.approvalSteps.stepNumber, currentStepNumber)
            )
          )
          .orderBy(asc(schema.approvalSteps.stepNumber))
          .limit(1);
        if (nextStep) {
          currentStepNumber = nextStep.stepNumber;
        } else {
          nextStatus = 'APPROVED';
        }
      }

      const [updated] = await db
        .update(schema.approvalRequests)
        .set({
          status: nextStatus,
          currentStepNumber: currentStepNumber,
          version: sql`${schema.approvalRequests.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(schema.approvalRequests.id, id))
        .returning();

      if (reqRow.entity_type === 'ITEM_MASTER' || reqRow.entity_type === 'items') {
        const itemApproval = nextStatus === 'APPROVED' ? 'approved' : nextStatus === 'REJECTED' ? 'rejected' : 'pending';
        const itemStatus = nextStatus === 'APPROVED' ? 'active' : 'inactive';
        await db
          .update(schema.items)
          .set({
            approval: itemApproval,
            status: itemStatus,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.items.tenantId, a.tenantId),
              idCondition(schema.items as ScopedTable, reqRow.entity_id, 'code')
            )
          );
      }

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'approval_request',
        entityId: id,
        action: b.action,
        performedBy: a.userId,
        newValues: { status: nextStatus, currentStepNumber: reqRow.current_step_number, comments: b.comments },
        ip: a.ip,
      });

      return updated;
    });

    return c.json({ data: result });
  });

  return app;
}
