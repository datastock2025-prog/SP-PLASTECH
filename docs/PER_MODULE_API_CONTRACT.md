# Per-Module API Contract (Hono RPC) — De-Monolithized

**Status:** Implemented (row 10b)
**Rule:** §1G Rule #16 — End-to-End API Contract SSOT
**Related:** §1G Rule #16.1 (native chained Hono sub-apps), §1G Rule #7 (Zero Cross-Contamination)

---

## 1. Why this exists

The original design exposed a single monolithic type:

```ts
// apps/api/src/app.ts  (REMOVED)
export type AppType = ReturnType<typeof buildApp>;
```

and the frontend consumed it with one client:

```ts
// apps/web/src/lib/api.ts  (REMOVED)
import { hc } from 'hono/client';
import type { AppType } from '../../../api/src/app';
export const api = hc<AppType>(getApiBaseUrl());
```

### The problem

`hc<AppType>` forces `tsc` to **instantiate the entire API route type graph** —
all 22 module sub-apps, every `zValidator` schema, every response type — inside
the frontend typecheck. TypeScript's structural type instantiation is
memory-heavy, and the default Node heap (~2 GB) is exceeded:

```
FATAL ERROR: Ineffective mark-compacts near heap limit
Allocation failed - JavaScript heap out of memory
```

This is a **known Hono RPC characteristic**, not a logic bug. It gets worse as
modules are added, so it must be fixed architecturally — not by bumping the heap.

---

## 2. The fix — per-module contract types

### 2.1 API side: `apps/api/src/module-types.ts`

A **type-only barrel** that exposes one contract type per native chained Hono
sub-app:

```ts
import type { buildIdentityHonoApp } from './modules/identity/identity.hono.js';
// ...one import per module...

export type IdentityAppType = ReturnType<typeof buildIdentityHonoApp>;
export type SalesAppType = ReturnType<typeof buildSalesHonoApp>;
// ...one export per module...
```

The monolithic `AppType` is **removed** from `app.ts`. There is no whole-app
type anymore.

### 2.2 Frontend side: `apps/web/src/lib/api.ts`

A **pure factory** — no eager import of any slice:

```ts
import { hc } from 'hono/client';
import type { Hono } from 'hono';
import { getApiBaseUrl } from '../shared/config';

export function createModuleClient<T extends Hono<any, any, any>>(
  baseUrl: string = getApiBaseUrl(),
) {
  return hc<T>(baseUrl);
}
```

### 2.3 Per-module client (the consumer pattern)

Each frontend module builds its own client from **only its own slice**:

```ts
// apps/web/src/modules/identity/api/identityApi.ts
import { createModuleClient } from '@/lib/api';
import type { IdentityAppType } from '../../../../../api/src/module-types';

export const identityApi = createModuleClient<IdentityAppType>();
```

`tsc` now instantiates **only the route graph of the modules actually imported by
the code under check** — bounded memory, no OOM, and it scales as modules grow.

---

## 3. Rules for contributors

1. **Never** re-introduce a whole-app `AppType` or a full `hc<AppType>` client.
2. To call the API from a module, import that module's `*AppType` slice from
   `apps/api/src/module-types.ts` and build a client with `createModuleClient`.
3. When a new module is migrated to a native chained Hono sub-app (Rule #16.1),
   add its `*AppType` export to `module-types.ts`.
4. All `*AppType` imports are **type-only** (`import type`) — they are erased at
   build time, so no server runtime code crosses into the web bundle
   (Rule #7 — Zero Cross-Contamination).

---

## 4. Verification

Both workspaces typecheck green on the **default** Node heap (no
`--max-old-space-size` bump required):

```
pnpm --filter sp-plastech-frontend run typecheck   # exit 0
pnpm --filter sp-plastech-middleware run typecheck # exit 0
```
