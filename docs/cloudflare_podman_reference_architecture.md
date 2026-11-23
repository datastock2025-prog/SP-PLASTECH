# Cloudflare Workers & Podman Systems Architecture
## SP-PLASTECH ERP — Full-Stack Modular Monolith

### 1. Architectural Vision
This document outlines the reference architecture for SP-PLASTECH ERP as a full-stack modular monolith featuring:
- **Frontend**: React 19 / Vite SPA
- **Backend API**: Hono TypeScript Framework
- **ORM & Schema**: Drizzle ORM
- **Database**: PostgreSQL 16 — provider-agnostic (§1G Rule #19). A single standard `DATABASE_URL` consumed by the native `pg` driver works identically for local Podman, RDS, Neon, Supabase, or self-hosted Postgres.
- **Runtimes**:
  - **Local Development**: Podman containers (`frontend`, `backend`, `postgres`) orchestrated via `compose.yaml` over a shared internal network with zero SSH tunneling.
  - **Production Deployment**: Cloudflare Workers (API + Assets via `@cloudflare/workers`) connecting to Postgres over the standard `pg` driver.

---

### 2. Core Constraints & Guarantees
1. **REST Protocol Uniformity**: React communicates with Hono strictly via standard HTTP REST APIs (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`) with typed JSON response envelopes (`{ data: T[], meta: { ... } }`).
2. **Provider-Agnostic Persistence (§1G Rule #19)**: The API consumes a single standard `DATABASE_URL` via the native `pg` driver. No vendor-specific SDK, connection shim, or Hyperdrive binding is required — the same code path serves every Postgres host.
3. **Production Connection Pooling**: Production traffic is pooled by the standard `pg.Pool` (bounded `max`, statement timeouts) against the configured `DATABASE_URL`.
4. **Local Network Topology**: Local Podman containers communicate directly through internal container DNS (`db:5432`, `api:4000`, `web:3000`) without external proxy hops or SSH tunnels.
5. **SELinux Volume Compliance**: All host volume mounts in `compose.yaml` use the `:Z` shared label flag for seamless Linux/Podman security context handling.

---

### 3. Gap Analysis: Current Workspace vs. Reference Specification

| Area | Current Implementation | Target Specification | Status |
| :--- | :--- | :--- | :--- |
| **Client-Server Comm** | React Query v5 + `apiClient` / typed domain endpoints | Typed REST with Zod validation | ✅ Complete |
| **Database Schema** | Drizzle ORM + Dbmate migrations in PostgreSQL 16 | Drizzle ORM + PostgreSQL | ✅ Complete |
| **Driver Layer** | Native `pg.Pool` (`drizzle-orm/node-postgres`) in `middleware/src/database.ts` | Provider-agnostic `pg` driver over a standard `DATABASE_URL` (§1G Rule #19) | ✅ Complete |
| **Cloudflare Config** | `middleware/wrangler.jsonc` with static assets | `wrangler.jsonc` with static assets, no vendor DB binding | ✅ Complete |
| **Podman Compose** | `compose.yaml` with 4 services (`db`, `migrate`, `api`, `web`) | Minimized `compose.yaml` with `:Z` volume mounts | 🔄 In Progress |
| **Internal Networking** | Container names `db:5432`, `api:4000` | Shared Podman network without SSH dependencies | 🔄 In Progress |

---

### 4. Implementation Details

#### 4.1 Database Driver Setup (`middleware/src/database.ts`)
The database connection is provider-agnostic (§1G Rule #19): a single standard `DATABASE_URL` is consumed by the native `pg` driver. TLS is decided from the standard `sslmode` parameter in the connection string, never from a vendor hostname — so the same code serves local Podman, RDS, Neon, Supabase, or self-hosted Postgres.

```typescript
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

export function createDatabaseClient(connectionString: string) {
  // §1G Rule #19 — decide TLS from the standard `sslmode` parameter, not a vendor host.
  const isCloud = /[?&]sslmode=(require|verify-ca|verify-full)/.test(connectionString);
  const pool = new pg.Pool({
    connectionString,
    max: 20,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 30_000,
    ssl: isCloud ? { rejectUnauthorized: false } : undefined,
  });
  return drizzle(pool, { schema });
}
```

#### 4.2 Minimized Podman `compose.yaml`
```yaml
name: sp-plastech-dev

services:
  db:
    image: docker.io/library/postgres:16-alpine
    container_name: sp-plastech-dev-db-1
    environment:
      POSTGRES_USER: erp
      POSTGRES_PASSWORD: ${DEV_DB_PASSWORD:-erp_local_only}
      POSTGRES_DB: erp
    ports: [ "5432:5432" ]
    volumes: [ pgdata:/var/lib/postgresql/data:Z ]
    healthcheck: { test: [ "CMD-SHELL", "pg_isready -U erp" ], interval: 5s, retries: 10 }

  api:
    image: sp-plastech-dev-api:latest
    build: { context: ./middleware, dockerfile: Dockerfile, target: dev }
    command: npm run dev
    environment:
      DATABASE_URL: postgres://erp:${DEV_DB_PASSWORD:-erp_local_only}@db:5432/erp
      PORT: "4000"
    ports: [ "4000:4000" ]
    volumes:
      - "./middleware/src:/app/src:Z"
      - "./middleware/package.json:/app/package.json:Z"
    depends_on: { db: { condition: service_healthy } }

  web:
    image: sp-plastech-dev-web:latest
    build: { context: ., dockerfile: containers/frontend.Dockerfile, target: dev }
    command: npm run dev
    environment:
      BACKEND_URL: http://api:4000
      VITE_API_URL: http://localhost:3000
    ports: [ "3000:3000" ]
    volumes:
      - "./frontend/src:/workspace/frontend/src:Z"
      - "./frontend/package.json:/workspace/frontend/package.json:Z"
      - "/workspace/frontend/node_modules"
    depends_on: { api: { condition: service_started } }

volumes:
  pgdata:
    name: sp-plastech-dev_pgdata
```

#### 4.3 Cloudflare Worker Configuration (`middleware/wrangler.jsonc`)
No vendor database binding is declared — the Worker reads the standard `DATABASE_URL` secret and connects with the native `pg` driver (§1G Rule #19).
```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "sp-plastech-erp",
  "main": "src/index.ts",
  "compatibility_date": "2026-10-14",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": "../frontend/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api", "/api/*"]
  }
}
```
