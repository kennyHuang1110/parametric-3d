// Standard views: directions in both world frames, framing distance, and recognising a view.
import { modelDir, viewDir, toWorld, fitDistance, frame, nearestView } from '../../lib/views.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const near = (a, b, t = 1e-3) => a.every((x, i) => Math.abs(x - b[i]) < t);

ok('top looks straight down (model)', near(modelDir('top'), [0, 0, 1]), JSON.stringify(modelDir('top')));
ok('top is nudged toward the front, not exactly vertical', modelDir('top')[1] < 0 && modelDir('top')[1] > -1e-3);
ok('front from −Y, right from +X', near(modelDir('front'), [0, -1, 0]) && near(modelDir('right'), [1, 0, 0]));
ok('iso is the (1, −1, 1) diagonal', near(modelDir('iso'), [1, -1, 1].map((x) => x / Math.sqrt(3))));
ok('studio frame keeps model coordinates', near(viewDir('top', 'zup'), [0, 0, 1]) && near(viewDir('front', 'zup'), [0, -1, 0]));
ok('template frame maps (x, y, z) → (x, z, −y)', near(toWorld([1, 2, 3], 'yup'), [1, 3, -2]));
ok('template: top is world +Y, front is world +Z', near(viewDir('top', 'yup'), [0, 1, 0]) && near(viewDir('front', 'yup'), [0, 0, 1]));
const d1 = fitDistance(50, 1.6), d2 = fitDistance(50, 0.5);
ok('narrow views stand further back', d2 > d1, `${d1.toFixed(1)} vs ${d2.toFixed(1)}`);
ok('a small model still keeps a minimum distance', fitDistance(1, 1) === 60);
const f = frame([-50, -50, 0], [50, 50, 5], viewDir('top', 'zup'), 1.5);
ok('frame: target is the box centre', near(f.target, [0, 0, 2.5]));
ok('frame: camera straight above the centre, far enough for the coaster', Math.abs(f.position[0]) < 1e-6 && f.position[2] > 100 && Math.abs(f.position[1]) < 0.05, JSON.stringify(f.position));
ok('nearestView recognises each view in both frames', ['top', 'front', 'right', 'iso'].every((v) => nearestView(viewDir(v, 'zup'), 'zup') === v && nearestView(viewDir(v, 'yup'), 'yup') === v));
ok('nearestView: in between → null', nearestView([1, 1, 0.2], 'zup') === null);
process.exitCode = fails ? 1 : 0;
