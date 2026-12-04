import { defineTemplate, p, type Part } from '@/lib/template';
import { inkField, sampleHeart, traceContours } from '@/lib/image';

export default defineTemplate({
  id: 'image-outline',
  name: '圖片輪廓擠出',
  description: '上傳 Logo、剪影或線稿，描出輪廓做成鑰匙圈、立體圖形或餅乾模。',
  params: {
    image: p.image({
      label: '圖片',
      group: '圖片',
      help: '深色（或不透明）的部分會變成實體。黑白分明的圖最好，透明背景的 PNG 也可以。',
    }),
    threshold: p.number({
      label: '門檻', unit: '%', min: 5, max: 95, step: 1, default: 50, group: '圖片',
      help: '深淺超過這個比例才算實體。輪廓有雜點就調高，細線斷掉就調低。',
    }),
    invert: p.boolean({ label: '反轉（淺色變實體）', default: false, group: '圖片' }),
    smooth: p.number({
      label: '平滑', unit: 'mm', min: 0, max: 1, step: 0.05, default: 0.1, group: '圖片',
      help: '簡化輪廓的容許誤差，越大鋸齒越少、細節也越少。',
    }),
    mode: p.select({
      label: '做成',
      options: [
        { value: 'keychain', label: '鑰匙圈（底板 + 凸起圖形）' },
        { value: 'solid', label: '立體圖形（直接擠出）' },
        { value: 'cutter', label: '餅乾模' },
      ],
      default: 'keychain',
      group: '樣式',
    }),
    size: p.number({ label: '大小', unit: 'mm', min: 15, max: 200, step: 1, default: 50, group: '樣式', help: '圖片長邊的長度。' }),
    height: p.number({
      label: '高度', unit: 'mm', min: 0.6, max: 30, step: 0.2, default: 1.2, group: '樣式',
      help: '圖形的厚度；鑰匙圈是凸起的高度，餅乾模是刀刃高度。',
    }),
    baseThickness: p.number({
      label: '底板厚', unit: 'mm', min: 1, max: 6, step: 0.2, default: 2.4, group: '樣式',
      visibleIf: (v) => v.mode === 'keychain',
    }),
    margin: p.number({
      label: '底板外擴', unit: 'mm', min: 1, max: 10, step: 0.5, default: 2.5, group: '樣式',
      help: '底板比圖形多出來的寬度，也會把相鄰的小塊連起來。',
      visibleIf: (v) => v.mode === 'keychain',
    }),
    hole: p.number({
      label: '吊環孔徑', unit: 'mm', min: 0, max: 8, step: 0.5, default: 4, group: '樣式',
      help: '0 表示不要吊環。吊環接在圖形最上方。',
      visibleIf: (v) => v.mode === 'keychain',
    }),
    wall: p.number({
      label: '刀刃厚', unit: 'mm', min: 0.6, max: 3, step: 0.1, default: 1, group: '樣式',
      visibleIf: (v) => v.mode === 'cutter',
    }),
    baseColor: p.color({ label: '底板顏色', default: '#2f3b52', group: '顏色', visibleIf: (v) => v.mode === 'keychain' }),
    shapeColor: p.color({ label: '圖形顏色', default: '#f2c14e', group: '顏色' }),
  },

  build: ({ v, M, images }) => {
    const { CrossSection } = M;
    const img = images.image ?? sampleHeart();
    const field = inkField(img, v.invert);
    const scale = v.size / Math.max(img.width, img.height);

    // Pixel loops → mm, centred, y up (the flip doesn't matter for EvenOdd).
    const loops = traceContours(field, img.width, img.height, v.threshold / 100, 4).map((loop) =>
      loop.map(([x, y]): [number, number] => [(x - (img.width - 1) / 2) * scale, ((img.height - 1) / 2 - y) * scale]),
    );
    let shape = CrossSection.ofPolygons(loops, 'EvenOdd');
    if (v.smooth > 0) shape = shape.simplify(v.smooth);
    if (shape.isEmpty()) throw new Error('圖片裡找不到輪廓：試著調整門檻或反轉');

    const parts: Part[] = [];
    if (v.mode === 'solid') {
      parts.push({ name: '圖形', color: v.shapeColor, solid: shape.extrude(v.height) });
    } else if (v.mode === 'cutter') {
      // Blade around every contour, plus a wider flange at the bottom for grip.
      const blade = shape.offset(v.wall, 'Round').subtract(shape).extrude(v.height);
      const flange = shape.offset(v.wall + 3, 'Round').subtract(shape).extrude(1.5);
      parts.push({ name: '餅乾模', color: v.shapeColor, solid: blade.add(flange) });
    } else {
      let base = shape.offset(v.margin, 'Round');
      if (v.hole > 0) {
        // Ring centred just above the highest point of the outline, overlapping it.
        const r = v.hole / 2;
        const R = r + 2;
        let top: [number, number] = [0, -Infinity];
        for (const poly of base.toPolygons()) for (const pt of poly) if (pt[1] > top[1]) top = [pt[0], pt[1]];
        const centre: [number, number] = [top[0], top[1] + r + 0.5];
        base = base
          .add(CrossSection.circle(R, 48).translate(centre))
          .subtract(CrossSection.circle(r, 48).translate(centre));
      }
      const T = v.baseThickness;
      parts.push({ name: '底板', color: v.baseColor, object: '鑰匙圈', solid: base.extrude(T) });
      parts.push({
        name: '圖形',
        color: v.shapeColor,
        object: '鑰匙圈',
        solid: shape.extrude(v.height).translate([0, 0, T]),
      });
    }
    return { parts };
  },
});
