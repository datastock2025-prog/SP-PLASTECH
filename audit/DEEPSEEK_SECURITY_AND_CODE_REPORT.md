# DEEPSEEK SECURITY, CONCURRENCY & CODE CONSISTENCY AUDIT REPORT & PLAYBOOK

**Target Architecture:** 160-Screen Enterprise ERP (Vibe-Coded Repository)  
**Tech Stack:** TypeScript Monorepo (`pnpm` + `Turborepo`) | Modular Monolith (`React` + `Hono` + `Drizzle ORM` + `PostgreSQL/Supabase`)  
**Hosting & Portability Target:** Cloudflare Workers + Hyperdrive + Supabase (100% Portable to Node.js / Bun / Docker / VPS)  

---

## 1. Executive Summary & Audit Objectives

Vibe-coded repositories built rapidly across 160+ screens frequently accumulate hidden defects that compile cleanly but fail under concurrent multi-user load, slow networks, or security penetration testing. This document provides:

1. **The 12-Skill Forensic Audit Framework** tailored to your ERP stack.
2. **The 4-Batch Execution Strategy** to audit a 160-screen repository systematically without exceeding LLM context limits.
3. **An Automated CLI Runner Script (`scripts/run-deepseek-audit.ts`)** using the DeepSeek API (`deepseek-reasoner` / `deepseek-chat`) to scan your codebase and populate findings.
4. **Structured Report Templates** to track, triage, and verify fixes across every file.

---

## 2. How to Run This Audit Across Your Whole Repository Efficiently

Do **not** paste your entire monorepo into a single prompt—large context dumps cause reasoning models to skim and overlook subtle authorization or race-condition bugs. Run the audit in **4 focused batches** in order of business risk:

| Batch | Target Workspace Paths | Primary Audit Focus | Critical Skills Applied |
| :--- | :--- | :--- | :--- |
| **Batch 1: Core Infrastructure & DB** | `packages/database/**`<br>`apps/api/src/app.ts`<br>`apps/api/src/middleware/**`<br>`apps/api/src/entrypoints/**`<br>`apps/api/src/workers/**` | Connection pooling (`prepare: false`), Hyperdrive vs. `DATABASE_URL`, CORS/CSRF, Auth session resolution, and Transactional Outbox locking (`FOR UPDATE SKIP LOCKED`). | Skills 3, 4, 7, 8, 9, 10, 12 |
| **Batch 2: Tier 1 Financial & Stock Modules** | `packages/modules/sales/**`<br>`packages/modules/inventory/**`<br>`packages/modules/accounting/**`<br>`packages/modules/payments/**`<br>`packages/modules/procurement/**` | Multi-tenant IDOR leaks, row-level locking (`FOR UPDATE`), `Idempotency-Key` enforcement, `bigint`/numeric currency math, and GST e-Invoice (IRN) immutability. | Skills 1, 5, 6, 7, 10, 11, 12 |
| **Batch 3: Tier 2 & Tier 3 Modules** | `packages/modules/hr/**`<br>`packages/modules/manufacturing/**`<br>`packages/modules/customers/**`<br>`packages/modules/reports/**`<br>`packages/shared-types/**` | 160-screen `requireScreen()` guards, cursor pagination, tenant-first composite indexes, and async worker offloading. | Skills 1, 2, 3, 5, 6, 7 |
| **Batch 4: React App Shell & 160 Screens** | `apps/web/src/shell/**`<br>`apps/web/src/features/**`<br>`packages/ui/**` | Raw `fetch()` drift bypassing Hono RPC (`hc`), XSS (`dangerouslySetInnerHTML`), `localStorage` token leaks, `@erp/ui` wrapper compliance, and responsive container grids. | Skills 1, 2, 3, 4, 8, 9 |

### Execution Workflow
1. **Run Automated Static Scanners First (Free & Instant):**
   - `pnpm audit --audit-level=high` (Known dependency CVEs)
   - `npx gitleaks detect --source .` (Hardcoded secrets & credentials)
   - `pnpm typecheck && pnpm lint` (Boundary & edge portability rules)
