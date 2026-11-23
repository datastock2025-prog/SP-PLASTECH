import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { jwt, username, twoFactor } from 'better-auth/plugins';
import { config } from '../../config.js';
import { pool, getDrizzle, schema } from '../../database.js';
import { hashPassword, verifyPassword } from '../../core/hash.js';
import { seedSessionActorCache } from '../../middleware/auth.js';
import { eq, and, or, isNull, sql } from 'drizzle-orm';

export { hashPassword, verifyPassword };

export interface SecurityPolicy {
  minPasswordLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSymbols: boolean;
  passwordHistoryLimit: number;
  lockoutThreshold: number;
  lockoutDurationMinutes: number;
  sessionMaxAgeHours: number;
  idleTimeoutMinutes: number;
  mfaRequiredRoles: string[];
  ipAllowlist: string[];
  multiContextPolicies: any[];
  rlsRules: any[];
}

const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  minPasswordLength: 10,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSymbols: true,
  passwordHistoryLimit: 3,
  lockoutThreshold: 5,
  lockoutDurationMinutes: 15,
  sessionMaxAgeHours: 8,
  idleTimeoutMinutes: 30,
  mfaRequiredRoles: [],
  ipAllowlist: [],
  multiContextPolicies: [],
  rlsRules: [],
};

const policyCache = new Map<string, { policy: SecurityPolicy; cachedAt: number }>();

export async function getSecurityPolicy(tenantId?: string): Promise<SecurityPolicy> {
  const key = tenantId || '__default__';
  const now = Date.now();
  const cached = policyCache.get(key);
  if (cached && now - cached.cachedAt < 60000) {
    return cached.policy;
  }
  try {
    const q = getDrizzle()
      .select({
        minPasswordLength: schema.securityPolicies.minPasswordLength,
        requireUppercase: schema.securityPolicies.requireUppercase,
        requireLowercase: schema.securityPolicies.requireLowercase,
        requireNumbers: schema.securityPolicies.requireNumbers,
        requireSymbols: schema.securityPolicies.requireSymbols,
        passwordHistoryLimit: schema.securityPolicies.passwordHistoryLimit,
        lockoutThreshold: schema.securityPolicies.lockoutThreshold,
        lockoutDurationMinutes: schema.securityPolicies.lockoutDurationMinutes,
        sessionMaxAgeHours: schema.securityPolicies.sessionMaxAgeHours,
        idleTimeoutMinutes: schema.securityPolicies.idleTimeoutMinutes,
        mfaRequiredRoles: schema.securityPolicies.mfaRequiredRoles,
        ipAllowlist: schema.securityPolicies.ipAllowlist,
        multiContextPolicies: schema.securityPolicies.multiContextPolicies,
        rlsRules: schema.securityPolicies.rlsRules,
      })
      .from(schema.securityPolicies);

    const rows = tenantId
      ? await q.where(eq(schema.securityPolicies.tenantId, tenantId)).limit(1)
      : await q.limit(1);

    const row = rows[0];
    let resolved: SecurityPolicy;
    if (row) {
      resolved = {
        minPasswordLength: Number(row.minPasswordLength || 10),
        requireUppercase: Boolean(row.requireUppercase ?? true),
        requireLowercase: Boolean(row.requireLowercase ?? true),
        requireNumbers: Boolean(row.requireNumbers ?? true),
        requireSymbols: Boolean(row.requireSymbols ?? true),
        passwordHistoryLimit: Number(row.passwordHistoryLimit ?? 3),
        lockoutThreshold: Number(row.lockoutThreshold || 5),
        lockoutDurationMinutes: Number(row.lockoutDurationMinutes || 15),
        sessionMaxAgeHours: Number(row.sessionMaxAgeHours || 8),
        idleTimeoutMinutes: Number(row.idleTimeoutMinutes || 30),
        mfaRequiredRoles: (row.mfaRequiredRoles as string[]) || [],
        ipAllowlist: (row.ipAllowlist as string[]) || [],
        multiContextPolicies: (row.multiContextPolicies as any[]) || [],
        rlsRules: (row.rlsRules as any[]) || [],
      };
    } else {
      resolved = { ...DEFAULT_SECURITY_POLICY };
    }
    policyCache.set(key, { policy: resolved, cachedAt: now });
    return resolved;
  } catch {
    const fallback = { ...DEFAULT_SECURITY_POLICY };
    policyCache.set(key, { policy: fallback, cachedAt: now });
    return fallback;
  }
}

export function validatePasswordPolicy(password: string, policy: SecurityPolicy): { valid: boolean; message?: string } {
  if (password.length < policy.minPasswordLength) {
    return { valid: false, message: `Password must be at least ${policy.minPasswordLength} characters long` };
  }
  if (policy.requireUppercase && !/[A-Z]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one uppercase letter' };
  }
  if (policy.requireLowercase && !/[a-z]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one lowercase letter' };
  }
  if (policy.requireNumbers && !/\d/.test(password)) {
    return { valid: false, message: 'Password must contain at least one number' };
  }
  if (policy.requireSymbols && !/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one symbol or special character' };
  }
  return { valid: true };
}

