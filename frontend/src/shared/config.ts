/**
 * Application Runtime Configuration Helper
 *
 * Resolves the API base URL. The default is a RELATIVE path (e.g. `/api`), which is
 * origin-agnostic: the browser resolves it against whatever host served the page
 * (localhost, 127.0.0.1, a LAN IP, or a production domain). This is the enterprise
 * same-origin pattern — the frontend and the `/api` proxy live on one origin, so
 * there is no CORS and no host-mismatch bug (e.g. page on 127.0.0.1 calling an
 * absolute http://localhost:3000, which is a different origin and hangs/fails).
 *
 * Only set VITE_API_URL when the API genuinely lives on a DIFFERENT origin
 * (e.g. frontend on Cloudflare Pages, API on a separate VPS). In that case the
 * absolute URL is required and is used verbatim.
 */

export function getApiBaseUrl(suffix = '/api'): string {
  // 1. Explicit cross-origin override (only for split frontend/API deployments).
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) {
    const custom = import.meta.env.VITE_API_URL.replace(/\/$/, '');
    if (!suffix) return custom;
    return suffix.startsWith('/') ? `${custom}${suffix}` : `${custom}/${suffix}`;
  }

  // 2. Default: relative, same-origin path. Works on every host without CORS.
  return suffix || '/api';
}

export default getApiBaseUrl;
