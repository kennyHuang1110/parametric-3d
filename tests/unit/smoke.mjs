import Module from '../../node_modules/manifold-3d/manifold.js';
import { defaultValues } from '../../lib/template.ts';
import fs from 'node:fs';
const M = await Module(); M.setup();
const text = (str, { size }) => (str ? M.CrossSection.square([str.length * size * 0.9, size * 0.8], true) : M.CrossSection.square([0, 0]));
let bad = 0;
const tplDir = new URL('../../templates/', import.meta.url);
for (const f of fs.readdirSync(tplDir).filter((d) => fs.existsSync(new URL(`./${d}/index.ts`, tplDir)))) {
  const t = (await import(`../../templates/${f}/index.ts`)).default;
  const base = defaultValues(t.params);
  const variants = { default: {}, min: {}, max: {} };
  for (const [k, d] of Object.entries(t.params)) if (d.type === 'number' || d.type === 'integer') { variants.min[k] = d.min; variants.max[k] = d.max; }
  // every select option with defaults
  for (const [k, d] of Object.entries(t.params)) if (d.type === 'select') for (const o of d.options) variants[`${k}=${o.value}`] = { [k]: o.value };
  for (const [name, ex] of Object.entries(variants)) {
    const v = { ...base, ...ex };
    const ok = t.validate ? t.validate(v) : true;
    if (ok !== true) { if (name === 'default') { console.log('FAIL', t.id, name, 'default invalid:', ok); bad++; } continue; }
    const t0 = Date.now();
    try {
      const { parts } = t.build({ v, M, text, images: {}, meshes: {} });
      const probs = parts.filter((p) => p.solid.status() !== 'NoError' || !(p.solid.volume() > 0) || p.solid.isEmpty());
      const ms = Date.now() - t0;
      if (probs.length || !parts.length) { bad++; console.log('FAIL', t.id, name, probs.map((p) => `${p.name}:${p.solid.status()} vol ${p.solid.volume()}`).join(' ') || 'no parts'); }
      else if (ms > 5000) console.log('SLOW', t.id, name, ms + 'ms');
    } catch (e) { bad++; console.log('FAIL', t.id, name, 'threw', e.message); }
  }
  console.log('done', t.id);
}
console.log(bad ? `${bad} FAIL` : 'all ok');