export function invalidateSecurityPolicyCache(tenantId?: string) {
  if (tenantId) {
    policyCache.delete(tenantId);
  } else {
    policyCache.clear();
  }
}

// Synchronous, cache-only read for the per-request hot path. Returns the cached
// policy when fresh (no await, no DB round-trip) and `null` on a miss so the
// caller can fall back to the async getSecurityPolicy() exactly once. This keeps
// the common case (cache warm) off the async hop entirely.
export function getCachedSecurityPolicy(tenantId?: string): SecurityPolicy | null {
  const key = tenantId || '__default__';
  const cached = policyCache.get(key);
  if (cached && Date.now() - cached.cachedAt < 60000) {
    return cached.policy;
  }
  return null;
}

const SIGN_IN_PATHS = new Set(['/sign-in/username', '/sign-in/email']);

async function findProfileByIdentifier(body: any) {
  const identifier = String(body?.username ?? body?.email ?? '').trim().toLowerCase();
  if (!identifier) return null;
  const d = getDrizzle();
  const [row] = await d
    .select({
      user_id: schema.userProfiles.userId,
      tenant_id: schema.userProfiles.tenantId,
      status: schema.userProfiles.status,
      failed_login_attempts: schema.userProfiles.failedLoginAttempts,
      locked_until: schema.userProfiles.lockedUntil,
      role_id: schema.userProfiles.roleId,
      full_name: schema.userProfiles.fullName,
      must_change_password: schema.userProfiles.mustChangePassword,
      role_code: schema.roles.code,
      permissions: schema.roles.permissions,
      email: schema.user.email,
      username: schema.user.username,
      active_plant_id: schema.userProfiles.primaryPlantId,
      active_shift: schema.userProfiles.assignedShift,
      plant_ids: sql<string[]>`COALESCE((
        SELECT array_agg(pu.plant_id ORDER BY pu.plant_id)
        FROM plant_user pu
        WHERE pu.user_id = ${schema.user.id}
      ), '{}')`,
    })
    .from(schema.user)
    .innerJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.user.id))
    .leftJoin(schema.roles, eq(schema.roles.id, schema.userProfiles.roleId))
    .where(and(
      isNull(schema.userProfiles.deletedAt),
      or(
        sql`lower(${schema.user.email}) = ${identifier}`,
        sql`lower(${schema.user.username}) = ${identifier}`,
      ),
    ))
    .limit(1);
  return row ?? null;
}

