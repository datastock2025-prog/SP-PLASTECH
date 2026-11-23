// check:imports — gate: every relative import in apps/web/src/modules must resolve.
// Fails the build (exit 1) if any relative import points at a file that does not exist.
// Catches broken/renamed/moved module files that TypeScript may not flag in a partial build.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve('apps/web/src/modules');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const full = path.join(dir, file);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      results = results.concat(walk(full));
    } else if (file.endsWith('.ts') || file.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

if (!fs.existsSync(ROOT)) {
  console.error(`check:imports FAILED — scan root not found: ${ROOT}`);
  process.exit(1);
}

const files = walk(ROOT);
const missing = [];
const importRegex = /(?:import|export)\s+.*?from\s+['"](.*?)['"]/g;

for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    const importPath = match[1];
    if (importPath.startsWith('.')) {
      const dir = path.dirname(file);
      const resolved = path.resolve(dir, importPath);
      const exts = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js'];
      const exists = exts.some((ext) => fs.existsSync(resolved + ext));
      if (!exists) {
        missing.push({ file: path.relative('.', file), importPath });
      }
    }
  }
}

if (missing.length) {
  console.error(`check:imports FAILED — ${missing.length} broken relative import(s):`);
  for (const item of missing) {
    console.error(`  ${item.file} -> ${item.importPath}`);
  }
  process.exit(1);
}

console.log(`check:imports ok — all relative imports resolve (${files.length} files scanned).`);
