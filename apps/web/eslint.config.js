// ============================================================================
// ESLINT CONFIG — DX guardrails for the 300-screen TanStack Router ERP
// SP-PLASTECH ERP — apps/web/eslint.config.js
// ============================================================================
//
// Rule #5 (DX): keep ESLint fast and prevent developers from accidentally
// breaking route-level code splitting (Rule #3).
//
//   * Route CONFIG files (`src/routes/**/*.tsx`) must stay import-light: no UI
//     components, icon libraries, or CSS. Those belong in the sibling
//     `*.lazy.tsx` file so the route chunk stays tiny and HMR stays instant.
//   * The generated route tree (if/when file-based routing is adopted) is
//     ignored so linters never scan the massive auto-generated file on save.
//
// Rule #7 (Zero Cross-Contamination): the web app must NEVER import server
// code. The only legal cross-package import is `@erp/shared` (the RBAC
// registry + shared contracts). Reaching into `apps/api/**` or a relative
// `../../api/**` path is a hard error.

import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'node_modules',
      'playwright-report',
      'test-results',
      'src/routeTree.gen.ts',
    ],
  },
  {
    // Rule #7 — Zero Cross-Contamination (applies to the whole web app).
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/apps/api/**', '../../api/**', '../../../api/**', '../../../../api/**'],
              message:
                'Zero Cross-Contamination (Rule #7): the web app must not import server code. Use @erp/shared for shared contracts.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/routes/**/*.tsx'],
    ignores: [
      'src/routes/**/*.lazy.tsx',
      'src/routes/__root.tsx',
      'src/routes/**/layout*.tsx',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/components/**', '**/*.css', 'lucide-react', '@heroicons/*'],
              message:
                'Route config files must stay import-light. Move UI/icons/CSS into the sibling *.lazy.tsx file (Rule #3: Route-Based Code Splitting).',
            },
            {
              group: ['**/apps/api/**', '../../api/**', '../../../api/**', '../../../../api/**'],
              message:
                'Zero Cross-Contamination (Rule #7): the web app must not import server code. Use @erp/shared for shared contracts.',
            },
          ],
        },
      ],
    },
  },
);