export function createAuth() {
  return betterAuth({
    appName: 'SP-PLASTECH ERP',
    database: pool,
    secret: config.secret,
    baseURL: config.baseURL,
    basePath: '/api/auth',
    trustedOrigins: config.trustedOrigins,
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // accounts are provisioned by administrators only
      minPasswordLength: 10,
      maxPasswordLength: 128,
      password: { hash: hashPassword, verify: verifyPassword },
    },
    session: {
      expiresIn: 60 * 60 * 8,
      updateAge: 60 * 15,
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: config.isProd ? 30 : 1000,
      customRules: { '/sign-in/*': { window: 60, max: config.isProd ? 8 : 200 } },
    },
    advanced: {
      useSecureCookies: config.isProd,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure: config.isProd },
    },
    plugins: [
      username({ minUsernameLength: 3, maxUsernameLength: 40 }),
      jwt({ jwt: { expirationTime: '15m', issuer: config.baseURL, audience: 'sp-plastech-erp' } }),
      twoFactor({
        issuer: 'SP-PLASTECH ERP',
      }),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (!SIGN_IN_PATHS.has(ctx.path)) return;
        const profile = await findProfileByIdentifier(ctx.body);
        if (!profile) return;
        (ctx.context as any).profile = profile;

        const d = getDrizzle();
        if (profile.locked_until && new Date(profile.locked_until).getTime() <= Date.now()) {
          await d
            .update(schema.userProfiles)
            .set({ status: 'ACTIVE', failedLoginAttempts: 0, lockedUntil: null })
            .where(eq(schema.userProfiles.userId, profile.user_id));
          profile.status = 'ACTIVE';
          profile.locked_until = null;
        }

        if (profile.status === 'LOCKED' || (profile.locked_until && new Date(profile.locked_until).getTime() > Date.now())) {
          throw new APIError('FORBIDDEN', { message: 'Account is temporarily locked due to consecutive failed attempts. Please try again later or contact your administrator.' });
        }

        if (profile.status !== 'ACTIVE') {
          throw new APIError('FORBIDDEN', { message: 'Account is suspended. Contact your administrator.' });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (!SIGN_IN_PATHS.has(ctx.path)) return;
        // Audit/lockout bookkeeping is best-effort and MUST NOT add latency to the
        // sign-in response. Previously these DB writes were awaited inline, so a
        // contended connection pool turned a 300ms sign-in into 2.5-10s. We now
        // capture the values we need synchronously and run the writes detached,
        // swallowing (and logging) any failure so a valid sign-in is never a 500.
        const newSession = ctx.context.newSession;
        const returned = (ctx.context as any)?.returned;
        const body = ctx.body;
        const ip = ctx.headers?.get('x-forwarded-for')?.split(',')[0]?.trim() || null;
        const userAgent = ctx.headers?.get('user-agent') || null;

        // Synchronously seed the session actor cache BEFORE returning response so client's
        // immediate /me request hits in-memory cache in 0ms without hitting Postgres.
        const profileSync = (ctx.context as any)?.profile;
        const syncSessionId = newSession?.session?.id || returned?.session?.id;
        if (syncSessionId && profileSync) {
          seedSessionActorCache(syncSessionId, {
            tenant_id: profileSync.tenant_id,
            role_id: profileSync.role_id,
            full_name: profileSync.full_name,
            status: profileSync.status,
            must_change_password: profileSync.must_change_password,
            role_code: profileSync.role_code,
            permissions: profileSync.permissions || [],
            email: profileSync.email,
            username: profileSync.username,
            active_plant_id: profileSync.active_plant_id,
            active_shift: profileSync.active_shift,
            plant_ids: profileSync.plant_ids ?? [],
          });
        }

        void (async () => {
          try {
            const profile = (ctx.context as any)?.profile || await findProfileByIdentifier(body);
            const policy = await getSecurityPolicy(profile?.tenant_id);
            const identifier = String(body?.username ?? body?.email ?? '').trim().toLowerCase();

            let identifierHash = 'unknown';
            if (identifier) {
              const encoder = new TextEncoder();
              const hashBuf = await crypto.subtle.digest('SHA-256', encoder.encode(identifier));
              identifierHash = Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');
            }

            const d = getDrizzle();
            let sessionId = newSession?.session?.id;
            if (!sessionId && returned?.token) {
              const [sess] = await d
                .select({ id: schema.session.id })
                .from(schema.session)
                .where(eq(schema.session.token, returned.token))
                .limit(1);
              sessionId = sess?.id;
            }

            if (sessionId) {
              if (profile) {
                seedSessionActorCache(sessionId, {
                  tenant_id: profile.tenant_id,
                  role_id: profile.role_id,
                  full_name: profile.full_name,
                  status: profile.status,
                  must_change_password: profile.must_change_password,
                  role_code: profile.role_code,
                  permissions: profile.permissions || [],
                  email: profile.email,
                  username: profile.username,
                  active_plant_id: profile.active_plant_id,
                  active_shift: profile.active_shift,
                  plant_ids: profile.plant_ids ?? [],
                });

                if (profile.active_plant_id) {
                  await d
                    .update(schema.session)
                    .set({
                      activePlantId: profile.active_plant_id,
                      activeShift: profile.active_shift || 'General',
                    })
                    .where(eq(schema.session.id, sessionId));
                }

                await d
                  .update(schema.userProfiles)
                  .set({
                    failedLoginAttempts: 0,
                    lockedUntil: null,
                    lastLoginAt: new Date(),
                    lastLoginIp: ip,
                  })
                  .where(eq(schema.userProfiles.userId, profile.user_id));

                await d
                  .insert(schema.loginEvents)
                  .values({
                    tenantId: profile.tenant_id,
                    userId: profile.user_id,
                    identifierHash,
                    success: true,
                    reason: 'SIGN_IN_SUCCESS',
                    ip,
                    userAgent,
                  });
              }
            } else {
              if (profile) {
                const nextAttempts = (profile.failed_login_attempts || 0) + 1;
                const isLockout = nextAttempts >= policy.lockoutThreshold;
                await d
                  .update(schema.userProfiles)
                  .set({
                    failedLoginAttempts: nextAttempts,
                    status: isLockout ? 'LOCKED' : profile.status,
                    lockedUntil: isLockout ? sql`now() + (${policy.lockoutDurationMinutes} || ' minutes')::interval` : profile.locked_until,
                  })
                  .where(eq(schema.userProfiles.userId, profile.user_id));

                await d
                  .insert(schema.loginEvents)
                  .values({
                    tenantId: profile.tenant_id,
                    userId: profile.user_id,
                    identifierHash,
                    success: false,
                    reason: isLockout ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS',
                    ip,
                    userAgent,
                  });
              } else {
                await d
                  .insert(schema.loginEvents)
                  .values({
                    tenantId: null,
                    userId: null,
                    identifierHash,
                    success: false,
                    reason: 'USER_NOT_FOUND',
                    ip,
                    userAgent,
                  });
              }
            }
          } catch (err) {
            console.error(JSON.stringify({
              level: 'warn',
              timestamp: new Date().toISOString(),
              scope: 'auth.after-hook',
              path: ctx.path,
              error: err instanceof Error ? err.message : String(err),
            }));
          }
        })();
      }),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
