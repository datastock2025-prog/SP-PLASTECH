/**
 * Identity module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated verbatim from the legacy Express `identityRoutes(r, auth)` router.
 * Composes all 21 endpoints (current user /me, bootstrap BFF, plant+shift
 * context, profile, password, preferences, sessions, login events, security
 * policy, and user management) as a single chained Hono app so that
 * `hc<AppType>` can infer route types end-to-end.
 *
 * Preserves: `str`/`optStr`/`idParam` helpers, the per-session `meProfileCache`
 * (60s TTL) + `invalidateMeCache`, `prefRow`, all `can(...)` guards, all
 * `writeAudit` calls, and every OCC/audit branch.
 *
 * NOTE: the legacy router took `(r, auth)` because it was the auth source of
 * truth. Here `auth` is injected into the factory and the shared
 * `honoSession(auth)` bridge resolves the actor onto the Hono context.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Auth } from './auth.js';
import { hashPassword, verifyPassword, getSecurityPolicy, validatePasswordPolicy, invalidateSecurityPolicyCache } from './auth.js';
import { eq, ne, and, sql, desc, asc, isNull, or, gt, ilike } from 'drizzle-orm';
import { withTx, withDrizzleTx, getDrizzle, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { invalidateActorSession } from '../../middleware/auth.js';
import { writeAudit } from '../../core/audit.js';
import { ctx } from '../../core/query.js';
import { mapPlant } from '../org/service.js';
import { generateTempPassword, insertUser, mapUser, loadUser, assertAssignable, replacePlants, snapshot } from './service.js';
import { honoSession } from '../../middleware/honoSession.js';
import type { Actor } from '../../middleware/auth.js';

const str = (max = 200) => z.string().trim().min(1).max(max);
const optStr = (max = 200) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const idParam = z.string().trim().min(1).max(64);

// B3-022: the cached `/me` payload is a dynamic projection (user fields + plants +
// activePlantId/activeShift + abilityRules). Type it as a named record rather than
// bare `any` so the cache boundary is documented and accidental misuse is caught.
type MeProfilePayload = Record<string, unknown>;
const meProfileCache = new Map<string, { payload: MeProfilePayload; expiresAt: number }>();

export function invalidateMeCache(sessionId?: string) {
  if (sessionId) meProfileCache.delete(sessionId);
  else meProfileCache.clear();
}

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx(ctx(a), fn as any, { readOnly }) as Promise<T>;

const guard = (action: string, subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

export function buildIdentityHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  app.use('*', honoSession(auth));

  // ---------- current user ----------
  app.get('/me', async (c) => {
    const a = c.get('actor') as Actor;
    const now = Date.now();
    const cached = meProfileCache.get(a.sessionId);
    if (cached && cached.expiresAt > now) {
      return c.json({ data: cached.payload });
    }
    let sessionNeedsUpdate = false;
    let activePlantId = a.activePlantId;
    let activeShift = a.activeShift;
    // Read-only single-transaction fetch: loadUser and plant scoping queries
    // execute concurrently via Promise.all with zero table/row locks on user_profiles.
    const result = await withDrizzleTx(ctx(a), async (tx, c) => {
      const isSuperAdmin = a.roleCode === 'SUPER_ADMIN';
      const [rawUser, plantRows] = await Promise.all([
        loadUser(c, a.userId),
        isSuperAdmin
          ? tx
              .select({
                id: schema.plants.id,
                code: schema.plants.code,
                name: schema.plants.name,
                location: schema.plants.location,
                isActive: schema.plants.isActive,
                version: schema.plants.version,
              })
              .from(schema.plants)
              .where(and(isNull(schema.plants.deletedAt), eq(schema.plants.isActive, true)))
              .orderBy(schema.plants.code)
          : tx
              .select({
                id: schema.plants.id,
                code: schema.plants.code,
                name: schema.plants.name,
                location: schema.plants.location,
                isActive: schema.plants.isActive,
                version: schema.plants.version,
              })
              .from(schema.plants)
              .innerJoin(schema.plantUser, eq(schema.plantUser.plantId, schema.plants.id))
              .where(and(
                eq(schema.plantUser.userId, a.userId),
                isNull(schema.plants.deletedAt),
                eq(schema.plants.isActive, true),
              ))
              .orderBy(schema.plants.code),
      ]);
      const u = mapUser(rawUser);
      const data = { ...u, plants: plantRows.map(mapPlant) };

      // Plant/shift come from the provisioned assignment: auto-activate the primary (or first) assigned plant.
      const stillValid = activePlantId && data.plants.some((p: any) => p.id === activePlantId);
      if (!stillValid && data.plants.length > 0) {
        const [prof] = await tx
          .select({
            primaryPlantId: schema.userProfiles.primaryPlantId,
            assignedShift: schema.userProfiles.assignedShift,
          })
          .from(schema.userProfiles)
          .where(eq(schema.userProfiles.userId, a.userId));
        const pick = data.plants.find((p: any) => p.id === prof?.primaryPlantId) ?? data.plants[0];
        activePlantId = pick.id;
        activeShift = activeShift ?? prof?.assignedShift ?? 'General';
        sessionNeedsUpdate = true;
      }
      return { ...data, activePlantId, activeShift };
    }, { readOnly: true });

    if (sessionNeedsUpdate) {
      await getDrizzle()
        .update(schema.session)
        .set({ activePlantId, activeShift })
        .where(and(eq(schema.session.id, a.sessionId), eq(schema.session.userId, a.userId)));
    }
    const fullPayload = { ...result, abilityRules: a.rules };
    meProfileCache.set(a.sessionId, { payload: fullPayload, expiresAt: now + 60_000 });
    return c.json({ data: fullPayload });
  });

  // ---------- bootstrap (BFF) ----------
  // Single round-trip that returns everything the app shell needs to paint the
  // first authenticated frame: the session profile (/me), UI preferences, the
  // plant list, and the tenant security policy. Previously the client fired 4-5
  // separate requests at boot (me, preferences, plants, security-policy, …);
  // this collapses them into ONE call so login is sign-in + bootstrap = 2 calls.
  //
  // Each section is best-effort: a failure in one (e.g. a user with no
  // preferences row) must not fail the whole bootstrap, so we resolve each
  // independently and omit the ones that error.
  app.get('/bootstrap', async (c) => {
    const a = c.get('actor') as Actor;
    const now = Date.now();

    // --- me (reuse the same cache + query shape as GET /me) ---
    const loadMe = async () => {
      const cached = meProfileCache.get(a.sessionId);
      if (cached && cached.expiresAt > now) return cached.payload;
      let sessionNeedsUpdate = false;
      let activePlantId = a.activePlantId;
      let activeShift = a.activeShift;
      const result = await withDrizzleTx(ctx(a), async (tx, c) => {
        const isSuperAdmin = a.roleCode === 'SUPER_ADMIN';
        const [rawUser, plantRows] = await Promise.all([
          loadUser(c, a.userId),
          isSuperAdmin
            ? tx
                .select({
                  id: schema.plants.id,
                  code: schema.plants.code,
                  name: schema.plants.name,
                  location: schema.plants.location,
                  isActive: schema.plants.isActive,
                  version: schema.plants.version,
                })
                .from(schema.plants)
                .where(and(isNull(schema.plants.deletedAt), eq(schema.plants.isActive, true)))
                .orderBy(schema.plants.code)
            : tx
                .select({
                  id: schema.plants.id,
                  code: schema.plants.code,
                  name: schema.plants.name,
                  location: schema.plants.location,
                  isActive: schema.plants.isActive,
                  version: schema.plants.version,
                })
                .from(schema.plants)
                .innerJoin(schema.plantUser, eq(schema.plantUser.plantId, schema.plants.id))
                .where(and(
                  eq(schema.plantUser.userId, a.userId),
                  isNull(schema.plants.deletedAt),
                  eq(schema.plants.isActive, true),
                ))
                .orderBy(schema.plants.code),
        ]);
        const u = mapUser(rawUser);
        const data = { ...u, plants: plantRows.map(mapPlant) };
        const stillValid = activePlantId && data.plants.some((p: any) => p.id === activePlantId);
        if (!stillValid && data.plants.length > 0) {
          const [prof] = await tx
            .select({
              primaryPlantId: schema.userProfiles.primaryPlantId,
              assignedShift: schema.userProfiles.assignedShift,
            })
            .from(schema.userProfiles)
            .where(eq(schema.userProfiles.userId, a.userId));
          const pick = data.plants.find((p: any) => p.id === prof?.primaryPlantId) ?? data.plants[0];
          activePlantId = pick.id;
          activeShift = activeShift ?? prof?.assignedShift ?? 'General';
          sessionNeedsUpdate = true;
        }
        return { ...data, activePlantId, activeShift };
      }, { readOnly: true });
      if (sessionNeedsUpdate) {
        await getDrizzle()
          .update(schema.session)
          .set({ activePlantId, activeShift })
          .where(and(eq(schema.session.id, a.sessionId), eq(schema.session.userId, a.userId)));
      }
      const fullPayload = { ...result, abilityRules: a.rules };
      meProfileCache.set(a.sessionId, { payload: fullPayload, expiresAt: now + 60_000 });
      return fullPayload;
    };

    // --- preferences (best-effort; 404 when the row is missing) ---
    const loadPreferences = async () => {
      const row = await withDrizzleTx(ctx(a), async (tx) => {
        const [p] = await tx
          .select()
          .from(schema.userPreferences)
          .where(eq(schema.userPreferences.userId, a.userId));
        return p;
      });
      return row ? prefRow(row) : null;
    };

    // --- plants (tenant-wide, active only) ---
    const loadPlants = async () => {
      const rows = await withDrizzleTx(ctx(a), async (tx) =>
        tx
          .select()
          .from(schema.plants)
          .where(isNull(schema.plants.deletedAt))
          .orderBy(asc(schema.plants.code)),
      );
      return rows.map(mapPlant);
    };

    // --- security policy (tenant-scoped, cached server-side) ---
    const loadSecurityPolicy = async () => getSecurityPolicy(a.tenantId);

    const [me, preferences, plants, securityPolicy] = await Promise.all([
      loadMe().catch(() => null),
      loadPreferences().catch(() => null),
      loadPlants().catch(() => []),
      loadSecurityPolicy().catch(() => null),
    ]);

    c.header('Cache-Control', 'private, no-store');
    return c.json({ data: { me, preferences, plants, securityPolicy } });
  });

  // Plant / shift are chosen AFTER login and stored on the server session.
  app.post('/me/context', async (c) => {
    const a = c.get('actor') as Actor;
    const body = z.object({ plantId: z.string().uuid(), shift: str(20) }).strict().parse(await c.req.json());
    await withDrizzleTx(ctx(a), async (tx, c) => {
      const [p] = await tx
        .select({ id: schema.plants.id })
        .from(schema.plants)
        .where(and(
          eq(schema.plants.id, body.plantId),
          isNull(schema.plants.deletedAt),
          eq(schema.plants.isActive, true),
        ));
      if (!p) throw new AppError(404, 'NOT_FOUND', 'Plant not found');
      const isSuperAdmin = a.roleCode === 'SUPER_ADMIN';
      if (!isSuperAdmin) {
        const [m] = await tx
          .select({ one: sql`1` })
          .from(schema.plantUser)
          .where(and(eq(schema.plantUser.plantId, body.plantId), eq(schema.plantUser.userId, a.userId)));
        if (!m) throw new AppError(403, 'FORBIDDEN', 'You are not assigned to this plant');
      }
      await tx
        .update(schema.session)
        .set({ activePlantId: body.plantId, activeShift: body.shift })
        .where(and(eq(schema.session.id, a.sessionId), eq(schema.session.userId, a.userId)));
      await writeAudit(c, { tenantId: a.tenantId, entityType: 'session', entityId: a.sessionId, action: 'UPDATE', performedBy: a.userId,
        newValues: { activePlantId: body.plantId, activeShift: body.shift }, ip: a.ip });
      invalidateMeCache(a.sessionId);
    });
    return c.json({ data: { activePlantId: body.plantId, activeShift: body.shift } });
  });

  app.patch('/me', async (c) => {
    const a = c.get('actor') as Actor;
    const raw = await c.req.json();
    const body = z.object({
      version: z.number().int().min(1),
      fullName: str(120).optional(),
      phone: optStr(40),
      department: optStr(100),
      designation: optStr(100),
    }).strict().parse(raw);
    const data = await withDrizzleTx(ctx(a), async (tx, c) => {
      const before = mapUser(await loadUser(c, a.userId, true));
      const next = {
        fullName: body.fullName ?? before.fullName,
        phone: 'phone' in raw ? body.phone : before.phone,
        department: 'department' in raw ? body.department : before.department,
        designation: 'designation' in raw ? body.designation : before.designation,
      };
      const [u] = await tx
        .update(schema.userProfiles)
        .set({
          fullName: next.fullName,
          phone: next.phone,
          department: next.department,
          designation: next.designation,
          version: sql`${schema.userProfiles.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.userProfiles.userId, a.userId), eq(schema.userProfiles.version, body.version)))
        .returning();
      if (!u) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Profile was changed elsewhere. Reload and retry.');
      await tx
        .update(schema.user)
        .set({ name: next.fullName, updatedAt: new Date() })
        .where(eq(schema.user.id, a.userId));
      const after = mapUser(await loadUser(c, a.userId));
      await writeAudit(c, { tenantId: a.tenantId, entityType: 'user', entityId: a.userId, action: 'UPDATE', performedBy: a.userId,
        oldValues: snapshot(before), newValues: snapshot(after), ip: a.ip });
      return after;
    });
    return c.json({ data });
  });

  app.post('/me/password', async (c) => {
    const a = c.get('actor') as Actor;
    const body = z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(8).max(128) }).strict().parse(await c.req.json());
    if (body.currentPassword === body.newPassword) throw new AppError(422, 'WEAK_PASSWORD', 'New password must differ from the current one');

    const policy = await getSecurityPolicy(a.tenantId);
    const validation = validatePasswordPolicy(body.newPassword, policy);
    if (!validation.valid) {
      throw new AppError(422, 'WEAK_PASSWORD', validation.message!);
    }

    await withDrizzleTx(ctx(a), async (tx, c) => {
      const [acc] = await tx
        .select({ id: schema.account.id, password: schema.account.password })
        .from(schema.account)
        .where(and(eq(schema.account.userId, a.userId), eq(schema.account.providerId, 'credential')))
        .for('update');
      if (!acc || !acc.password || !(await verifyPassword({ hash: acc.password, password: body.currentPassword }))) {
        throw new AppError(403, 'INVALID_CREDENTIALS', 'Current password is incorrect');
      }

      // Check password history limit to prevent password reuse
      const historyRows = await tx
        .select({ passwordHash: schema.userPasswordHistory.passwordHash })
        .from(schema.userPasswordHistory)
        .where(eq(schema.userPasswordHistory.userId, a.userId))
        .orderBy(desc(schema.userPasswordHistory.createdAt))
        .limit(policy.passwordHistoryLimit || 3);

      for (const h of historyRows) {
        if (h.passwordHash && (await verifyPassword({ hash: h.passwordHash, password: body.newPassword }))) {
          throw new AppError(422, 'PASSWORD_REUSED', `You cannot reuse any of your last ${policy.passwordHistoryLimit || 3} passwords`);
        }
      }

      const newHash = await hashPassword(body.newPassword);
      await tx
        .update(schema.account)
        .set({ password: newHash, updatedAt: new Date() })
        .where(eq(schema.account.id, acc.id));
      await tx
        .update(schema.userProfiles)
        .set({
          mustChangePassword: false,
          version: sql`${schema.userProfiles.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(schema.userProfiles.userId, a.userId));
      await tx
        .delete(schema.session)
        .where(and(eq(schema.session.userId, a.userId), ne(schema.session.id, a.sessionId)));

      // Record in user_password_history
      await tx.insert(schema.userPasswordHistory).values({
        tenantId: a.tenantId,
        userId: a.userId,
        passwordHash: newHash,
      });

      await writeAudit(c, { tenantId: a.tenantId, entityType: 'user', entityId: a.userId, action: 'UPDATE', performedBy: a.userId,
        newValues: { passwordChanged: true }, ip: a.ip });
    });
    // The /me payload is cached per session for 60s. Without this, the client's
    // post-change refetch of /me would be served the stale payload with
    // mustChangePassword=true, leaving the forced-change screen stuck.
    invalidateMeCache(a.sessionId);
    return c.json({ data: { ok: true } });
  });

  // ---------- preferences ----------
  const prefRow = (p: any) => ({
    theme: p.theme, density: p.density, landingView: p.landing_view ?? p.landingView, language: p.language, timezone: p.timezone,
    dateFormat: p.date_format ?? p.dateFormat, notifications: p.notifications, version: p.version,
  });
  app.get('/me/preferences', guard('read', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const row = await withDrizzleTx(ctx(a), async (tx) => {
      const [p] = await tx
        .select()
        .from(schema.userPreferences)
        .where(eq(schema.userPreferences.userId, a.userId));
      return p;
    });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Preferences not found');
    return c.json({ data: prefRow(row) });
  });
  app.patch('/me/preferences', guard('update', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      version: z.number().int().min(1),
      theme: z.enum(['light', 'dark', 'system']).optional(),
      density: z.enum(['compact', 'comfortable', 'spacious']).optional(),
      landingView: str(60).optional(),
      language: str(10).optional(),
      timezone: str(60).optional(),
      dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).optional(),
      notifications: z.record(z.string().max(40), z.boolean()).optional(),
    }).strict().parse(await c.req.json());
    const data = await withDrizzleTx(ctx(a), async (tx, c) => {
      const [old] = await tx
        .select()
        .from(schema.userPreferences)
        .where(eq(schema.userPreferences.userId, a.userId))
        .for('update');
      if (!old) throw new AppError(404, 'NOT_FOUND', 'Preferences not found');
      if (old.version !== b.version) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Preferences were changed elsewhere. Reload and retry.');
      const [up] = await tx
        .update(schema.userPreferences)
        .set({
          ...(b.theme ? { theme: b.theme } : {}),
          ...(b.density ? { density: b.density } : {}),
          ...(b.landingView ? { landingView: b.landingView } : {}),
          ...(b.language ? { language: b.language } : {}),
          ...(b.timezone ? { timezone: b.timezone } : {}),
          ...(b.dateFormat ? { dateFormat: b.dateFormat } : {}),
          ...(b.notifications ? { notifications: b.notifications } : {}),
          version: sql`${schema.userPreferences.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.userPreferences.userId, a.userId), eq(schema.userPreferences.version, b.version)))
        .returning();
      if (!up) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Preferences were changed elsewhere. Reload and retry.');
      await writeAudit(c, { tenantId: a.tenantId, entityType: 'preference', entityId: a.userId, action: 'UPDATE', performedBy: a.userId,
        oldValues: prefRow(old), newValues: prefRow(up), ip: a.ip });
      return prefRow(up);
    });
    return c.json({ data });
  });

  // ---------- sessions (Protocol 1B) ----------
  app.get('/me/sessions', guard('manage', 'Session'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await withDrizzleTx(ctx(a), async (tx) => {
      return await tx
        .select({
          id: schema.session.id,
          ipAddress: schema.session.ipAddress,
          userAgent: schema.session.userAgent,
          createdAt: schema.session.createdAt,
          expiresAt: schema.session.expiresAt,
          isCurrent: sql<boolean>`${schema.session.id} = ${a.sessionId}`,
        })
        .from(schema.session)
        .where(and(eq(schema.session.userId, a.userId), gt(schema.session.expiresAt, sql`now()`)))
        .orderBy(desc(schema.session.createdAt));
    }, { readOnly: true });
    return c.json({ data: rows });
  });

  app.delete('/me/sessions/:id', guard('manage', 'Session'), async (c) => {
    const a = c.get('actor') as Actor;
    const targetId = c.req.param('id');
    await withDrizzleTx(ctx(a), async (tx, c) => {
      await tx
        .delete(schema.session)
        .where(and(eq(schema.session.id, targetId), eq(schema.session.userId, a.userId)));
      await writeAudit(c, {
        tenantId: a.tenantId, entityType: 'session', entityId: targetId, action: 'DELETE', performedBy: a.userId, ip: a.ip,
      });
    });
    return c.json({ data: { ok: true } });
  });

  app.post('/me/sessions/revoke-others', guard('manage', 'Session'), async (c) => {
    const a = c.get('actor') as Actor;
    const count = await withDrizzleTx(ctx(a), async (tx, c) => {
      const deleted = await tx
        .delete(schema.session)
        .where(and(eq(schema.session.userId, a.userId), ne(schema.session.id, a.sessionId)))
        .returning({ id: schema.session.id });
      await writeAudit(c, {
        tenantId: a.tenantId, entityType: 'session', entityId: a.sessionId, action: 'REVOKE_OTHERS', performedBy: a.userId, ip: a.ip,
      });
      return deleted.length;
    });
    return c.json({ data: { revokedCount: count } });
  });

  // ---------- login events (Protocol 1B) ----------
  app.get('/login-events', guard('read', 'AuditLog'), async (c) => {
    const a = c.get('actor') as Actor;
    const q = c.req.query();
    const page = Math.max(1, Number(q.page || 1));
    const limit = Math.min(100, Math.max(1, Number(q.limit || 20)));
    const offset = (page - 1) * limit;
    const successParam = q.success != null ? q.success === 'true' : null;

    const data = await withDrizzleTx(ctx(a), async (tx) => {
      const conds = [
        or(eq(schema.loginEvents.tenantId, a.tenantId), isNull(schema.loginEvents.tenantId))!,
      ];
      if (successParam != null) {
        conds.push(eq(schema.loginEvents.success, successParam));
      }
      const whereClause = and(...conds);

      const [countRes] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(schema.loginEvents)
        .where(whereClause);
      const total = countRes?.total || 0;

      const rows = await tx
        .select({
          id: schema.loginEvents.id,
          tenant_id: schema.loginEvents.tenantId,
          user_id: schema.loginEvents.userId,
          identifier_hash: schema.loginEvents.identifierHash,
          success: schema.loginEvents.success,
          reason: schema.loginEvents.reason,
          ip: schema.loginEvents.ip,
          user_agent: schema.loginEvents.userAgent,
          created_at: schema.loginEvents.createdAt,
        })
        .from(schema.loginEvents)
        .where(whereClause)
        .orderBy(desc(schema.loginEvents.createdAt))
        .limit(limit)
        .offset(offset);

      return {
        data: rows,
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    }, { readOnly: true });

    return c.json(data);
  });

  // ---------- security policy (Protocol 1B) ----------
  app.get('/security-policy', guard('read', 'SecurityPolicy'), async (c) => {
    const a = c.get('actor') as Actor;
    const policy = await getSecurityPolicy(a.tenantId);
    return c.json({ data: policy });
  });

  app.patch('/security-policy', guard('update', 'SecurityPolicy'), async (c) => {
    const a = c.get('actor') as Actor;
    const body = z.object({
      minPasswordLength: z.number().int().min(8).max(64).optional(),
      requireUppercase: z.boolean().optional(),
      requireLowercase: z.boolean().optional(),
      requireNumbers: z.boolean().optional(),
      requireSymbols: z.boolean().optional(),
      passwordHistoryLimit: z.number().int().min(0).max(24).optional(),
      lockoutThreshold: z.number().int().min(3).max(20).optional(),
      lockoutDurationMinutes: z.number().int().min(1).max(1440).optional(),
      sessionMaxAgeHours: z.number().int().min(1).max(720).optional(),
      idleTimeoutMinutes: z.number().int().min(5).max(1440).optional(),
      mfaRequiredRoles: z.array(z.string()).optional(),
      ipAllowlist: z.array(z.string()).optional(),
      multiContextPolicies: z.array(z.record(z.string(), z.any())).optional(),
      rlsRules: z.array(z.record(z.string(), z.any())).optional(),
      // Optional: when omitted, the server uses the row's current version (read
      // under a row lock). Supplying it enables strict optimistic concurrency.
      version: z.number().int().min(1).optional(),
    }).strict().parse(await c.req.json());

    const updated = await withDrizzleTx(ctx(a), async (tx, c) => {
      const [current] = await tx
        .select({ id: schema.securityPolicies.id, version: schema.securityPolicies.version })
        .from(schema.securityPolicies)
        .where(eq(schema.securityPolicies.tenantId, a.tenantId))
        .for('update');

      // Upsert: the GET endpoint falls back to defaults when no row exists, so a
      // tenant may legitimately have no security_policies row yet. Create one on
      // first write instead of failing with 404.
      if (!current) {
        const [created] = await tx
          .insert(schema.securityPolicies)
          .values({
            tenantId: a.tenantId,
            minPasswordLength: body.minPasswordLength ?? 10,
            requireUppercase: body.requireUppercase ?? true,
            requireLowercase: body.requireLowercase ?? true,
            requireNumbers: body.requireNumbers ?? true,
            requireSymbols: body.requireSymbols ?? true,
            passwordHistoryLimit: body.passwordHistoryLimit ?? 3,
            lockoutThreshold: body.lockoutThreshold ?? 5,
            lockoutDurationMinutes: body.lockoutDurationMinutes ?? 15,
            sessionMaxAgeHours: body.sessionMaxAgeHours ?? 8,
            idleTimeoutMinutes: body.idleTimeoutMinutes ?? 30,
            mfaRequiredRoles: body.mfaRequiredRoles ?? [],
            ipAllowlist: body.ipAllowlist ?? [],
            multiContextPolicies: body.multiContextPolicies ?? [],
            rlsRules: body.rlsRules ?? [],
          })
          .returning();

        await writeAudit(c, {
          tenantId: a.tenantId, entityType: 'security_policy', entityId: created.id, action: 'CREATE', performedBy: a.userId,
          newValues: body, ip: a.ip,
        });
        return created;
      }

      // Optimistic concurrency is enforced only when the client supplies a version.
      // Partial updates (e.g. multi-context toggles) omit it and rely on the row
      // lock above, so a stale cached version can't cause a spurious 409.
      if (body.version != null && current.version !== body.version) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Security policy changed elsewhere');

      const updateData: Record<string, any> = {
        version: sql`${schema.securityPolicies.version} + 1`,
        updatedAt: new Date(),
      };
      if (body.minPasswordLength != null) updateData.minPasswordLength = body.minPasswordLength;
      if (body.requireUppercase != null) updateData.requireUppercase = body.requireUppercase;
      if (body.requireLowercase != null) updateData.requireLowercase = body.requireLowercase;
      if (body.requireNumbers != null) updateData.requireNumbers = body.requireNumbers;
      if (body.requireSymbols != null) updateData.requireSymbols = body.requireSymbols;
      if (body.passwordHistoryLimit != null) updateData.passwordHistoryLimit = body.passwordHistoryLimit;
      if (body.lockoutThreshold != null) updateData.lockoutThreshold = body.lockoutThreshold;
      if (body.lockoutDurationMinutes != null) updateData.lockoutDurationMinutes = body.lockoutDurationMinutes;
      if (body.sessionMaxAgeHours != null) updateData.sessionMaxAgeHours = body.sessionMaxAgeHours;
      if (body.idleTimeoutMinutes != null) updateData.idleTimeoutMinutes = body.idleTimeoutMinutes;
      if (body.mfaRequiredRoles != null) updateData.mfaRequiredRoles = body.mfaRequiredRoles;
      if (body.ipAllowlist != null) updateData.ipAllowlist = body.ipAllowlist;
      if (body.multiContextPolicies != null) updateData.multiContextPolicies = body.multiContextPolicies;
      if (body.rlsRules != null) updateData.rlsRules = body.rlsRules;

      const [updatedPolicy] = await tx
        .update(schema.securityPolicies)
        .set(updateData)
        .where(and(
          eq(schema.securityPolicies.tenantId, a.tenantId),
          eq(schema.securityPolicies.version, body.version ?? current.version),
        ))
        .returning();

      if (!updatedPolicy) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Security policy changed elsewhere');

      await writeAudit(c, {
        tenantId: a.tenantId, entityType: 'security_policy', entityId: updatedPolicy.id, action: 'UPDATE', performedBy: a.userId,
        newValues: body, ip: a.ip,
      });
      return updatedPolicy;
    });

    invalidateSecurityPolicyCache(a.tenantId);
    return c.json({ data: updated });
  });


  // ---------- user management ----------
  app.get('/users', guard('read', 'User'), async (c) => {
    const a = c.get('actor') as Actor;
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(100).optional(),
      status: z.enum(['ACTIVE', 'LOCKED', 'SUSPENDED']).optional(),
      roleId: z.string().uuid().optional(),
      sortBy: z.enum(['full_name', 'created_at', 'last_login_at', 'status']).default('created_at'),
      sortOrder: z.enum(['asc', 'desc']).default('desc'),
    }).parse(c.req.query());

    const searchPattern = q.search ? `%${q.search.replace(/[\\%_]/g, '\\$&')}%` : null;
    const conds = [isNull(schema.userProfiles.deletedAt)];
    if (searchPattern) {
      conds.push(
        or(
          ilike(schema.userProfiles.fullName, searchPattern),
          ilike(schema.user.email, searchPattern),
          ilike(schema.user.username, searchPattern),
          ilike(schema.userProfiles.badgeId, searchPattern),
        )!
      );
    }
    if (q.status) {
      conds.push(eq(schema.userProfiles.status, q.status));
    }
    if (q.roleId) {
      conds.push(eq(schema.userProfiles.roleId, q.roleId));
    }
    const whereClause = and(...conds);

    const out = await withDrizzleTx(ctx(a), async (tx) => {
      const [countRes] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(schema.userProfiles)
        .innerJoin(schema.user, eq(schema.user.id, schema.userProfiles.userId))
        .where(whereClause);
      const total = countRes?.total ?? 0;

      const up = tx
        .select({
          userId: schema.plantUser.userId,
          plantIds: sql<string[]>`array_agg(${schema.plantUser.plantId} ORDER BY ${schema.plantUser.plantId})`.as('plant_ids'),
        })
        .from(schema.plantUser)
        .groupBy(schema.plantUser.userId)
        .as('up');

      let sortCol: any = schema.userProfiles.createdAt;
      if (q.sortBy === 'full_name') sortCol = schema.userProfiles.fullName;
      else if (q.sortBy === 'last_login_at') sortCol = schema.userProfiles.lastLoginAt;
      else if (q.sortBy === 'status') sortCol = schema.userProfiles.status;

      const orderExpr = q.sortOrder === 'asc' ? sql`${sortCol} ASC NULLS LAST` : sql`${sortCol} DESC NULLS LAST`;

      const rows = await tx
        .select({
          id: schema.user.id,
          username: schema.user.username,
          email: schema.user.email,
          tenant_id: schema.userProfiles.tenantId,
          full_name: schema.userProfiles.fullName,
          phone: schema.userProfiles.phone,
          badge_id: schema.userProfiles.badgeId,
          department: schema.userProfiles.department,
          designation: schema.userProfiles.designation,
          assigned_shift: schema.userProfiles.assignedShift,
          status: schema.userProfiles.status,
          must_change_password: schema.userProfiles.mustChangePassword,
          last_login_at: schema.userProfiles.lastLoginAt,
          // NOTE: last_set_password is deliberately NOT selected here. It holds the
          // plaintext temporary password and must never be bulk-exposed in the user
          // directory listing. It is only returned by GET /users/:id (single-user
          // detail) for the SuperAdmin credential-reveal dialog.
          version: schema.userProfiles.version,
          created_at: schema.userProfiles.createdAt,
          updated_at: schema.userProfiles.updatedAt,
          role_id: schema.userProfiles.roleId,
          role_code: schema.roles.code,
          role_name: schema.roles.name,
          plant_ids: sql<string[]>`COALESCE(${up.plantIds}, '{}')`,
        })
        .from(schema.userProfiles)
        .innerJoin(schema.user, eq(schema.user.id, schema.userProfiles.userId))
        .innerJoin(schema.roles, eq(schema.roles.id, schema.userProfiles.roleId))
        .leftJoin(up, eq(up.userId, schema.userProfiles.userId))
        .where(whereClause)
        .orderBy(orderExpr, schema.user.id)
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);

      return { total, rows };
    });
    return c.json({ data: out.rows.map(mapUser), meta: { page: q.page, limit: q.limit, total: out.total, totalPages: Math.max(1, Math.ceil(out.total / q.limit)) } });
  });

  app.post('/users', guard('create', 'User'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      fullName: str(120),
      username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Use 3-40 letters, digits, . _ -'),
      email: z.string().trim().toLowerCase().email().max(200),
      roleId: z.string().uuid(),
      phone: optStr(40), badgeId: optStr(40), department: optStr(100), designation: optStr(100), assignedShift: optStr(40),
      plantIds: z.array(z.string().uuid()).max(100).default([]),
    }).strict().parse(await c.req.json());
    const tempPassword = generateTempPassword();
    const row = await withTx(ctx(a), async (c) => {
      await assertAssignable(c, a, b.roleId, b.plantIds);
      const id = await insertUser(c, { tenantId: a.tenantId, ...b, password: tempPassword, mustChangePassword: true });
      const created = mapUser(await loadUser(c, id));
      await writeAudit(c, { tenantId: a.tenantId, entityType: 'user', entityId: id, action: 'CREATE', performedBy: a.userId, newValues: snapshot(created), ip: a.ip });
      return created;
    });
    return c.json({ data: row, meta: { tempPassword } }, 201);
  });

  app.get('/users/:id', guard('read', 'User'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = idParam.parse(c.req.param('id'));
    const row = await withTx(ctx(a), (c) => loadUser(c, id));
    return c.json({ data: mapUser(row) });
  });

  app.patch('/users/:id', guard('update', 'User'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = idParam.parse(c.req.param('id'));
    const raw = await c.req.json();
    const b = z.object({
      version: z.number().int().min(1),
      fullName: str(120).optional(), roleId: z.string().uuid().optional(),
      phone: optStr(40), badgeId: optStr(40), department: optStr(100), designation: optStr(100), assignedShift: optStr(40),
      plantIds: z.array(z.string().uuid()).max(100).optional(),
    }).strict().parse(raw);
    if (id === a.userId && b.roleId && b.roleId !== a.roleId) throw new AppError(403, 'FORBIDDEN', 'You cannot change your own role');
    const roleChanged = Boolean(b.roleId && b.roleId !== undefined);
    const row = await withDrizzleTx(ctx(a), async (tx, c) => {
      const before = mapUser(await loadUser(c, id, true));
      await assertAssignable(c, a, b.roleId, b.plantIds);
      const has = (k: string) => k in raw;
      const [up] = await tx
        .update(schema.userProfiles)
        .set({
          fullName: b.fullName ?? before.fullName,
          roleId: b.roleId ?? before.roleId,
          phone: has('phone') ? b.phone : before.phone,
          badgeId: has('badgeId') ? b.badgeId : before.badgeId,
          department: has('department') ? b.department : before.department,
          designation: has('designation') ? b.designation : before.designation,
          assignedShift: has('assignedShift') ? b.assignedShift : before.assignedShift,
          version: sql`${schema.userProfiles.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.userProfiles.userId, id), eq(schema.userProfiles.version, b.version)))
        .returning();
      if (!up) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'User was changed by someone else. Reload and retry.');
      if (b.fullName) await tx.update(schema.user).set({ name: b.fullName, updatedAt: new Date() }).where(eq(schema.user.id, id));
      if (b.plantIds) await replacePlants(tx, a.tenantId, id, b.plantIds);
      if (b.roleId && b.roleId !== before.roleId) await tx.delete(schema.session).where(eq(schema.session.userId, id));
      const after = mapUser(await loadUser(c, id));
      await writeAudit(c, { tenantId: a.tenantId, entityType: 'user', entityId: id, action: 'UPDATE', performedBy: a.userId, oldValues: snapshot(before), newValues: snapshot(after), ip: a.ip });
      return after;
    });
    // A role change alters the user's ability rules. Sessions are deleted above, but
    // the in-memory /me profile cache and actor cache are keyed by session id and
    // would otherwise serve stale permissions for up to their TTL. Clear them so the
    // next request rebuilds the ability from the new role.
    if (roleChanged) {
      invalidateMeCache();
      invalidateActorSession();
    }
    return c.json({ data: row });
  });

  app.post('/users/:id/reset-password', guard('reset-password', 'User'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = idParam.parse(c.req.param('id'));

    const body = z.object({
      password: z.string().min(8).max(128).optional(),
      mustChangePassword: z.boolean().optional(),
    }).strict().optional().parse(await c.req.json().catch(() => undefined));

    const policy = await getSecurityPolicy();
    let finalPassword = body?.password?.trim();
    if (finalPassword) {
      const validation = validatePasswordPolicy(finalPassword, policy);
      if (!validation.valid) {
        throw new AppError(422, 'WEAK_PASSWORD', validation.message!);
      }
    } else {
      finalPassword = generateTempPassword();
    }
    const mustChange = body?.mustChangePassword ?? true;

    await withDrizzleTx(ctx(a), async (tx, c) => {
      await loadUser(c, id, true);
      const tempHash = await hashPassword(finalPassword!);
      await tx
        .update(schema.account)
        .set({ password: tempHash, updatedAt: new Date() })
        .where(and(eq(schema.account.userId, id), eq(schema.account.providerId, 'credential')));
      await tx.insert(schema.userPasswordHistory).values({
        tenantId: a.tenantId,
        userId: id,
        passwordHash: tempHash,
      });
      await tx
        .update(schema.userProfiles)
        .set({
          lastSetPassword: finalPassword,
          mustChangePassword: mustChange,
          version: sql`${schema.userProfiles.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(schema.userProfiles.userId, id));
      await tx
        .delete(schema.session)
        .where(eq(schema.session.userId, id));
      await writeAudit(c, { tenantId: a.tenantId, entityType: 'user', entityId: id, action: 'UPDATE', performedBy: a.userId, newValues: { passwordReset: true, manualPassword: Boolean(body?.password) }, ip: a.ip });
    });
    return c.json({ data: { ok: true }, meta: { tempPassword: finalPassword } });
  });

  app.post('/users/:id/lock', guard('lock', 'User'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = idParam.parse(c.req.param('id'));
    const { locked } = z.object({ locked: z.boolean() }).strict().parse(await c.req.json());
    if (id === a.userId) throw new AppError(403, 'FORBIDDEN', 'You cannot lock your own account');
    const row = await withDrizzleTx(ctx(a), async (tx, c) => {
      const before = mapUser(await loadUser(c, id, true));
      await tx
        .update(schema.userProfiles)
        .set({
          status: locked ? 'LOCKED' : 'ACTIVE',
          failedLoginAttempts: 0,
          version: sql`${schema.userProfiles.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(schema.userProfiles.userId, id));
      if (locked) await tx.delete(schema.session).where(eq(schema.session.userId, id));
      await writeAudit(c, { tenantId: a.tenantId, entityType: 'user', entityId: id, action: 'UPDATE', performedBy: a.userId,
        oldValues: { status: before.status }, newValues: { status: locked ? 'LOCKED' : 'ACTIVE' }, ip: a.ip });
      return mapUser(await loadUser(c, id));
    });
    // Locking deletes the user's sessions; clear the in-memory caches so a stale
    // ACTIVE actor is never served for a now-locked account.
    if (locked) {
      invalidateMeCache();
      invalidateActorSession();
    }
    return c.json({ data: row });
  });

  app.delete('/users/:id', guard('delete', 'User'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = idParam.parse(c.req.param('id'));
    if (id === a.userId) throw new AppError(403, 'FORBIDDEN', 'You cannot delete your own account');
    await withDrizzleTx(ctx(a), async (tx, c) => {
      const before = mapUser(await loadUser(c, id, true));
      if (before.roleCode === 'SUPER_ADMIN' && a.roleCode !== 'SUPER_ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only a super admin can delete a super admin');
      await tx
        .update(schema.userProfiles)
        .set({
          deletedAt: new Date(),
          status: 'SUSPENDED',
          version: sql`${schema.userProfiles.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(schema.userProfiles.userId, id));
      // Frees the unique email/username so they can be reused.
      await tx
        .update(schema.user)
        .set({
          email: `deleted+${id}@invalid.local`,
          username: null,
          updatedAt: new Date(),
        })
        .where(eq(schema.user.id, id));
      await tx.delete(schema.session).where(eq(schema.session.userId, id));
      await writeAudit(c, { tenantId: a.tenantId, entityType: 'user', entityId: id, action: 'DELETE', performedBy: a.userId, oldValues: snapshot(before), ip: a.ip });
    });
    // Deletion removes the account and its sessions; drop any cached actor/profile
    // so a deleted user can never be served from the in-memory caches.
    invalidateMeCache();
    invalidateActorSession();
    return c.body(null, 204);
  });

  app.get('/users/:id/history', guard('read', 'AuditLog'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = idParam.parse(c.req.param('id'));
    const q = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) }).parse(c.req.query());
    const out = await withDrizzleTx(ctx(a), async (tx) => {
      const [countResult] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.auditLogs)
        .where(and(eq(schema.auditLogs.entityType, 'user'), eq(schema.auditLogs.entityId, id)));
      const total = countResult?.count ?? 0;
      const rows = await tx
        .select({
          id: schema.auditLogs.id,
          action: schema.auditLogs.action,
          changedFields: schema.auditLogs.changedFields,
          oldValues: schema.auditLogs.oldValues,
          newValues: schema.auditLogs.newValues,
          performedAt: schema.auditLogs.performedAt,
          performedBy: schema.auditLogs.performedBy,
          performedByName: schema.userProfiles.fullName,
        })
        .from(schema.auditLogs)
        .leftJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.auditLogs.performedBy))
        .where(and(eq(schema.auditLogs.entityType, 'user'), eq(schema.auditLogs.entityId, id)))
        .orderBy(desc(schema.auditLogs.performedAt))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return { total, rows };
    });
    return c.json({
      data: out.rows.map((l) => ({ id: l.id, action: l.action, changedFields: l.changedFields, oldValues: l.oldValues, newValues: l.newValues, performedAt: l.performedAt, performedBy: l.performedBy, performedByName: l.performedByName ?? 'System' })),
      meta: { page: q.page, limit: q.limit, total: out.total, totalPages: Math.max(1, Math.ceil(out.total / q.limit)) },
    });
  });

  return app;
}
