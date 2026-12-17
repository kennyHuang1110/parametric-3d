import Module from '../../node_modules/manifold-3d/manifold.js';
const M = await Module(); M.setup();
for (const n of [0, 4, 18, 60, 200]) {
  const cs = M.CrossSection.square([20, 10], true);
  const m = cs.extrude(30, n, 90, [1, 1]);
  const m2 = cs.extrude(30, n, 90);
  console.log(n, m.volume().toFixed(1), m2.volume().toFixed(1), m.slice(15).area().toFixed(1));
}
