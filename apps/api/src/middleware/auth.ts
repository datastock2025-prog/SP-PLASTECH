import type { Next, Req as Request, Res as Response } from '../router.js';
import type { Auth } from '../modules/identity/auth.js';
import { getSecurityPolicy, getCachedSecurityPolicy } from '../modules/identity/auth.js';
import { buildAbility, type AppAbility, type StoredRule } from '../core/ability.js';
import { getDrizzle, schema } from '../database.js';
import { eq, and, isNull, sql } from 'drizzle-orm';
import { AppError } from '../core/errors.js';

export interface Actor {
  userId: string;
  tenantId: string;
  sessionId: string;
  roleCode: string;
  roleId: string;
  fullName: string;
  email: string;
  username: string | null;
  mustChangePassword: boolean;
  activePlantId: string | null;
  activeShift: string | null;
  plantIds: string[];
  rules: StoredRule[];
  ability: AppAbility;
  ip: string | null;
  // Audit Should-fix #9: per-request trace id, propagated into the DB session
  // (`app.request_id`) by `withTx` so DB logs/triggers correlate with the HTTP request.
  requestId?: string;
}

/** The joined profile row shape returned by the actor lookup below. */
interface SessionActorRow {
  tenant_id: string;
  role_id: string;
  full_name: string;
  status: string;
  must_change_password: boolean;
  role_code: string;
  permissions: unknown;
  email: string;
  username: string | null;
  active_plant_id: string | null;
  active_shift: string | null;
  plant_ids: string[] | null;
}

/** Minimal session shape read from better-auth (only the fields we use). */
interface AuthSession {
  session: { id: string; updatedAt?: string | Date; createdAt?: string | Date };
  user: { id: string };
}

const sessionActorCache = new Map<string, { actorData: SessionActorRow; ability: AppAbility; expiresAt: number }>();
const tokenActorCache = new Map<string, { s: AuthSession; actorData: SessionActorRow; ability: AppAbility; expiresAt: number }>();
const inflightSessions = new Map<string, Promise<AuthSession | null>>();

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.get?.('authorization');
  if (authHeader?.startsWith('Bearer ')) return authHeader.slice(7).trim();
  const cookieHeader = req.headers.get?.('cookie');
  if (cookieHeader) {
    const match = cookieHeader.match(/(?:better-auth\.session_token|__Secure-better-auth\.session_token|session_token)=([^;]+)/);
    if (match) return decodeURIComponent(match[1].trim());
  }
  return null;
}

export function invalidateActorSession(sessionId?: string) {
  if (sessionId) sessionActorCache.delete(sessionId);
  else sessionActorCache.clear();
  tokenActorCache.clear();
  inflightSessions.clear();
}

export function seedSessionActorCache(sessionId: string, actorData: SessionActorRow, ability?: AppAbility) {
  if (sessionActorCache.size > 2000) sessionActorCache.clear();
  const ab = ability || buildAbility((actorData.permissions || []) as StoredRule[], actorData.role_id);
  sessionActorCache.set(sessionId, { actorData, ability: ab, expiresAt: Date.now() + 30_000 });
}

