import { traceContours, inkField, sampleHeart, polygonArea } from '../../lib/image.ts';
const img = sampleHeart();
const f = inkField(img);
// border pixels must be white (heart not clipped)
let edge = 0; for (let x=0;x<img.width;x++) edge += f[x] + f[(img.height-1)*img.width+x];
for (let y=0;y<img.height;y++) edge += f[y*img.width] + f[y*img.width+img.width-1];
const loops = traceContours(f, img.width, img.height, 0.5);
let ink = 0; for (const v of f) ink += v;
console.log('edge ink', edge, 'loops', loops.length, 'pts', loops.map(l=>l.length), 'area', loops.map(l=>Math.abs(polygonArea(l)).toFixed(0)), 'pixel count', ink);
// donut: ring with hole + speck
const w=50,h=50, g=new Float32Array(w*h);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){const r=Math.hypot(x-25,y-25); g[y*w+x]= (r<20&&r>10)?1:0;}
g[2*w+2]=1;
const l2 = traceContours(g,w,h,0.5,2);
console.log('donut loops', l2.length, l2.map(l=>polygonArea(l).toFixed(1)), 'expected ±', (Math.PI*400).toFixed(0), (Math.PI*100).toFixed(0));
// checkerboard saddle stress
const c=new Float32Array(16*16); for(let i=0;i<256;i++) c[i]=((i%16)+Math.floor(i/16))%2;
console.log('checker loops', traceContours(c,16,16,0.5,0).length);
