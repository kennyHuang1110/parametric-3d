import Module from '../../public/vendor/manifold/manifold.js';
import { defaultValues } from '../../lib/template.ts';
const M = await Module(); M.setup();
const chain = process.argv[2] === 'chain';
const classes = [M.Manifold, M.CrossSection];
let current = null;
const record = (r) => { if (!current) return; if (Array.isArray(r)) r.forEach(record); else if (classes.some((C) => r instanceof C)) current.add(r); };
const wrapAll = (target) => { for (const key of Object.getOwnPropertyNames(target)) { if (key === 'constructor' || key === 'delete' || key === 'prototype') continue; const d = Object.getOwnPropertyDescriptor(target, key); if (!d || typeof d.value !== 'function' || !d.writable) continue; const o = d.value; target[key] = function (...a) { const r = o.apply(this, a); record(r); return r; }; } };
for (const C of classes) { wrapAll(C); for (let p = C.prototype; chain && p && p !== Object.prototype; p = Object.getPrototypeOf(p)) wrapAll(p); if (!chain) wrapAll(C.prototype); }
const t = (await import('../../templates/storage-box/index.ts')).default;
const text = (s, { size }) => M.CrossSection.square([1, 1]);
const memBefore = M.HEAPU8?.length;
let tracked = 0;
for (let i = 0; i < 30; i++) {
  const set = new Set(); current = set;
  try { t.build({ v: defaultValues(t.params), M, text, images: {}, meshes: {} }); } finally { current = null; }
  tracked = set.size; for (const o of set) try { o.delete(); } catch {}
}
console.log(chain ? 'fixed ' : 'current', 'objects tracked per build', tracked, 'heap', memBefore, '→', M.HEAPU8?.length);
