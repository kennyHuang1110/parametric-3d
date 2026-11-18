// Copy the manifold-3d runtime (JS loader + WASM) into public/ so the geometry
// worker can load it at runtime without the bundler touching it.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'manifold-3d');
const dest = join(root, 'public', 'vendor', 'manifold');
mkdirSync(dest, { recursive: true });
for (const file of ['manifold.js', 'manifold.wasm']) {
  copyFileSync(join(src, file), join(dest, file));
}
console.log('manifold-3d copied to public/vendor/manifold');