export function requireSession(auth: Auth) {
  return async (req: Request, _res: Response, next: Next) => {
    try {
      const token = extractSessionToken(req);
      if (!token) {
        throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
      }

      const now = Date.now();
      const cachedToken = tokenActorCache.get(token);
      let s = cachedToken && cachedToken.expiresAt > now ? cachedToken.s : null;
      let p = cachedToken && cachedToken.expiresAt > now ? cachedToken.actorData : null;
      let cachedAbility = cachedToken && cachedToken.expiresAt > now ? cachedToken.ability : null;

      if (!s) {
        let sPromise = inflightSessions.get(token);
        if (!sPromise) {
          sPromise = auth.api.getSession({ headers: req.headers }).finally(() => {
            inflightSessions.delete(token);
          });
          inflightSessions.set(token, sPromise);
        }
        s = await sPromise;
        if (!s) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
      }

      if (!p) {
        const cached = sessionActorCache.get(s.session.id);
        if (cached && cached.expiresAt > now) {
          p = cached.actorData;
          cachedAbility = cached.ability;
        }
      }

      if (!p) {
        const d = getDrizzle();
        const up = d
          .select({
            userId: schema.plantUser.userId,
            plantIds: sql<string[]>`array_agg(${schema.plantUser.plantId} ORDER BY ${schema.plantUser.plantId})`.as('plant_ids'),
          })
          .from(schema.plantUser)
          .where(eq(schema.plantUser.userId, s.user.id))
          .groupBy(schema.plantUser.userId)
          .as('up');

        const [row] = await d
          .select({
            tenant_id: schema.userProfiles.tenantId,
            role_id: schema.userProfiles.roleId,
            full_name: schema.userProfiles.fullName,
            status: schema.userProfiles.status,
            must_change_password: schema.userProfiles.mustChangePassword,
            role_code: schema.roles.code,
            permissions: schema.roles.permissions,
            email: schema.user.email,
            username: schema.user.username,
            active_plant_id: schema.session.activePlantId,
            active_shift: schema.session.activeShift,
            plant_ids: sql<string[]>`COALESCE(${up.plantIds}, '{}')`,
          })
          .from(schema.userProfiles)
          .innerJoin(schema.roles, eq(schema.roles.id, schema.userProfiles.roleId))
          .innerJoin(schema.user, eq(schema.user.id, schema.userProfiles.userId))
          .innerJoin(schema.session, eq(schema.session.id, s.session.id))
          .leftJoin(up, eq(up.userId, schema.userProfiles.userId))
          .where(and(
            eq(schema.userProfiles.userId, s.user.id),
            isNull(schema.userProfiles.deletedAt),
          ));
        p = row;
        if (p) {
          cachedAbility = buildAbility(p.permissions as StoredRule[], s.user.id);
          if (sessionActorCache.size > 2000) sessionActorCache.clear();
          sessionActorCache.set(s.session.id, { actorData: p, ability: cachedAbility, expiresAt: now + 30_000 });
        }
      }
      if (!p || p.status !== 'ACTIVE') throw new AppError(401, 'UNAUTHENTICATED', 'Account is not active');

      // Check tenant-scoped security policy (cache-first to avoid a per-request async hop)
      const policy = getCachedSecurityPolicy(p.tenant_id) ?? await getSecurityPolicy(p.tenant_id);

      // Check session idle timeout (ASVS L2)
      if (policy.idleTimeoutMinutes > 0 && s.session.updatedAt) {
        const lastActive = new Date(s.session.updatedAt).getTime();
        if (now - lastActive > policy.idleTimeoutMinutes * 60 * 1000) {
          throw new AppError(401, 'SESSION_EXPIRED', 'Session expired due to inactivity. Please sign in again.');
        }
      }

      // Check max session lifetime (ASVS L2)
      if (policy.sessionMaxAgeHours > 0 && s.session.createdAt) {
        const sessionCreated = new Date(s.session.createdAt).getTime();
        if (now - sessionCreated > policy.sessionMaxAgeHours * 60 * 60 * 1000) {
          throw new AppError(401, 'SESSION_EXPIRED', 'Session maximum duration exceeded. Please sign in again.');
        }
      }

      // Check IP allowlist if policy has rules
      if (policy.ipAllowlist && policy.ipAllowlist.length > 0 && req.ip) {
        if (!policy.ipAllowlist.includes(req.ip)) {
          throw new AppError(403, 'IP_FORBIDDEN', 'Access from this IP address is not permitted by tenant security policy');
        }
      }

      if (!cachedToken) {
        if (tokenActorCache.size > 2000) tokenActorCache.clear();
        tokenActorCache.set(token, { s, actorData: p, ability: cachedAbility || buildAbility(p.permissions as StoredRule[], s.user.id), expiresAt: now + 30_000 });
      }

      const rules = p.permissions as StoredRule[];
      req.actor = {
        userId: s.user.id,
        tenantId: p.tenant_id,
        sessionId: s.session.id,
        roleCode: p.role_code,
        roleId: p.role_id,
        fullName: p.full_name,
        email: p.email,
        username: p.username,
        mustChangePassword: p.must_change_password,
        activePlantId: p.active_plant_id,
        activeShift: p.active_shift,
        plantIds: p.plant_ids ?? [],
        rules,
        ability: cachedAbility || buildAbility(rules, s.user.id),
        ip: req.ip,
        requestId: req.headers.get?.('x-request-id') ?? undefined,
      };
      if (token && tokenActorCache.size <= 2000) {
        tokenActorCache.set(token, { s, actorData: p, ability: req.actor.ability, expiresAt: now + 30_000 });
      }
      next();
    } catch (e) {
      next(e);
    }
  };
}

// Blocks every action except changing the password while a forced change is pending.
export function enforcePasswordChange(req: Request, _res: Response, next: Next) {
  if (req.actor?.mustChangePassword && !req.path.startsWith('/me')) {
    return next(new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your password before continuing'));
  }
  next();
}
