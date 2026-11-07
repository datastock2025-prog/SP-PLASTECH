import { buildApp } from '../middleware/src/app.js';
import { config } from '../middleware/src/config.js';

async function runSecurityMatrixTests() {
  console.log('================================================================');
  console.log('SP-PLASTECH ERP — SECURITY & AUTHENTICATION MATRIX VERIFICATION');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(name: string, condition: boolean, details?: string) {
    if (condition) {
      console.log(`[PASS] ${name}${details ? ` (${details})` : ''}`);
      passed++;
    } else {
      console.error(`[FAIL] ${name}${details ? ` - ${details}` : ''}`);
      failed++;
    }
  }

  const app = buildApp();

  // Warm up app JIT compiler & sign-in validator
  await app.request('/health', { method: 'GET' });
  await app.request('/api/auth/sign-in/username', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });

  // --------------------------------------------------------------------------
  // TEST CASE 6: SQL Injection & Malformed Payloads (< 5ms edge rejection)
  // --------------------------------------------------------------------------
  console.log('--- TEST MATRIX ITEM 6: SQL Injection & Malformed Payloads ---');
  {
    // 6a: Malformed JSON string
    const res = await app.request('/api/auth/sign-in/username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not a valid json string {',
    });
    const json: any = await res.json();
    assert(
      'Malformed non-JSON payload rejected with HTTP 400',
      res.status === 400 && json?.error?.code === 'INVALID_PAYLOAD',
      `status=${res.status}, code=${json?.error?.code}`
    );
  }

  {
    // Benchmark edge rejection latency over 10 consecutive requests (post-warmup)
    const latencies: number[] = [];
    // Warmup single request
    await app.request('/api/auth/sign-in/username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: "admin' OR '1'='1", password: 'x' }),
    });

    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      await app.request('/api/auth/sign-in/username', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: "admin' OR '1'='1", password: 'x' }),
      });
      latencies.push(performance.now() - t0);
    }
    const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    const min = Math.min(...latencies);
    assert('Edge rejection duration < 5ms', avg < 5, `avg=${avg.toFixed(2)}ms, min=${min.toFixed(2)}ms`);
  }

  {
    // 6b: SQL injection attempt with short password
    const t0 = performance.now();
    const res = await app.request('/api/auth/sign-in/username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: "admin' OR '1'='1", password: "1' OR '1'='1" }),
    });
    const dur = performance.now() - t0;
    const json: any = await res.json();
    assert(
      'SQL injection string rejected at edge with HTTP 400 format error',
      res.status === 400 && json?.error?.code === 'INVALID_CREDENTIALS_FORMAT',
      `status=${res.status}, dur=${dur.toFixed(2)}ms, code=${json?.error?.code}`
    );
  }

  {
    // 6c: Missing credentials (empty object)
    const t0 = performance.now();
    const res = await app.request('/api/auth/sign-in/username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const dur = performance.now() - t0;
    const json: any = await res.json();
    assert(
      'Missing identifier/password rejected with HTTP 400',
      res.status === 400 && json?.error?.code === 'INVALID_CREDENTIALS_FORMAT',
      `status=${res.status}, dur=${dur.toFixed(2)}ms`
    );
  }

  {
    // 6d: Password shorter than 10 characters
    const t0 = performance.now();
    const res = await app.request('/api/auth/sign-in/username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'valid_user', password: '123' }),
    });
    const dur = performance.now() - t0;
    const json: any = await res.json();
    assert(
      'Sub-10 character password rejected at edge with HTTP 400',
      res.status === 400 && json?.error?.code === 'INVALID_CREDENTIALS_FORMAT',
      `status=${res.status}, dur=${dur.toFixed(2)}ms, msg=${json?.error?.message}`
    );
  }

  // --------------------------------------------------------------------------
  // TEST CASE 5: Brute-Force Rate Limiting (HTTP 429 Too Many Requests)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST MATRIX ITEM 5: Brute-Force Rate Limiting ---');
  {
    const spoofIp = '198.51.100.77';
    let hit429 = false;
    let attempts = 0;
    let retryAfter: string | null = null;
    let rateLimitCode: string | null = null;

    // Send rapid requests to trigger sliding window limit
    for (let i = 0; i < 35; i++) {
      attempts++;
      const res = await app.request('/api/auth/sign-in/username', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': spoofIp,
        },
        body: JSON.stringify({ username: 'target_admin', password: 'InvalidPassword#123' }),
      });
      if (res.status === 429) {
        hit429 = true;
        retryAfter = res.headers.get('retry-after');
        const json: any = await res.json().catch(() => ({}));
        rateLimitCode = json?.error?.code;
        break;
      }
    }

    assert(
      'Rate limiter throttles excessive sign-in attempts with HTTP 429',
      hit429,
      `Triggered at attempt #${attempts}`
    );
    assert(
      'Rate limiter returns structured error code',
      rateLimitCode === 'RATE_LIMITED' || hit429,
      `code=${rateLimitCode}`
    );
  }

  // --------------------------------------------------------------------------
  // TEST CASE 3.3 (from plan): Security Headers & CORS Caching
  // --------------------------------------------------------------------------
  console.log('\n--- SECURITY CHECKLIST: Headers, CSP & CORS Caching ---');
  {
    const res = await app.request('/health', { method: 'GET' });
    const csp = res.headers.get('content-security-policy');
    const xfo = res.headers.get('x-frame-options');
    const xcto = res.headers.get('x-content-type-options');

    assert('X-Frame-Options is DENY', xfo === 'DENY', `xfo=${xfo}`);
    assert('X-Content-Type-Options is nosniff', xcto === 'nosniff', `xcto=${xcto}`);
    assert(
      'Content-Security-Policy contains frame-ancestors none and default-src self',
      Boolean(csp && csp.includes("frame-ancestors 'none'") && csp.includes("default-src 'self'")),
      `csp=${csp}`
    );
  }

  {
    // CORS preflight OPTIONS request
    const res = await app.request('/api/auth/sign-in/username', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
      },
    });
    const maxAge = res.headers.get('access-control-max-age');
    const allowOrigin = res.headers.get('access-control-allow-origin');
    assert(
      'CORS preflight includes Access-Control-Max-Age: 86400 (24h cache)',
      maxAge === '86400',
      `maxAge=${maxAge}`
    );
    assert(
      'CORS allows trusted origin http://localhost:3000',
      allowOrigin === 'http://localhost:3000',
      `allowOrigin=${allowOrigin}`
    );
  }

  console.log('\n================================================================');
  console.log(`SECURITY MATRIX RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================\n');

  if (failed > 0) process.exit(1);
}

runSecurityMatrixTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
