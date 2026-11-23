/** @type {import('dependency-cruiser').IConfiguration} */
const moduleMap = require('./docs/module-map.json');

const moduleForbiddenRules = [];

Object.entries(moduleMap.modules).forEach(([modName, modConfig]) => {
  if (modName === 'workspace' || modName === 'core') return;
  const allowed = new Set([...(modConfig.mayImport || []), modName, 'core']);
  
  const forbiddenModules = Object.keys(moduleMap.modules).filter(
    (m) => !allowed.has(m) && m !== 'core'
  );

  if (forbiddenModules.length > 0) {
    const pattern = `^(?:apps/(?:web|api)|frontend)/src/modules/(${forbiddenModules.join('|')})/`;
    moduleForbiddenRules.push({
      name: `module-${modName}-may-only-import-allowed`,
      severity: 'error',
      comment: `${modName} is only allowed to import [${Array.from(allowed).join(', ')}]`,
      from: { path: `^(?:apps/(?:web|api)|frontend)/src/modules/${modName}/` },
      to: { path: pattern },
    });
  }
});

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies are forbidden across modules',
      from: {},
      to: { circular: true },
    },
    {
      name: 'module-internals-are-private',
      severity: 'error',
      comment: 'Another module may only be imported through its index.ts',
      // `from` captures the importing module name in $1; `to.pathNot` exempts the SAME module's
      // own internals (intra-module imports are always allowed). dependency-cruiser only supports
      // $1 back-references (not $2), so the capture must live in `from`.
      from: { path: '^(?:apps/(?:web|api)|frontend)/src/modules/([^/]+)/' },
      to: {
        path: '^(?:apps/(?:web|api)|frontend)/src/modules/([^/]+)/(?!index\\.ts)',
        pathNot: '^(?:apps/(?:web|api)|frontend)/src/modules/$1/',
      },
    },
    {
      name: 'shared-and-core-know-no-module',
      severity: 'error',
      comment: 'Shared and core layers must not depend on domain feature modules',
      from: { path: '^(?:apps/(?:web|api)|frontend)/src/(shared|core)/' },
      to: { path: '^(?:apps/(?:web|api)|frontend)/src/modules/' },
    },
    ...moduleForbiddenRules,
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: './tsconfig.json',
    },
  },
};
