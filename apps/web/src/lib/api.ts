/**
 * §1G Rule #16 — End-to-End API Contract SSOT (per-module Hono RPC client).
 *
 * DE-MONOLITHIZED (row 10b): there is NO full-app `hc<AppType>` client and NO
 * monolithic `AppType`. Instantiating the whole-app type forced `tsc` to build
 * the type graph of all 22 module sub-apps at once, which OOMs the frontend
 * typecheck as the API grows.
 *
 * Instead, this module exports a single factory, `createModuleClient<T>()`.
 * Each frontend module imports ONLY its own contract slice from
 * `apps/api/src/module-types.ts` and builds its own client, e.g.:
 *
 *   // apps/web/src/modules/identity/api/identityApi.ts
 *   import { createModuleClient } from '@/lib/api';
 *   import type { IdentityAppType } from '../../../../../api/src/module-types';
 *   export const identityApi = createModuleClient<IdentityAppType>();
 *
 * `tsc` then instantiates only the route graph of the modules actually imported
 * by the code under check — bounded memory, no OOM.
 *
 * The `*AppType` imports are TYPE-ONLY (`import type`), fully erased at build
 * time, so they respect Rule #7 (Zero Cross-Contamination): no server runtime
 * code crosses into the web bundle — only the type shape flows across.
 *
 * See `docs/PER_MODULE_API_CONTRACT.md` for the full architecture.
 */
import { hc } from 'hono/client';
import type { Hono } from 'hono';

import { getApiBaseUrl } from '../shared/config';

/**
 * Build a typed Hono RPC client for a single module sub-app type. Base URL is
 * origin-agnostic (relative `/api` by default) so it works on localhost, LAN
 * IPs, and production without CORS.
 */
export function createModuleClient<T extends Hono<any, any, any>>(
  baseUrl: string = getApiBaseUrl(),
) {
  return hc<T>(baseUrl);
}

export default createModuleClient;
