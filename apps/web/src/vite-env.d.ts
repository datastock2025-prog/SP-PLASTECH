/// <reference types="vite/client" />

// §1H Layer 1 (P0): injected by vite.config.ts `define`; read by Layer 3's
// version check to detect a stale open tab.
declare const __APP_BUILD_ID__: string;

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly [key: string]: string | boolean | undefined;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
