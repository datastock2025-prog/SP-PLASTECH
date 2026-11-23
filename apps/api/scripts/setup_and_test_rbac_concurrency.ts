import { pool, getDrizzle, schema } from '../src/database.js';
import { hashPassword } from '../src/hash.js';
import { eq, and, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

const API_BASE = 'http://localhost:4000';

async function main() {
  console.log('================================================================');
  console.log('SP-PLASTECH ERP — RBAC ROLES, MULTI-USER SEEDING & CONCURRENCY TEST');
  console.log('================================================================\n');

  const d = getDrizzle();

  // 1. Get Tenant and default plant
  const [tenant] = await d.select().from(schema.tenants).limit(1);
  if (!tenant) throw new Error('Tenant not found');
  const tenantId = tenant.id;
  console.log(`[INFO] Tenant ID: ${tenantId} (${tenant.name})`);

  const [defaultPlant] = await d.select().from(schema.plants).where(and(eq(schema.plants.tenantId, tenantId), isNull(schema.plants.deletedAt))).limit(1);
  const plantId = defaultPlant ? defaultPlant.id : null;
  console.log(`[INFO] Default Plant ID: ${plantId} (${defaultPlant?.name || 'None'})`);

  // 2. Define and Seed Roles
  const rolesConfig = [
    {
      code: 'QUALITY_INSPECTOR',
      name: 'Quality Assurance Inspector',
      description: 'Quality inspection, NCR, and CAPA management with read-only master data access',
      permissions: [
        { action: 'manage', subject: 'InspectionPlan' },
        { action: 'manage', subject: 'NonConformanceReport' },
        { action: 'manage', subject: 'CAPA' },
        { action: 'manage', subject: 'QualityReport' },
        { action: 'read', subject: 'Item' },
        { action: 'read', subject: 'Plant' },
        { action: 'read', subject: 'Preference' },
        { action: 'update', subject: 'Preference' },
        { action: 'manage', subject: 'Session' },
      ],
    },
    {
      code: 'SALES_REPRESENTATIVE',
      name: 'Sales & Commercial Representative',
      description: 'Sales order management, customer relationship and sales reports with read-only master data access',
      permissions: [
        { action: 'manage', subject: 'SalesOrder' },
        { action: 'manage', subject: 'Customer' },
        { action: 'manage', subject: 'SalesAnalytics' },
        { action: 'read', subject: 'Item' },
        { action: 'read', subject: 'Plant' },
        { action: 'read', subject: 'Preference' },
        { action: 'update', subject: 'Preference' },
        { action: 'manage', subject: 'Session' },
      ],
    },
  ];

  const roleMap = new Map<string, string>();

  for (const r of rolesConfig) {
    const [existing] = await d.select().from(schema.roles).where(and(eq(schema.roles.tenantId, tenantId), eq(schema.roles.code, r.code), isNull(schema.roles.deletedAt)));
    if (existing) {
      await d.update(schema.roles).set({
        name: r.name,
        description: r.description,
        permissions: r.permissions,
        updatedAt: new Date(),
      }).where(eq(schema.roles.id, existing.id));
      roleMap.set(r.code, existing.id);
      console.log(`[OK] Role updated: ${r.code} (${existing.id})`);
    } else {
      const [created] = await d.insert(schema.roles).values({
        tenantId,
        code: r.code,
        name: r.name,
        description: r.description,
        permissions: r.permissions,
        isSystem: false,
      }).returning();
      roleMap.set(r.code, created.id);
      console.log(`[OK] Role created: ${r.code} (${created.id})`);
    }
  }

  // 3. Define and Seed Users
  const usersConfig = [
    {
      username: 'rajesh_qc',
      email: 'rajesh.qc@spplastech.com',
      fullName: 'Rajesh Kumar (QA Lead)',
      department: 'Quality Assurance',
      designation: 'Senior Quality Inspector',
      roleCode: 'QUALITY_INSPECTOR',
      password: 'Quality!2026#Secure',
    },
    {
      username: 'ananya_sales',
      email: 'ananya.sales@spplastech.com',
      fullName: 'Ananya Sharma (Sales Exec)',
      department: 'Sales & Commercial',
      designation: 'Senior Sales Executive',
      roleCode: 'SALES_REPRESENTATIVE',
      password: 'Sales!2026#Secure',
    },
  ];

  for (const u of usersConfig) {
    const roleId = roleMap.get(u.roleCode)!;
    const passwordHash = await hashPassword(u.password);

    // Check if user exists in `user` table
    const [existingUser] = await d.select().from(schema.user).where(eq(schema.user.username, u.username));
    let userId = existingUser?.id;

    if (!userId) {
      userId = randomUUID().replace(/-/g, '');
      await d.insert(schema.user).values({
        id: userId,
        name: u.fullName,
        email: u.email,
        emailVerified: true,
        username: u.username,
        displayUsername: u.username,
      });

      await d.insert(schema.account).values({
        id: randomUUID().replace(/-/g, ''),
        accountId: userId,
        providerId: 'credential',
        userId: userId,
        password: passwordHash,
      });

      await d.insert(schema.userProfiles).values({
        userId,
        tenantId,
        roleId,
        fullName: u.fullName,
        department: u.department,
        designation: u.designation,
        status: 'ACTIVE',
        mustChangePassword: false,
        primaryPlantId: plantId,
      });

      if (plantId) {
        await d.insert(schema.plantUser).values({
          plantId,
          userId,
          tenantId,
        }).onConflictDoNothing();
      }

      await d.insert(schema.userPreferences).values({
        userId,
        tenantId,
      }).onConflictDoNothing();

      console.log(`[OK] User created: ${u.username} (${u.email}) with role ${u.roleCode}`);
    } else {
      // Update account password & profile
      await d.update(schema.account).set({
        password: passwordHash,
        updatedAt: new Date(),
      }).where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, 'credential')));

      await d.update(schema.userProfiles).set({
        roleId,
        fullName: u.fullName,
        department: u.department,
        designation: u.designation,
        status: 'ACTIVE',
        mustChangePassword: false,
        updatedAt: new Date(),
      }).where(eq(schema.userProfiles.userId, userId));

      console.log(`[OK] User updated: ${u.username} (${u.email}) with role ${u.roleCode}`);
    }
  }

  console.log('\n--- AUTHENTICATION & SESSION RETRIEVAL ---');

  async function loginAndGetCookie(identifier: string, password: string): Promise<string> {
    const res = await fetch(`${API_BASE}/api/auth/sign-in/username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: identifier, password }),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Login failed for ${identifier}: ${res.status} ${err}`);
    }
    const setCookie = res.headers.get('set-cookie');
    if (!setCookie) throw new Error(`No set-cookie returned for ${identifier}`);
    // Extract better-auth.session_token
    const match = setCookie.match(/better-auth\.session_token=([^;]+)/);
    if (!match) throw new Error(`session_token cookie not found in: ${setCookie}`);
    return `better-auth.session_token=${match[1]}`;
  }

  const adminCookie = await loginAndGetCookie('admin', 'Plas!Tech#Boot91');
  console.log('[PASS] Admin login successful');

  const qcCookie = await loginAndGetCookie('rajesh_qc', 'Quality!2026#Secure');
  console.log('[PASS] Quality user (rajesh_qc) login successful');

  const salesCookie = await loginAndGetCookie('ananya_sales', 'Sales!2026#Secure');
  console.log('[PASS] Sales user (ananya_sales) login successful');

  console.log('\n--- RBAC SECURITY MATRIX VERIFICATION ---');

  async function testRoute(name: string, cookie: string, path: string, expectedStatus: number) {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { Cookie: cookie },
    });
    const passed = res.status === expectedStatus;
    if (passed) {
      console.log(`  [PASS] ${name} -> HTTP ${res.status} (Expected ${expectedStatus})`);
    } else {
      console.error(`  [FAIL] ${name} -> HTTP ${res.status} (Expected ${expectedStatus})`);
    }
    return passed;
  }

  let totalRbacTests = 0;
  let passedRbacTests = 0;

  async function verify(name: string, cookie: string, path: string, expectedStatus: number) {
    totalRbacTests++;
    const ok = await testRoute(name, cookie, path, expectedStatus);
    if (ok) passedRbacTests++;
  }

  // Rajesh QC Tests
  console.log('1. Quality Inspector (Rajesh Kumar):');
  await verify('QC Inspector accesses /api/v1/qc-inspections', qcCookie, '/api/v1/qc-inspections', 200);
  await verify('QC Inspector accesses /api/v1/items', qcCookie, '/api/v1/items', 200);
  await verify('QC Inspector accesses /api/v1/me', qcCookie, '/api/v1/me', 200);
  await verify('QC Inspector accesses /api/v1/me/sessions', qcCookie, '/api/v1/me/sessions', 200);
  await verify('QC Inspector BLOCKED from /api/v1/sales-orders (403)', qcCookie, '/api/v1/sales-orders', 403);
  await verify('QC Inspector BLOCKED from /api/v1/customers (403)', qcCookie, '/api/v1/customers', 403);
  await verify('QC Inspector BLOCKED from /api/v1/users (403)', qcCookie, '/api/v1/users', 403);
  await verify('QC Inspector BLOCKED from /api/v1/roles (403)', qcCookie, '/api/v1/roles', 403);

  // Ananya Sales Tests
  console.log('2. Sales Representative (Ananya Sharma):');
  await verify('Sales Rep accesses /api/v1/sales-orders', salesCookie, '/api/v1/sales-orders', 200);
  await verify('Sales Rep accesses /api/v1/customers', salesCookie, '/api/v1/customers', 200);
  await verify('Sales Rep accesses /api/v1/items', salesCookie, '/api/v1/items', 200);
  await verify('Sales Rep accesses /api/v1/me', salesCookie, '/api/v1/me', 200);
  await verify('Sales Rep accesses /api/v1/me/sessions', salesCookie, '/api/v1/me/sessions', 200);
  await verify('Sales Rep BLOCKED from /api/v1/qc-inspections (403)', salesCookie, '/api/v1/qc-inspections', 403);
  await verify('Sales Rep BLOCKED from /api/v1/users (403)', salesCookie, '/api/v1/users', 403);
  await verify('Sales Rep BLOCKED from /api/v1/roles (403)', salesCookie, '/api/v1/roles', 403);

  // Super Admin Tests
  console.log('3. Super Administrator:');
  await verify('Admin accesses /api/v1/qc-inspections', adminCookie, '/api/v1/qc-inspections', 200);
  await verify('Admin accesses /api/v1/sales-orders', adminCookie, '/api/v1/sales-orders', 200);
  await verify('Admin accesses /api/v1/users', adminCookie, '/api/v1/users', 200);
  await verify('Admin accesses /api/v1/roles', adminCookie, '/api/v1/roles', 200);
  await verify('Admin accesses /api/v1/items', adminCookie, '/api/v1/items', 200);

  console.log(`\nRBAC Verification Summary: ${passedRbacTests}/${totalRbacTests} passed.\n`);

  // --------------------------------------------------------------------------
  // CONCURRENT 3-USER PERFORMANCE & STRESS LOAD TEST
  // --------------------------------------------------------------------------
  console.log('--- 3-USER SIMULTANEOUS CONCURRENCY & PERFORMANCE BENCHMARK ---');
  console.log('Simulating 3 concurrent users executing real workloads simultaneously...');

  interface RequestMetric {
    user: string;
    route: string;
    status: number;
    durationMs: number;
  }

  const metrics: RequestMetric[] = [];
  const testDurationMs = 6000; // 6 seconds stress run
  const startTime = Date.now();

  async function simulateUserWorkload(user: string, cookie: string, routes: string[]) {
    let iteration = 0;
    while (Date.now() - startTime < testDurationMs) {
      iteration++;
      const route = routes[iteration % routes.length];
      const t0 = performance.now();
      try {
        const res = await fetch(`${API_BASE}${route}`, {
          headers: { Cookie: cookie },
        });
        const durationMs = performance.now() - t0;
        metrics.push({ user, route, status: res.status, durationMs });
      } catch (err: any) {
        const durationMs = performance.now() - t0;
        metrics.push({ user, route, status: 599, durationMs });
      }
      // Small real-world think time (10ms)
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  // Run all 3 concurrent user loops in parallel
  await Promise.all([
    simulateUserWorkload('Super Admin', adminCookie, [
      '/api/v1/me',
      '/api/v1/items?limit=20',
      '/api/v1/users?limit=10',
      '/api/v1/roles',
      '/api/v1/qc-inspections?limit=20',
      '/api/v1/sales-orders?limit=20',
    ]),
    simulateUserWorkload('Rajesh QC', qcCookie, [
      '/api/v1/me',
      '/api/v1/items?limit=20',
      '/api/v1/qc-inspections?limit=20',
      '/api/v1/me/sessions',
      '/api/v1/me/preferences',
    ]),
    simulateUserWorkload('Ananya Sales', salesCookie, [
      '/api/v1/me',
      '/api/v1/items?limit=20',
      '/api/v1/sales-orders?limit=20',
      '/api/v1/customers?limit=20',
      '/api/v1/me/sessions',
      '/api/v1/me/preferences',
    ]),
  ]);

  const totalRequests = metrics.length;
  const elapsedSec = (Date.now() - startTime) / 1000;
  const throughput = Math.round(totalRequests / elapsedSec);

  const latencies = metrics.map((m) => m.durationMs).sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] || 0;
  const max = latencies[latencies.length - 1] || 0;
  const min = latencies[0] || 0;
  const avg = latencies.reduce((a, b) => a + b, 0) / (latencies.length || 1);

  const errors = metrics.filter((m) => m.status >= 500);

  console.log(`\n=================== PERFORMANCE BENCHMARK RESULTS ===================`);
  console.log(`Total Requests Executed: ${totalRequests}`);
  console.log(`Test Duration:           ${elapsedSec.toFixed(2)}s`);
  console.log(`System Throughput:       ${throughput} req/sec`);
  console.log(`Latency (Min):           ${min.toFixed(2)}ms`);
  console.log(`Latency (P50 Median):    ${p50.toFixed(2)}ms`);
  console.log(`Latency (Average):       ${avg.toFixed(2)}ms`);
  console.log(`Latency (P95):           ${p95.toFixed(2)}ms`);
  console.log(`Latency (P99):           ${p99.toFixed(2)}ms`);
  console.log(`Latency (Max):           ${max.toFixed(2)}ms`);
  console.log(`Server Errors (5xx):     ${errors.length} (${((errors.length / totalRequests) * 100).toFixed(2)}%)`);
  console.log(`====================================================================\n`);

  // Breakdown by user
  ['Super Admin', 'Rajesh QC', 'Ananya Sales'].forEach((u) => {
    const userMetrics = metrics.filter((m) => m.user === u);
    const userAvg = userMetrics.reduce((acc, m) => acc + m.durationMs, 0) / (userMetrics.length || 1);
    console.log(`  User: ${u.padEnd(14)} -> ${userMetrics.length} requests, Avg Latency: ${userAvg.toFixed(2)}ms`);
  });

  await pool.end();
  process.exit(passedRbacTests === totalRbacTests && errors.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
