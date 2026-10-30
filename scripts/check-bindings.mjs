// Checks that every backend call in the frontend matches the generated Candid
// interface: the method exists and the argument count is right.
//
//   dfx generate loan_dapp_backend && node scripts/check-bindings.mjs
//
// A mismatch is a runtime error in the browser that `vite build` cannot see.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const DID = 'src/declarations/loan_dapp_backend/loan_dapp_backend.did';
const SRC = 'src/loan_dapp_frontend/src';

// --- parse `service : (...) -> { name : (args) -> (ret) [query]; ... }` ---------
function splitTop(text, sep = ',') {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if ('({['.includes(ch)) depth++;
    if (')}]'.includes(ch)) depth--;
    if (ch === sep && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((s) => s.trim()).filter(Boolean);
}

const did = readFileSync(DID, 'utf8');
const serviceStart = did.indexOf('service');
const body = did.slice(did.indexOf('{', serviceStart) + 1, did.lastIndexOf('}'));
const methods = new Map();
for (const entry of splitTop(body, ';')) {
  const m = entry.match(/^(\w+)\s*:\s*\(([\s\S]*?)\)\s*->/);
  if (m) methods.set(m[1], splitTop(m[2]).length);
}

// --- find calls: <something>.<method>( ... ) where <something> is an actor ------
function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(jsx?|tsx?)$/.test(f) ? [p] : [];
  });
}

function argCount(text, openIdx) {
  let depth = 0;
  let i = openIdx;
  for (; i < text.length; i++) {
    const c = text[i];
    if ('({['.includes(c)) depth++;
    else if (')}]'.includes(c)) { depth--; if (depth === 0) break; }
  }
  const inner = text.slice(openIdx + 1, i);
  return inner.trim() === '' ? 0 : splitTop(inner).length;
}

let problems = 0;
const used = new Set();
for (const file of files(SRC)) {
  const text = readFileSync(file, 'utf8');
  // actor.x(  |  getActor().x(  |  loanActor.x(
  const re = /\b(?:actor|loanActor|getActor\(\))\.(\w+)\s*\(/g;
  let m;
  while ((m = re.exec(text))) {
    const [full, name] = m;
    if (name === 'then') continue;
    used.add(name);
    const line = text.slice(0, m.index).split('\n').length;
    const where = `${relative('.', file)}:${line}`;
    if (!methods.has(name)) {
      console.log(`MISSING  ${where}  ${name}() is not in the canister interface`);
      problems++;
      continue;
    }
    const got = argCount(text, m.index + full.length - 1);
    if (got !== methods.get(name)) {
      console.log(`ARGS     ${where}  ${name}() takes ${methods.get(name)} argument(s), called with ${got}`);
      problems++;
    }
  }
}

console.log(`${methods.size} canister methods, ${used.size} used by the frontend, ${problems} problem(s)`);
const unused = [...methods.keys()].filter((n) => !used.has(n));
console.log(`not called by the UI: ${unused.join(', ')}`);
process.exit(problems ? 1 : 0);