2. **Run DeepSeek Batch Audits (Batches 1 → 4):**
   - Feed 5–10 related files per API call using the Master Prompt in **Section 3** or run the automated CLI script in **Section 4**.
3. **Fix & Verify with Playwright:**
   - Apply patches, re-run the affected batch to confirm a clean sign-off (`✅`), and run your **160-screen Playwright E2E suite** to ensure zero regressions.

---

## 3. Master 12-Skill DeepSeek Audit Prompt

Copy and paste this exact prompt when auditing each batch of files with **DeepSeek-R1 (`deepseek-reasoner`)**:

```markdown
# SYSTEM ROLE: PRINCIPAL APPSEC & ERP ARCHITECTURE AUDITOR
You are executing a forensic code consistency, concurrency, and cybersecurity audit on a **160-screen Vibe-Coded Enterprise ERP** built inside a **TypeScript Monorepo (pnpm + Turborepo)** using **React, Hono, Drizzle ORM, and PostgreSQL (Supabase)** targeted for **Cloudflare Edge + Portable Node/Docker**.

Inspect every provided file systematically across **ALL 12 AUDIT SKILLS** below:

### PART 1: CODE CONSISTENCY & PORTABILITY SKILLS (SKILLS 1–4)
- **[SKILL 1] Vibe-Code Pattern Drift Audit:** Flag React screens bypassing typed Hono RPC (`hc<AppType>`) and TanStack Query (e.g., raw `fetch()`, `axios`, or `useEffect` fetching), duplicate Zod schemas outside `packages/shared-types`, or cross-module internal imports (`@erp/modules-*/src/internal/*`).
- **[SKILL 2] Dead Code & Ghost Dependency Audit:** Identify unused exports, unreachable branches, orphaned routes not in `SCREEN_REGISTRY`, and commented-out vibe-code blocks.
- **[SKILL 3] Type-Safety & `any` Escape Audit:** Flag every `: any`, `as any`, `@ts-ignore`, `@ts-expect-error`, and unsafe non-null assertion (`!.`).
- **[SKILL 4] Edge & Platform Portability Audit:** Flag any `process.env` access or `node:*` imports (`node:fs`, `node:crypto`, `node:buffer`, `node:path`) outside `apps/api/src/entrypoints/node-*.ts`. Verify database access uses request-scoped `c.get('db')` created via `createDb` (`prepare: false`).

### PART 2: VULNERABILITY & CYBERSECURITY SKILLS (SKILLS 5–9)
- **[SKILL 5] Multi-Tenant IDOR / BOLA Audit (CRITICAL):** Verify every Drizzle `SELECT`, `UPDATE`, and `DELETE` filters by the authenticated `tenantId` from the verified server session (`c.get('user').tenantId`), never trusting `tenantId` from request body/query/params.
- **[SKILL 6] 160-Screen RBAC & Route Guard Audit:** Verify every Hono route enforces authentication middleware AND `requireScreen('<screenKey>')` matching `SCREEN_REGISTRY`.
- **[SKILL 7] SQL Injection & Drizzle Raw-Query Audit:** Inspect every usage of Drizzle's `sql` template tag (`sql.raw()`, dynamic `ORDER BY`, raw `WHERE` strings) for unparameterized input.
- **[SKILL 8] XSS, CSRF & Session Security Audit:** Flag `dangerouslySetInnerHTML`, unsanitized dynamic `href` URLs (`javascript:`), tokens stored in `localStorage`/`sessionStorage`, and wildcard CORS (`origin: '*'`) with credentials.
- **[SKILL 9] Secret & Hardcoded Credential Audit:** Scan for hardcoded API keys, JWT secrets, Supabase keys, database URLs, or test passwords.

### PART 3: ERP BUSINESS LOGIC & CONCURRENCY SKILLS (SKILLS 10–12)
- **[SKILL 10] Concurrency & Race Condition Audit:** Inspect stock deductions, ledger postings, and sequential invoice numbering for missing `db.transaction()` + `SELECT ... FOR UPDATE` locks or missing `idempotencyMiddleware` (`Idempotency-Key` header) on `POST`/`PUT`/`PATCH` routes.
- **[SKILL 11] Financial Precision & Float Leak Audit:** Flag JavaScript `number`/`float` arithmetic on currency amounts, GST tax splits (CGST/SGST/IGST), or discounts. Require `bigint` (paise/cents) or `numeric(18, 4)`.
- **[SKILL 12] GST Immutability & Transactional Outbox Audit:** Verify posted invoices (`status !== 'DRAFT'` or `irn !== null`) cannot be edited or deleted (enforcing the 24-hour Cancel window vs. post-24h Credit/Debit Note rule). Flag synchronous external HTTP calls (GST IRP, emails) inside HTTP handlers or DB transactions instead of `system.outbox_events`.

### OUTPUT FORMAT
1. Output a Markdown table: `| File Path | Skill ID & Name | Severity | Line(s) | Summary |`
2. For each issue, provide **Why It Is Dangerous** and **Exact Patched Code**.
3. For clean files, output: `✅ [File Path]: Passed all 12 ERP Security, Concurrency & Portability checks.`
```

---

## 4. Automated CLI Batch Runner Script (`scripts/run-deepseek-audit.ts`)

Save this script in your monorepo root (`scripts/run-deepseek-audit.ts`) and run it with `DEEPSEEK_API_KEY=sk-... npx tsx scripts/run-deepseek-audit.ts` to scan your batches automatically and append all findings into `DEEPSEEK_SECURITY_AND_CODE_REPORT.md`:

```typescript
import fs from 'node:fs';
import path from 'node:path';

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
if (!DEEPSEEK_API_KEY) {
  console.error('Missing DEEPSEEK_API_KEY environment variable.');
  process.exit(1);
}

const BATCHES: Array<{ name: string; dirs: string[] }> = [
  {
    name: 'Batch 1: Core Infrastructure & Database',
    dirs: ['packages/database/src', 'apps/api/src'],
  },
  {
    name: 'Batch 2: Tier 1 Financial & Stock Modules',
    dirs: [
      'packages/modules/sales/src',
      'packages/modules/inventory/src',
      'packages/modules/accounting/src',
      'packages/modules/payments/src',
    ],
  },
  {
    name: 'Batch 3: Tier 2 & Tier 3 Modules',
    dirs: ['packages/modules/hr/src', 'packages/modules/customers/src', 'packages/shared-types/src'],
  },
  {
    name: 'Batch 4: React App Shell & UI',
    dirs: ['apps/web/src/shell', 'apps/web/src/features', 'packages/ui/src'],
  },
];

function collectTsFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist') {
      files.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

async function auditFileChunk(batchName: string, files: string[]): Promise<string> {
  const bundle = files
    .map((f) => `### FILE: ${f}
\`\`\`typescript
${fs.readFileSync(f, 'utf-8')}
\`\`\``)
    .join('

');

  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'deepseek-reasoner',
      messages: [
        {
          role: 'system',
          content:
            'You are a Principal AppSec & ERP Architect auditing TypeScript Monorepo code (React, Hono, Drizzle, PostgreSQL/Supabase) across 12 security, concurrency, financial precision, and edge portability skills.',
        },
        {
          role: 'user',
          content: `Audit this chunk from **${batchName}** against all 12 ERP Security, Concurrency & Portability skills. Output a Markdown severity table (CRITICAL/HIGH/MEDIUM/LOW) and exact patched TypeScript fixes.

${bundle}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`DeepSeek API Error: ${response.status} ${await response.text()}`);
  }

  const data = (await response.json()) as {
    choices: Array<{ message: { content: string } }>;
  };
  return data.choices[0]?.message?.content ?? 'No output returned.';
}

async function main() {
  const outFile = 'DEEPSEEK_AUDIT_FINDINGS.md';
  fs.writeFileSync(outFile, `# DeepSeek Automated 12-Skill ERP Audit Findings

Generated: ${new Date().toISOString()}

`);

  for (const batch of BATCHES) {
    console.log(`
Starting ${batch.name}...`);
    const allFiles = batch.dirs.flatMap((d) => collectTsFiles(d));
    const chunks = chunkArray(allFiles, 6); // 6 files per chunk for deep reasoning accuracy

    fs.appendFileSync(outFile, `## ${batch.name} (${allFiles.length} files)

`);

    for (let i = 0; i < chunks.length; i++) {
      console.log(`  Auditing chunk ${i + 1}/${chunks.length} (${chunks[i].length} files)...`);
      const result = await auditFileChunk(batch.name, chunks[i]);
      fs.appendFileSync(outFile, `### Chunk ${i + 1}

${result}

---

`);
    }
  }

  console.log(`
Audit complete! Full report saved to ${outFile}`);
}

main().catch(console.error);
```

---

## 5. Audit Findings Scoreboard & Triage Log

Use this template to track remediation progress across your engineering team until all `CRITICAL` and `HIGH` items are closed:

### Severity Remediation SLA
- **`CRITICAL` (Fix Immediately — Block Deploy):** Cross-tenant IDOR leaks, missing `requireScreen()` guards on financial/admin endpoints, SQL injection, leaked secrets, or editable posted GST invoices.
- **`HIGH` (Fix Before Production Release):** Missing `SELECT ... FOR UPDATE` locks on stock/ledger mutations, missing `Idempotency-Key` middleware on Tier 1 endpoints, or JavaScript float math on currency/GST amounts.
- **`MEDIUM` (Fix in Next Sprint):** `process.env` or `node:*` imports breaking Cloudflare Edge portability, synchronous external HTTP calls blocking Hono handlers, or raw `fetch()` bypassing Hono RPC (`hc`).
- **`LOW` (Backlog Cleanup):** Unused vibe-code exports, `: any` type escapes, and missing `onMouseEnter` query prefetching.

### Master Findings Table

| Finding ID | Batch | File Path & Line | Skill Violated | Severity | Issue Summary | Status (`OPEN` / `FIXED` / `VERIFIED`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `SEC-001` | Batch 1 | `apps/api/src/app.ts` | Skill 8 (CORS/CSRF) | `PENDING AUDIT` | Run Batch 1 scan to populate | `OPEN` |
| `SEC-002` | Batch 2 | `packages/modules/sales/src/...` | Skill 5 (Tenant IDOR) | `PENDING AUDIT` | Run Batch 2 scan to populate | `OPEN` |
| `CON-001` | Batch 2 | `packages/modules/inventory/src/...` | Skill 10 (Race Condition) | `PENDING AUDIT` | Run Batch 2 scan to populate | `OPEN` |
| `FIN-001` | Batch 2 | `packages/modules/accounting/src/...` | Skill 11 & 12 (Float / GST) | `PENDING AUDIT` | Run Batch 2 scan to populate | `OPEN` |
| `PRT-001` | Batch 4 | `apps/web/src/features/...` | Skill 1 & 4 (Drift / Edge) | `PENDING AUDIT` | Run Batch 4 scan to populate | `OPEN` |

---

## 6. Final Pre-Production Sign-Off Checklist

Before deploying your 160-screen ERP to **Cloudflare (Pages + Workers + Hyperdrive) + Supabase**:

- [ ] **Batch 1–4 DeepSeek Audits:** Zero `CRITICAL` or `HIGH` findings remaining.
- [ ] **Multi-Tenant Isolation:** Every Drizzle query verified to enforce `eq(table.tenantId, session.tenantId)`.
- [ ] **160-Screen Access Matrix:** Every route verified to enforce `requireScreen('<screenKey>')` on the Hono backend and `<ScreenGuard>` in the React App Shell.
- [ ] **Tier 1 Concurrency & Idempotency:** All Sales, Inventory, Accounting, and Payment mutations protected by `idempotencyMiddleware` and `SELECT ... FOR UPDATE` transactions.
- [ ] **GST E-Invoice Compliance:** Posted IRN invoices locked against `UPDATE`/`DELETE`, with 24-hour Cancel and post-24h Credit/Debit Note flows verified.
- [ ] **Edge Portability:** `pnpm lint` passes with zero `node:*` or `process.env` violations outside `entrypoints/node-*.ts`, and `createDb` uses `prepare: false`.
- [ ] **Playwright 160-Screen E2E Suite:** All 160 screens pass layout overflow checks across Mobile (`375px`), Tablet (`768px`), and Desktop (`1440px`) with P95 screen transitions `< 350ms`.
