// Runs every tests/unit/*.mjs in its own node process (with the TypeScript
// resolve hook) and prints one line per file. Exit code 1 if any file fails.
//   node tests/run-unit.mjs            all files
//   node tests/run-unit.mjs steps arcs  only these
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('./unit/', import.meta.url));
const loader = fileURLToPath(new URL('./loader.mjs', import.meta.url));
const only = process.argv.slice(2);
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.mjs') && (!only.length || only.includes(f.replace(/\.mjs$/, ''))))
  .sort();
let bad = 0;
for (const f of files) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', loader, dir + f], { encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const fails = (out.match(/^FAIL/gm) ?? []).length;
  const ok = r.status === 0 && fails === 0;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${f.padEnd(18)} exit=${r.status} fails=${fails} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (!ok) console.log(out.split('\n').filter((l) => /^FAIL|Error|error/.test(l)).slice(0, 10).map((l) => '      ' + l).join('\n'));
}
console.log(`${files.length - bad}/${files.length} files passed`);
process.exitCode = bad ? 1 : 0;
