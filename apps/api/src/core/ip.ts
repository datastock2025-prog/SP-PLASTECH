/**
 * Secure Client IP Extraction (S-02 Remediation)
 * Prevents IP spoofing via forged X-Forwarded-For or CF-Connecting-IP headers.
 *
 * Skill 4 (portability): no direct `process.env` read here. Runtime flags are
 * passed in via `c.env` (Workers bindings) or the `runtimeEnv` argument, which
 * the Node entrypoint populates from `config`.
 */

/** Node-only socket shape (present on `c.req.raw` under @hono/node-server). */
interface RawWithSocket {
  cf?: unknown;
  socket?: { remoteAddress?: string };
}

export interface IpExtractionContext {
  header: (name: string) => string | undefined;
  /** Hono `c.req.raw` (a Web `Request`); only `cf` / `socket` are read. */
  raw?: RawWithSocket | Request;
  env?: Record<string, unknown>;
}

export function extractClientIp(c: IpExtractionContext, runtimeEnv: Record<string, unknown> = {}): string {
  const raw = c.raw as RawWithSocket | undefined;

  // If running in Cloudflare Pages/Worker environment:
  const isCloudflare = Boolean(
    c.env?.CLOUDFLARE_WORKER ||
    runtimeEnv.CLOUDFLARE_WORKER ||
    runtimeEnv.CF_PAGES ||
    raw?.cf
  );

  if (isCloudflare) {
    const cfIp = c.header('cf-connecting-ip');
    if (cfIp) return cfIp.trim();
  }

  // If TRUST_PROXY is enabled (e.g. behind NGINX / Cloudflare edge), safely read headers
  const trustProxy = Boolean(runtimeEnv.TRUST_PROXY === 'true' || c.env?.TRUST_PROXY === 'true');
  if (trustProxy) {
    const cfIp = c.header('cf-connecting-ip');
    if (cfIp) return cfIp.trim();

    const xReal = c.header('x-real-ip');
    if (xReal) return xReal.trim();

    const xff = c.header('x-forwarded-for');
    if (xff) {
      const parts = xff.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length > 0) {
        return parts[0];
      }
    }
  }

  // Direct socket IP if on Node
  const socketIp = raw?.socket?.remoteAddress;
  if (socketIp) {
    return socketIp === '::1' ? '127.0.0.1' : socketIp;
  }

  // Fallback for development/local
  return 'local';
}

