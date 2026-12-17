// Node ESM resolve hook so the tests can import the app's TypeScript sources
// as they are: `@/…` is the project root, and extensionless relative imports
// (`./types`, `../template`) find their .ts/.tsx file. Node strips the types.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);

export async function resolve(specifier, context, next) {
  let s = specifier;
  if (s.startsWith('@/')) s = new URL(s.slice(2), ROOT).href;
  const relative = s.startsWith('./') || s.startsWith('../') || s.startsWith('file:');
  if (relative && !/\.[a-z0-9]+$/i.test(s)) {
    const base = s.startsWith('file:') ? s : new URL(s, context.parentURL).href;
    for (const ext of ['.ts', '.tsx', '/index.ts']) {
      const url = base + ext;
      if (existsSync(fileURLToPath(url))) return next(url, context);
    }
  }
  return next(s, context);
}
