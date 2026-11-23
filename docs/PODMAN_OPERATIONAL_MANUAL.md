# SP-PLASTECH ERP — Podman Operational Manual & CLI Executables

**Architecture**: Multi-Stage Linux Containers (Podman 6.x / Docker)
**Monorepo**: pnpm workspaces — `apps/web` (React 19 + Vite 6) + `apps/api` (Hono REST API) + `packages/shared` (`@erp/shared`) + PostgreSQL 16 (Drizzle ORM)
**Dockerfiles**: [`apps/api/Dockerfile`](file:///c:/Users/charu/Reboot-v1/apps/api/Dockerfile) (API) + [`containers/frontend.Dockerfile`](file:///c:/Users/charu/Reboot-v1/containers/frontend.Dockerfile) (Web)
**Compose**: [`compose.yaml`](file:///c:/Users/charu/Reboot-v1/compose.yaml) (dev) + [`compose.prod.yaml`](file:///c:/Users/charu/Reboot-v1/compose.prod.yaml) (prod)

> **Monorepo layout (row 10 extraction).** The former `frontend/` and `middleware/`
> directories are now `apps/web/` and `apps/api/`; the shared RBAC registry lives in
> `packages/shared/` (`@erp/shared`). Package management is **pnpm** (`pnpm-workspace.yaml`,
> `pnpm-lock.yaml`); the legacy `package-lock.json` files were retired. TypeScript
> compiler options are centralised in `tsconfig.base.json`.

---

## 1. Quick Executable Commands

### Command A: High-Speed Local Development Run
```bash
# 1. Build both dev images (API + Web) via the compose provider
podman compose build

# 2. Start the full stack (db -> migrate -> api -> web) in the background
podman compose up -d

# 3. Verify health
curl -fs http://localhost:4000/health   # API
curl -fs http://localhost:3000          # Web
```

### Command B: Production Compilation & Size Verification
```bash
# 1. Compile the production topology (multi-stage, target: prod)
podman compose -f compose.prod.yaml build

# 2. Inspect image size reduction (Node.js & node_modules discarded)
podman images --format "table {{.Repository}}:{{.Tag}}\t{{.Size}}" | grep sp-plastech

# 3. Run the production stack
podman compose -f compose.prod.yaml up -d

# 4. Verify HTTP 200 loopback
curl -I http://localhost:3000/
```

---

## 2. Technical Operational Manual

```
DEVELOPMENT TARGET (target: dev)
Host source + config ──► Bind Mounted (source-only) ──► Container Node.js (:3000, :4000)
Image node_modules ────► AUTHORITATIVE (never shadowed) ──► Sub-second HMR

PRODUCTION RELEASE (target: prod)
Source Tree ──► Builder Stage (pnpm run build) ──► Compiled Assets (apps/web/dist)
                                                          │
                                                          ▼
Nginx Alpine Runner (port 3000) ◄── Copy apps/web/dist ONLY (Zero Node.js)
```

### Track A: High-Speed Local Development Boot Sequence

1. **Dev Target (`target: dev`)**:
   Stops the build pipeline after the dev stage, preserving Node.js, Vite, and development tooling without triggering slow Rollup minification and asset bundling.
2. **Dual Port Mapping (`-p 3000:3000 -p 4000:4000`)**:
   Directly forwards host ports `3000` (Vite dev server) and `4000` (Hono API service) to the container.
3. **SELinux Security Context (`:Z`)**:
   The `:Z` flag configures SELinux to apply a private container label to the mounted paths, preventing permission-denied errors (`EACCES`) on Fedora, RHEL, and WSL2 Linux kernels.
4. **Source-Only Bind Mounts (no anonymous volumes)**:
   Only source + config files are bind-mounted (e.g. `./apps/api/src:/app/src:Z`). The image's freshly-installed `node_modules` stays authoritative, so dependency resolution is always correct and no opaque anonymous volume leaks or goes stale.

---

### Track B: Production Compilation, Verification, and Local Staging

1. **Full Production Compilation**:
   Runs through all 4 stages. Stage 3 compiles optimized production assets via Rollup and esbuild; Stage 4 copies only `/app/dist` into a bare Alpine runner image with `thttpd`.
2. **Image Size Inspection**:
   - `sp-plastech:dev`: **~1.1 GB** (Full Node.js runtime + devDependencies + source tree).
   - `sp-plastech:prod`: **~12 MB** (Zero Node.js runtime, bare Alpine + `thttpd` + static assets — **98.9% footprint reduction**).
3. **Background Staging Verification**:
   Runs the production container on port `8080` to verify that assets are served with proper headers without requiring Node.js.

---

### Track C: Container Lifecycle Management & Cache Purging

1. **Force Build Cache Invalidation**:
   ```bash
   podman compose down
   podman compose build --no-cache
   podman compose up -d
   ```
2. **Clean Instance Teardown & Restart**:
   ```bash
   podman compose down
   podman compose up -d
   ```
3. **Runtime Pre-Bundle Reconstruction (`--force`)**:
   To invalidate Vite's optimized dependency pre-bundling cache inside the running web container:
   ```bash
   podman exec -it sp-plastech-dev-web-1 npm run dev -- --force
   ```

