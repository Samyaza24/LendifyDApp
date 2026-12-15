// Fails when package-lock.json is missing pinned optional dependencies (platform binaries for
// esbuild, Rolldown, Rollup). npm 11 drops them when it rewrites the lockfile (npm/cli#4828);
// regenerate with npm 12+ (`npx npm@12 install`) if this fails.
import { readFileSync } from 'node:fs';

const pkgs = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8')).packages;

function resolves(from, name) {
  let dir = from;
  for (;;) {
    if (`${dir ? `${dir}/` : ''}node_modules/${name}` in pkgs) return true;
    if (!dir) return false;
    const i = dir.lastIndexOf('/node_modules/');
    dir = i === -1 ? '' : dir.slice(0, i);
  }
}

const missing = [];
for (const [key, entry] of Object.entries(pkgs)) {
  for (const [name, version] of Object.entries(entry.optionalDependencies ?? {})) {
    if (/^\d+\.\d+\.\d+/.test(version) && !resolves(key, name)) missing.push(`${key || '(root)'} → ${name}@${version}`);
  }
}

if (missing.length) {
  console.error(`package-lock.json is missing ${missing.length} optional dependencies, e.g.:\n  ${missing.slice(0, 10).join('\n  ')}`);
  console.error('Regenerate it with npm 12 or later: npx npm@12 install');
  process.exit(1);
}
console.log('package-lock.json: all pinned optional dependencies present');
