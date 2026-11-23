import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, UserConfig } from 'vite';

function getBackendUrl(): string {
  // Explicit override always wins (CI, containers, remote backends).
  if (process.env.BACKEND_URL) return process.env.BACKEND_URL;
  // Default: the middleware runs on the same host as the dev server. Prefer loopback
  // so the proxy never depends on a WSL/VM IP that may be unreachable or slow.
  return 'http://127.0.0.1:4000';
}

export default defineConfig(({ command, mode }): UserConfig => {
  const isDev = command === 'serve';

  // §1H Layer 1 (P0): stamp a build id so Layer 3 can detect a stale open tab.
  const buildId = process.env.GIT_SHA ?? Date.now().toString();

  // Base configuration shared across dev server and production builds
  const baseConfig: UserConfig = {
    plugins: [react(), tailwindcss()],
    envDir: path.resolve(__dirname, '../..'),
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        '@erp/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
        'react': path.resolve(__dirname, '../../node_modules/react'),
        'react-dom': path.resolve(__dirname, '../../node_modules/react-dom'),
      },
      dedupe: ['react', 'react-dom'],
    },
    // `vite preview` serves the built `dist/` artifact. E2E runs against this
    // (not the dev server) so tests exercise exactly what ships — no HMR,
    // no stale module graph. It must proxy `/api` to the middleware just like
    // the dev server does, because the built app makes same-origin `/api/v1/*`
    // calls. NOTE: `vite preview` reports `command === 'serve'`, so this block
    // MUST live in `baseConfig` (not the build-only branch) to take effect.
    //
    // Port 3100 (not 3000) is deliberate: the Podman `web` container owns 3000
    // for the manual dev server. E2E gets its own isolated port so the two
    // never collide and the gate never reuses a stale dev-server module graph.
    preview: {
      host: '0.0.0.0',
      port: 3100,
      strictPort: true,
      allowedHosts: true as const,
      proxy: {
        '/api': {
          target: getBackendUrl(),
          changeOrigin: true,
        },
      },
    },
  };

  // 1. DEVELOPMENT SERVER CONFIGURATION (command === 'serve')
  if (isDev) {
    return {
      ...baseConfig,
      server: {
        host: '0.0.0.0',
        port: 3000,
        allowedHosts: true as const,
        watch: {
          usePolling: process.env.CHOKIDAR_USEPOLLING === 'true',
          interval: 1000,
          ignored: [
            '**/node_modules/**',
            '**/.git/**',
            '**/dist/**',
            '**/middleware/**',
            '**/db/**',
            '**/docs/**',
            '**/test-results/**',
            '**/playwright-report/**',
            '**/e2e/**',
            '**/.agents/**',
            '**/scripts/**',
            '**/containers/**',
          ],
        },
        warmup: {
          clientFiles: [
            './src/main.tsx',
            './src/App.tsx',
            './src/layouts/AppLayout.tsx',
            './src/routes/ViewRouter.tsx',
            './src/components/Sidebar.tsx',
            './src/components/Topbar.tsx',
            './src/lib/api-client.ts',
            './src/modules/masterdata/api/useMasterData.ts',
          ],
        },
        proxy: {
          '/api': {
            target: getBackendUrl(),
            changeOrigin: true,
            configure: (proxy) => {
              proxy.on('error', (_err, _req, res) => {
                if (res && !res.headersSent && typeof res.writeHead === 'function') {
                  res.writeHead(503, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ error: 'API server offline, serving from multi-tenant client store' }));
                }
              });
            },
          },
        },
      },
      optimizeDeps: {
        include: [
          'react',
          'react-dom',
          'react-router',
          'react-router-dom',
          '@tanstack/react-query',
          'lucide-react',
          'zod',
          'date-fns',
          'clsx',
          'tailwind-merge',
          '@casl/ability',
          '@casl/react',
          'recharts',
          'zustand',
          'motion',
          'sonner',
        ],
        exclude: ['xlsx'],
      },
      build: {
        minify: false,
      },
    };
  }

  // 2. PRODUCTION BUILD CONFIGURATION (command === 'build')
  return {
    ...baseConfig,
    build: {
      cssMinify: true,
      minify: 'esbuild',
      chunkSizeWarningLimit: 900,
      // §1H Layer 1 (P0): emit .vite/manifest.json for server-side asset resolution.
      manifest: true,
      rollupOptions: {
        output: {
          // §1H Layer 1 (P0): [hash] MUST stay in every pattern — it is the
          // cache-busting primitive. Removing it re-introduces stale-chunk crashes.
          entryFileNames: 'assets/app-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash].[ext]',
          manualChunks(id: string) {
            const normalizedId = id.replace(/\\/g, '/');
            if (normalizedId.includes('/node_modules/')) {
              if (
                normalizedId.includes('/node_modules/react/') ||
                normalizedId.includes('/node_modules/react-dom/') ||
                normalizedId.includes('/node_modules/react-router/') ||
                normalizedId.includes('/node_modules/react-router-dom/')
              ) {
                return 'vendor-react';
              }
              if (normalizedId.includes('/node_modules/@tanstack/')) {
                return 'vendor-query';
              }
              if (normalizedId.includes('/node_modules/lucide-react/')) {
                return 'vendor-icons';
              }
              if (
                normalizedId.includes('/node_modules/chart.js/') ||
                normalizedId.includes('/node_modules/react-chartjs-2/') ||
                normalizedId.includes('/node_modules/recharts/')
              ) {
                return 'vendor-charts';
              }
              if (normalizedId.includes('/node_modules/xlsx/')) {
                return 'vendor-xlsx';
              }
              if (
                normalizedId.includes('/node_modules/zod/') ||
                normalizedId.includes('/node_modules/date-fns/') ||
                normalizedId.includes('/node_modules/clsx/') ||
                normalizedId.includes('/node_modules/tailwind-merge/')
              ) {
                return 'vendor-utils';
              }
            }
          },
        },
      },
    },
  };
});
