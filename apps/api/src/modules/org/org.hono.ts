/**
 * Org module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated verbatim from the legacy Express `orgRoutes(r)` router. Composes all
 * 30 endpoints (roles, permissions catalog, role screens, user groups, SoD
 * rules/violations, plants, company settings, warehouse bins, shifts,
 * transporters, numbering series) as a single chained Hono app so that
 * `hc<AppType>` can infer route types end-to-end.
 *
 * Preserves: `str`/`optStr` helpers, `mapPlant` (from ./service.js),
 * idempotency-key handling, `X-Invalidate` headers, and all `writeAudit` calls.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { eq, and, isNull, asc, sql } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { writeAudit } from '../../core/audit.js';
import { ctx } from '../../core/query.js';
import { mapPlant } from './service.js';
import { ERP_MODULES, ERP_SUBJECT_CATALOG, ERP_ACTIONS } from '../../contracts/permissions.js';
import { honoSession } from '../../middleware/honoSession.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const str = (max = 200) => z.string().trim().min(1).max(max);
const optStr = (max = 200) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx(ctx(a), fn as any, { readOnly }) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete' | 'manage', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

export function buildOrgHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  app.use('*', honoSession(auth));

  // ---------- reference lists ----------
  app.get('/roles', guard('read', 'Role'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db
        .select({
          id: schema.roles.id,
          code: schema.roles.code,
          name: schema.roles.name,
          description: schema.roles.description,
          isSystem: schema.roles.isSystem,
        })
        .from(schema.roles)
        .where(isNull(schema.roles.deletedAt))
        .orderBy(asc(schema.roles.name));
    });
    c.header('Cache-Control', 'private, no-cache, must-revalidate');
    return c.json({ data: rows });
  });

  app.post('/roles', guard('create', 'Role'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      code: str(40).transform((v) => v.toUpperCase()),
      name: str(120),
      description: optStr(255),
      permissions: z.array(z.object({
        action: z.string(),
        subject: z.string(),
        fields: z.array(z.string()).optional(),
        conditions: z.record(z.string(), z.any()).optional(),
        inverted: z.boolean().optional(),
        reason: z.string().optional(),
      })).default([]),
    }).strict().parse(await c.req.json());

    const created = await tx(a, async (db, client) => {
      const [existing] = await db
        .select({ id: schema.roles.id })
        .from(schema.roles)
        .where(and(eq(schema.roles.tenantId, a.tenantId), eq(schema.roles.code, b.code), isNull(schema.roles.deletedAt)));
      if (existing) throw new AppError(409, 'DUPLICATE_ROLE', `Role with code ${b.code} already exists`);

      const [row] = await db
        .insert(schema.roles)
        .values({
          tenantId: a.tenantId,
          code: b.code,
          name: b.name,
          description: b.description,
          permissions: b.permissions,
          isSystem: false,
        })
        .returning();

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'role',
        entityId: row.id,
        action: 'CREATE',
        performedBy: a.userId,
        newValues: row,
        ip: a.ip,
      });
      return row;
    });

    return c.json({ data: created }, 201);
  });

  // ---------- RBAC Matrix & Governance (Protocol 1C) ----------
  app.get('/permissions/catalog', guard('read', 'Role'), async (c) => {
    c.header('Cache-Control', 'private, max-age=300');
    return c.json({
      data: {
        modules: ERP_MODULES,
        subjects: ERP_SUBJECT_CATALOG,
        actions: ERP_ACTIONS,
      },
    });
  });

  app.get('/roles/:id', guard('read', 'Role'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const row = await tx(a, async (db) => {
      const [found] = await db
        .select()
        .from(schema.roles)
        .where(and(eq(schema.roles.id, id), isNull(schema.roles.deletedAt)));
      return found;
    });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Role not found');
    return c.json({ data: row });
  });

  app.put('/roles/:id/permissions', guard('update', 'Role'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const body = z.object({
      version: z.number().int().min(1),
      permissions: z.array(z.object({
        action: z.string(),
        subject: z.string(),
        fields: z.array(z.string()).optional(),
        conditions: z.record(z.string(), z.any()).optional(),
        inverted: z.boolean().optional(),
        reason: z.string().optional(),
      })),
    }).strict().parse(await c.req.json());

    const updated = await tx(a, async (db, client) => {
      const [existing] = await db
        .select({
          id: schema.roles.id,
          code: schema.roles.code,
          is_system: schema.roles.isSystem,
          version: schema.roles.version,
          permissions: schema.roles.permissions,
        })
        .from(schema.roles)
        .where(and(eq(schema.roles.id, id), isNull(schema.roles.deletedAt)))
        .for('update');
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Role not found');
      if (existing.is_system && existing.code === 'SUPER_ADMIN') {
        throw new AppError(403, 'FORBIDDEN', 'Super Administrator permissions are immutable.');
      }
      if (existing.version !== body.version) {
        throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Role permissions modified by another user. Please reload.');
      }

      const [resRow] = await db
        .update(schema.roles)
        .set({
          permissions: body.permissions,
          version: sql`${schema.roles.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(schema.roles.id, id))
        .returning();

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'role',
        entityId: id,
        action: 'UPDATE',
        performedBy: a.userId,
        oldValues: { permissions: existing.permissions },
        newValues: { permissions: body.permissions },
        ip: a.ip,
      });

      return resRow;
    });

    return c.json({ data: updated });
  });

  app.get('/roles/:id/screens', guard('read', 'Role'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const rows = await tx(a, async (db) => {
      return db
        .select({ screenKey: schema.roleScreenAccess.screenKey, canView: schema.roleScreenAccess.canView })
        .from(schema.roleScreenAccess)
        .where(eq(schema.roleScreenAccess.roleId, id));
    });
    return c.json({ data: rows });
  });

  app.put('/roles/:id/screens', guard('update', 'Role'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const body = z.object({
      screens: z.array(z.string().min(1).max(100)),
    }).parse(await c.req.json());

    await tx(a, async (db, client) => {
      await db.delete(schema.roleScreenAccess).where(eq(schema.roleScreenAccess.roleId, id));
      if (body.screens.length > 0) {
        await db.insert(schema.roleScreenAccess).values(
          body.screens.map((screenKey) => ({
            tenantId: a.tenantId,
            roleId: id,
            screenKey,
            canView: true,
          }))
        );
      }
      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'role_screens',
        entityId: id,
        action: 'UPDATE',
        performedBy: a.userId,
        newValues: { screens: body.screens },
        ip: a.ip,
      });
    });

    return c.json({ data: { roleId: id, screens: body.screens } });
  });

  app.get('/user-groups', guard('read', 'UserGroup'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db
        .select()
        .from(schema.userGroups)
        .where(isNull(schema.userGroups.deletedAt))
        .orderBy(asc(schema.userGroups.name));
    });
    return c.json({ data: rows });
  });

  app.post('/user-groups', guard('create', 'UserGroup'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      code: str(40).transform((v) => v.toUpperCase()),
      name: str(120),
      description: optStr(255),
    }).strict().parse(await c.req.json());

    const created = await tx(a, async (db, client) => {
      const [row] = await db
        .insert(schema.userGroups)
        .values({
          tenantId: a.tenantId,
          code: b.code,
          name: b.name,
          description: b.description,
        })
        .returning();
      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'user_group',
        entityId: row.id,
        action: 'CREATE',
        performedBy: a.userId,
        newValues: row,
        ip: a.ip,
      });
      return row;
    });

    return c.json({ data: created }, 201);
  });

  app.patch('/user-groups/:id', guard('update', 'UserGroup'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const b = z.object({
      name: str(120).optional(),
      description: optStr(255),
      isActive: z.boolean().optional(),
    }).strict().parse(await c.req.json());

    const updated = await tx(a, async (db, client) => {
      const [existing] = await db
        .select()
        .from(schema.userGroups)
        .where(and(eq(schema.userGroups.id, id), isNull(schema.userGroups.deletedAt)))
        .for('update');
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'User group not found');

      const [row] = await db
        .update(schema.userGroups)
        .set({
          ...b,
          updatedAt: new Date(),
        })
        .where(eq(schema.userGroups.id, id))
        .returning();

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'user_group',
        entityId: id,
        action: 'UPDATE',
        performedBy: a.userId,
        oldValues: existing,
        newValues: row,
        ip: a.ip,
      });
      return row;
    });

    return c.json({ data: updated });
  });

  app.delete('/user-groups/:id', guard('delete', 'UserGroup'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    await tx(a, async (db, client) => {
      const [existing] = await db
        .select()
        .from(schema.userGroups)
        .where(and(eq(schema.userGroups.id, id), isNull(schema.userGroups.deletedAt)))
        .for('update');
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'User group not found');

      await db
        .update(schema.userGroups)
        .set({
          deletedAt: new Date(),
          isActive: false,
        })
        .where(eq(schema.userGroups.id, id));

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'user_group',
        entityId: id,
        action: 'DELETE',
        performedBy: a.userId,
        oldValues: existing,
        ip: a.ip,
      });
    });

    return c.body(null, 204);
  });

  app.get('/sod-rules', guard('read', 'SoDRule'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db
        .select()
        .from(schema.sodRules)
        .where(eq(schema.sodRules.isActive, true));
    });
    return c.json({ data: rows });
  });

  app.get('/sod-violations', guard('read', 'SoDRule'), async (c) => {
    const a = c.get('actor') as Actor;
    const violations = await tx(a, async (db) => {
      const usersRows = await db
        .select({
          id: schema.user.id,
          username: schema.user.username,
          full_name: schema.userProfiles.fullName,
          role_id: schema.roles.id,
          role_code: schema.roles.code,
          permissions: schema.roles.permissions,
        })
        .from(schema.userProfiles)
        .innerJoin(schema.user, eq(schema.user.id, schema.userProfiles.userId))
        .innerJoin(schema.roles, eq(schema.roles.id, schema.userProfiles.roleId))
        .where(isNull(schema.userProfiles.deletedAt));

      const activeRules = await db
        .select({
          rule_code: schema.sodRules.ruleCode,
          name: schema.sodRules.name,
          risk_level: schema.sodRules.riskLevel,
          conflicting_actions: schema.sodRules.conflictingActions,
        })
        .from(schema.sodRules)
        .where(eq(schema.sodRules.isActive, true));

      const detected: Array<{ userId: string; username: string; fullName: string; ruleCode: string; ruleName: string; riskLevel: string; details: string }> = [];

      for (const user of usersRows) {
        const perms: Array<{ action: string; subject: string }> = Array.isArray(user.permissions) ? (user.permissions as any[]) : [];
        for (const rule of activeRules) {
          const conflicting = rule.conflicting_actions as any;
          const c1 = conflicting?.first;
          const c2 = conflicting?.second;
          if (!c1 || !c2) continue;
          const has1 = perms.some((p) => (p.action === 'manage' || p.action === c1.action) && (p.subject === 'all' || p.subject === c1.subject));
          const has2 = perms.some((p) => (p.action === 'manage' || p.action === c2.action) && (p.subject === 'all' || p.subject === c2.subject));
          if (has1 && has2 && user.role_code !== 'SUPER_ADMIN') {
            detected.push({
              userId: user.id,
              username: user.username || '',
              fullName: user.full_name,
              ruleCode: rule.rule_code,
              ruleName: rule.name,
              riskLevel: rule.risk_level,
              details: `User role [${user.role_code}] grants both '${c1.action} on ${c1.subject}' and '${c2.action} on ${c2.subject}'.`,
            });
          }
        }
      }
      return detected;
    });
    return c.json({ data: violations });
  });

  app.get('/plants', guard('read', 'Plant'), async (c) => {
    const a = c.get('actor') as Actor;
    const page = Math.max(1, Number(c.req.query('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 20));
    const isPaginated = c.req.query('page') !== undefined || c.req.query('limit') !== undefined;

    const rows = await tx(a, async (db) => {
      return db
        .select()
        .from(schema.plants)
        .where(isNull(schema.plants.deletedAt))
        .orderBy(asc(schema.plants.code));
    });
    c.header('Cache-Control', 'private, no-cache, must-revalidate');
    const mapped = rows.map(mapPlant);
    if (isPaginated) {
      const offset = (page - 1) * limit;
      return c.json({
        data: mapped.slice(offset, offset + limit),
        meta: {
          page,
          limit,
          total: mapped.length,
          totalPages: Math.max(1, Math.ceil(mapped.length / limit)),
        },
      });
    }
    return c.json({ data: mapped });
  });

  app.get('/plants/:id', guard('read', 'Plant'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const row = await tx(a, async (db) => {
      const [found] = await db
        .select()
        .from(schema.plants)
        .where(and(eq(schema.plants.id, id), isNull(schema.plants.deletedAt)));
      return found || null;
    });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Plant not found');
    return c.json({ data: mapPlant(row) });
  });

  app.post('/plants', guard('create', 'Plant'), async (c) => {
    c.header('X-Invalidate', 'plants');
    const a = c.get('actor') as Actor;
    const headerKey = c.req.header('idempotency-key') || '';
    const idempotencyKey = typeof headerKey === 'string' ? headerKey.trim() : '';

    if (idempotencyKey) {
      const [cached] = await tx({ ...a }, async (db) => {
        return db
          .select({ response: schema.idempotencyKeys.response })
          .from(schema.idempotencyKeys)
          .where(
            and(
              eq(schema.idempotencyKeys.tenantId, a.tenantId),
              eq(schema.idempotencyKeys.key, idempotencyKey)
            )
          );
      }, true);

      if (cached) {
        c.header('X-Cache', 'IDEMPOTENT-HIT');
        return c.json(cached.response, 200);
      }
    }

    const b = z.object({
      code: str(30).transform((v) => v.toUpperCase()),
      name: str(120),
      location: optStr(200),
      gstin: optStr(20),
      contactPerson: optStr(120),
      contactPhone: optStr(50),
      contactEmail: optStr(120),
      address: optStr(300),
      isDefault: z.boolean().optional(),
    }).strict().parse(await c.req.json());
    const row = await tx(a, async (db, client) => {
      const [inserted] = await db
        .insert(schema.plants)
        .values({
          tenantId: a.tenantId,
          code: b.code,
          name: b.name,
          location: b.location,
          gstin: b.gstin,
          contactPerson: b.contactPerson,
          contactPhone: b.contactPhone,
          contactEmail: b.contactEmail,
          address: b.address,
          isDefault: b.isDefault ?? false,
        })
        .returning();
      await writeAudit(client, { tenantId: a.tenantId, entityType: 'plant', entityId: inserted.id, action: 'CREATE', performedBy: a.userId, newValues: mapPlant(inserted), ip: a.ip });
      return inserted;
    });

    const payload = { data: mapPlant(row) };
    if (idempotencyKey) {
      await tx({ ...a }, async (db) => {
        await db
          .insert(schema.idempotencyKeys)
          .values({
            tenantId: a.tenantId,
            key: idempotencyKey,
            requestHash: '',
            response: payload,
          })
          .onConflictDoNothing();
      });
    }

    return c.json(payload, 201);
  });

  const updatePlantHandler = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const b = z.object({
      version: z.number().int().min(1),
      code: str(30).transform((v) => v.toUpperCase()).optional(),
      name: str(120).optional(),
      location: optStr(200),
      gstin: optStr(20),
      contactPerson: optStr(120),
      contactPhone: optStr(50),
      contactEmail: optStr(120),
      address: optStr(300),
      isActive: z.boolean().optional(),
      isDefault: z.boolean().optional(),
    }).strict().parse(await c.req.json());
    const row = await tx(a, async (db, client) => {
      const [old] = await db
        .select()
        .from(schema.plants)
        .where(and(eq(schema.plants.id, id), isNull(schema.plants.deletedAt)))
        .for('update');
      if (!old) throw new AppError(404, 'NOT_FOUND', 'Plant not found');
      if (old.version !== b.version) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Plant was modified by someone else. Reload and retry.');
      const updateData: any = {
        version: sql`${schema.plants.version} + 1`,
        updatedAt: new Date(),
      };
      if (b.code !== undefined) updateData.code = b.code;
      if (b.name !== undefined) updateData.name = b.name;
      if (b.location !== undefined) updateData.location = b.location;
      if (b.gstin !== undefined) updateData.gstin = b.gstin;
      if (b.contactPerson !== undefined) updateData.contactPerson = b.contactPerson;
      if (b.contactPhone !== undefined) updateData.contactPhone = b.contactPhone;
      if (b.contactEmail !== undefined) updateData.contactEmail = b.contactEmail;
      if (b.address !== undefined) updateData.address = b.address;
      if (b.isActive !== undefined) updateData.isActive = b.isActive;
      if (b.isDefault !== undefined) updateData.isDefault = b.isDefault;

      const [updated] = await db
        .update(schema.plants)
        .set(updateData)
        .where(eq(schema.plants.id, id))
        .returning();
      await writeAudit(client, { tenantId: a.tenantId, entityType: 'plant', entityId: id, action: 'UPDATE', performedBy: a.userId,
        oldValues: mapPlant(old), newValues: mapPlant(updated), ip: a.ip });
      return updated;
    });
    c.header('X-Invalidate', 'plants');
    return c.json({ data: mapPlant(row) });
  };
  app.patch('/plants/:id', guard('update', 'Plant'), updatePlantHandler);
  app.put('/plants/:id', guard('update', 'Plant'), updatePlantHandler);

  app.delete('/plants/:id', guard('delete', 'Plant'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    await tx(a, async (db, client) => {
      const [old] = await db
        .select()
        .from(schema.plants)
        .where(and(eq(schema.plants.id, id), isNull(schema.plants.deletedAt)))
        .for('update');
      if (!old) throw new AppError(404, 'NOT_FOUND', 'Plant not found');
      const [userCountRow] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.plantUser)
        .innerJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.plantUser.userId))
        .where(
          and(
            eq(schema.plantUser.plantId, id),
            isNull(schema.userProfiles.deletedAt)
          )
        );
      const n = userCountRow?.n || 0;
      if (n > 0) throw new AppError(409, 'PLANT_IN_USE', `${n} user(s) are assigned to this plant. Reassign them first.`);
      await db
        .update(schema.plants)
        .set({
          deletedAt: new Date(),
          isActive: false,
          version: sql`${schema.plants.version} + 1`,
        })
        .where(eq(schema.plants.id, id));
      await writeAudit(client, { tenantId: a.tenantId, entityType: 'plant', entityId: id, action: 'DELETE', performedBy: a.userId, oldValues: mapPlant(old), ip: a.ip });
    });
    c.header('X-Invalidate', 'plants');
    return c.body(null, 204);
  });

  // ---------- Protocol 1D: Org Master, Plants, Bins, Sequences ----------
  app.post('/plants/:id/set-default', guard('update', 'Plant'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    await tx(a, async (db, client) => {
      // Clear current default
      await db.update(schema.plants).set({ isDefault: false }).where(eq(schema.plants.tenantId, a.tenantId));
      const [updated] = await db
        .update(schema.plants)
        .set({ isDefault: true, version: sql`${schema.plants.version} + 1`, updatedAt: new Date() })
        .where(eq(schema.plants.id, id))
        .returning();
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Plant not found');
      await writeAudit(client, { tenantId: a.tenantId, entityType: 'plant', entityId: id, action: 'UPDATE', performedBy: a.userId, newValues: { isDefault: true }, ip: a.ip });
    });
    c.header('X-Invalidate', 'plants');
    return c.json({ success: true, message: 'Default facility updated successfully.' });
  });

  app.get('/company-settings', guard('read', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const row = await tx(a, async (db) => {
      const [found] = await db
        .select()
        .from(schema.companySettings)
        .where(eq(schema.companySettings.tenantId, a.tenantId));
      return found;
    });
    return c.json({ data: row || null });
  });

  app.patch('/company-settings', guard('manage', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      version: z.number().int().min(1),
      companyName: str(140).optional(),
      legalName: optStr(160),
      cin: optStr(30),
      pan: optStr(20),
      gstin: optStr(20),
      currency: str(10).optional(),
      fiscalYearStart: str(10).optional(),
      // B2-013: admin-configurable default GST rate (percent). Bounded to a
      // sane 0–100 range; stored as a decimal string (numeric(5,2)).
      defaultGstRate: z
        .union([z.string(), z.number()])
        .transform((v) => String(v))
        .refine((v) => /^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) >= 0 && Number(v) <= 100, {
          message: 'defaultGstRate must be a percentage between 0 and 100 (max 2 decimals)',
        })
        .optional(),
      registeredAddress: optStr(300),
    }).strict().parse(await c.req.json());

    const updated = await tx(a, async (db, client) => {
      const [existing] = await db
        .select()
        .from(schema.companySettings)
        .where(eq(schema.companySettings.tenantId, a.tenantId))
        .for('update');
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Company settings not found');
      if (existing.version !== b.version) {
        throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Company settings modified by another user. Reload and retry.');
      }
      const [row] = await db
        .update(schema.companySettings)
        .set({
          ...b,
          version: sql`${schema.companySettings.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(schema.companySettings.tenantId, a.tenantId))
        .returning();
      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'company_settings',
        entityId: row.id,
        action: 'UPDATE',
        performedBy: a.userId,
        oldValues: existing,
        newValues: row,
        ip: a.ip,
      });
      return row;
    });

    return c.json({ data: updated });
  });

  app.get('/warehouse-bins', guard('read', 'Warehouse'), async (c) => {
    const a = c.get('actor') as Actor;
    const warehouseId = c.req.query('warehouseId') ? String(c.req.query('warehouseId')) : undefined;
    const rows = await tx(a, async (db) => {
      if (warehouseId) {
        return db
          .select()
          .from(schema.warehouseBins)
          .where(and(eq(schema.warehouseBins.warehouseId, warehouseId), isNull(schema.warehouseBins.deletedAt)))
          .orderBy(asc(schema.warehouseBins.binCode));
      }
      return db
        .select()
        .from(schema.warehouseBins)
        .where(isNull(schema.warehouseBins.deletedAt))
        .orderBy(asc(schema.warehouseBins.binCode));
    });
    return c.json({ data: rows });
  });

  app.post('/warehouse-bins', guard('create', 'Warehouse'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      warehouseId: str(64),
      binCode: str(30).transform((v) => v.toUpperCase()),
      zone: optStr(30),
      aisle: optStr(30),
      rack: optStr(30),
      shelf: optStr(30),
      capacityKg: z.coerce.number().positive('Capacity must be strictly greater than 0 kg'),
    }).strict().parse(await c.req.json());

    const created = await tx(a, async (db, client) => {
      const [row] = await db
        .insert(schema.warehouseBins)
        .values({
          tenantId: a.tenantId,
          warehouseId: b.warehouseId,
          binCode: b.binCode,
          zone: b.zone,
          aisle: b.aisle,
          rack: b.rack,
          shelf: b.shelf,
          capacityKg: String(b.capacityKg),
        })
        .returning();
      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'warehouse_bin',
        entityId: row.id,
        action: 'CREATE',
        performedBy: a.userId,
        newValues: row,
        ip: a.ip,
      });
      return row;
    });

    return c.json({ data: created }, 201);
  });

  app.get('/shifts', guard('read', 'Plant'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db
        .select()
        .from(schema.shifts)
        .where(eq(schema.shifts.isActive, true))
        .orderBy(asc(schema.shifts.code));
    });
    return c.json({ data: rows });
  });

  app.get('/transporters', guard('read', 'Supplier'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db
        .select()
        .from(schema.transporters)
        .where(isNull(schema.transporters.deletedAt))
        .orderBy(asc(schema.transporters.name));
    });
    return c.json({ data: rows });
  });

  const transporterMeta = z.object({
    address: z.string().trim().max(255).optional(),
    city: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
    transportModes: z.array(z.enum(['Road', 'Rail', 'Air', 'Ship', 'Multi-Modal'])).max(5).optional(),
    vehicleTypes: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    notes: z.string().trim().max(500).optional(),
  }).strict();
  const gstin = z.string().trim().toUpperCase().regex(/^[0-9A-Z]{15}$/, 'GSTIN must be 15 alphanumeric characters');

  app.post('/transporters', guard('create', 'Supplier'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      code: str(30).transform((v) => v.toUpperCase()),
      name: str(160),
      gstin,
      contactPerson: optStr(120),
      phone: optStr(30),
      email: z.string().trim().email().max(160).optional().nullable(),
      metadata: transporterMeta.default({}),
    }).strict().parse(await c.req.json());

    const created = await tx(a, async (db, client) => {
      const [row] = await db.insert(schema.transporters).values({ tenantId: a.tenantId, ...b }).returning();
      await writeAudit(client, {
        tenantId: a.tenantId, entityType: 'transporter', entityId: row.id,
        action: 'CREATE', performedBy: a.userId, newValues: row, ip: a.ip,
      });
      return row;
    });
    return c.json({ data: created }, 201);
  });

  app.patch('/transporters/:id', guard('update', 'Supplier'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const b = z.object({
      name: str(160).optional(),
      gstin: gstin.optional(),
      contactPerson: z.string().trim().max(120).nullable().optional(),
      phone: z.string().trim().max(30).nullable().optional(),
      email: z.string().trim().email().max(160).optional().nullable(),
      isActive: z.boolean().optional(),
      metadata: transporterMeta.optional(),
    }).strict().parse(await c.req.json());

    const updated = await tx(a, async (db, client) => {
      const [existing] = await db.select().from(schema.transporters)
        .where(and(eq(schema.transporters.id, id), isNull(schema.transporters.deletedAt)))
        .for('update');
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Transporter not found');
      const [row] = await db.update(schema.transporters)
        .set({ ...b, updatedAt: new Date() })
        .where(eq(schema.transporters.id, id))
        .returning();
      await writeAudit(client, {
        tenantId: a.tenantId, entityType: 'transporter', entityId: id,
        action: 'UPDATE', performedBy: a.userId, oldValues: existing, newValues: row, ip: a.ip,
      });
      return row;
    });
    return c.json({ data: updated });
  });

  app.delete('/transporters/:id', guard('delete', 'Supplier'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    await tx(a, async (db, client) => {
      const [existing] = await db.select().from(schema.transporters)
        .where(and(eq(schema.transporters.id, id), isNull(schema.transporters.deletedAt)))
        .for('update');
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Transporter not found');
      await db.update(schema.transporters)
        .set({ deletedAt: new Date(), isActive: false })
        .where(eq(schema.transporters.id, id));
      await writeAudit(client, {
        tenantId: a.tenantId, entityType: 'transporter', entityId: id,
        action: 'DELETE', performedBy: a.userId, oldValues: existing, ip: a.ip,
      });
    });
    return c.body(null, 204);
  });

  app.get('/numbering-series', guard('read', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db
        .select()
        .from(schema.numberingSeries)
        .where(eq(schema.numberingSeries.isActive, true))
        .orderBy(asc(schema.numberingSeries.seriesCode));
    });
    return c.json({ data: rows });
  });

  app.post('/numbering-series/next', guard('read', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      seriesCode: str(20).transform((v) => v.toUpperCase()),
      plantId: z.string().uuid().optional().nullable(),
    }).parse(await c.req.json());

    const docNumber = await tx(a, async (db) => {
      const [resVal] = await db
        .select({
          doc_number: sql<string>`public.next_doc_number(${a.tenantId}::uuid, ${b.seriesCode}::text, ${b.plantId || null}::uuid)`,
        })
        .from(sql`(VALUES (1))`);
      return resVal?.doc_number;
    });

    return c.json({ data: { docNumber, seriesCode: b.seriesCode } });
  });

  return app;
}
