import { defineTemplate, p, type Part } from '@/lib/template';
import type { NoteLike } from '@/lib/notes';
import { qrMatrix, qrRuns, type QrLevel } from '@/lib/qr';

/**
 * A QR code plate: a light plate with the dark modules raised in a second
 * colour, the quiet zone a scanner needs around it, an optional caption and a
 * hanging hole. The plate's size follows the content and the module size.
 */
export default defineTemplate({
  id: 'qr-plate',
  name: 'QR Code 立體牌',
  description: '把網址或文字做成可以掃的立體 QR Code：深色方塊凸起另一色，四周自動留白，可加說明文字和吊孔。',
  fonts: ['noto-sans-tc-bold'],
  quick: ['content', 'moduleSize', 'caption', 'plateColor', 'codeColor'],
  colorPair: ['plateColor', 'codeColor'],
  params: {
    content: p.text({ label: '內容（網址或文字）', default: 'https://example.com', maxLength: 300, group: '內容' }),
    level: p.select({
      label: '容錯等級', default: 'M', group: '內容',
      options: [
        { value: 'L', label: 'L（7%，方塊最少）' },
        { value: 'M', label: 'M（15%，一般用）' },
        { value: 'Q', label: 'Q（25%）' },
        { value: 'H', label: 'H（30%，髒了也掃得到）' },
      ],
      help: '等級越高越耐髒污，但方塊越多、牌子越大。',
    }),
    moduleSize: p.number({ label: '每格大小', unit: 'mm', min: 0.8, max: 4, step: 0.1, default: 1.6, group: '尺寸', help: '0.4 mm 噴嘴建議 1.2 mm 以上（三條線寬），太小方塊會糊在一起。' }),
    quiet: p.integer({ label: '四周留白', unit: '格', min: 2, max: 8, default: 4, group: '尺寸', help: '標準是 4 格；太少掃描器找不到邊界。' }),
    thickness: p.number({ label: '底板厚', unit: 'mm', min: 1.2, max: 6, step: 0.2, default: 2, group: '尺寸' }),
    raise: p.number({ label: '方塊凸起', unit: 'mm', min: 0.4, max: 2, step: 0.2, default: 0.8, group: '尺寸' }),
    radius: p.number({ label: '圓角', unit: 'mm', min: 0, max: 10, step: 0.5, default: 3, group: '尺寸' }),
    caption: p.text({ label: '說明文字', default: 'SCAN ME', maxLength: 24, group: '說明', placeholder: '留空就沒有' }),
    captionSize: p.number({ label: '說明字級', unit: 'mm', min: 3.5, max: 12, step: 0.5, default: 6, group: '說明', visibleIf: (v) => String(v.caption).trim() !== '' }),
    hole: p.number({ label: '吊孔孔徑', unit: 'mm', min: 0, max: 8, step: 0.5, default: 0, group: '尺寸', help: '0 = 不開孔。孔開在上方留白之外。' }),
    plateColor: p.color({ label: '底板顏色（淺）', default: '#f5f5f5', group: '顏色' }),
    codeColor: p.color({ label: '方塊顏色（深）', default: '#1a1a1a', group: '顏色' }),
  },

  validate: (v) => (v.content.trim() ? true : '請輸入要做成 QR Code 的內容'),

  build: ({ v, M, text }) => {
    const { CrossSection } = M;
    const matrix = qrMatrix(v.content.trim(), v.level as QrLevel);
    const n = matrix.length, m = v.moduleSize;
    const side = (n + 2 * v.quiet) * m;
    const notes: NoteLike[] = [{ code: 'qr.size', level: 'info', field: 'content', text: `QR Code ${n} × ${n} 格（版本 ${(n - 17) / 4}），圖案 ${(n * m).toFixed(1)} mm 見方` }];
    if (m < 1.2) notes.push({ code: 'qr.small-modules', level: 'warn', field: 'moduleSize', text: `每格 ${m} mm 小於 1.2 mm：0.4 mm 噴嘴印出來方塊可能糊在一起，掃不到` });

    // The code, top-left module at the top-left: row 0 is the highest y.
    const code = CrossSection.compose(qrRuns(matrix).map(([r, c, len]) => CrossSection.square([len * m, m], false).translate([(c - n / 2) * m, (n / 2 - r - 1) * m])));

    // Caption under the code, hole tab above: both outside the quiet zone.
    let glyphs = CrossSection.compose([]);
    let extraBottom = 0;
    if (v.caption.trim()) {
      const label = text(v.caption, { size: v.captionSize, bold: 0.1, fit: { width: side - 6, minSize: 3 }, notes, field: 'caption' });
      if (!label.isEmpty()) {
        const b = label.bounds();
        extraBottom = b.max[1] - b.min[1] + 4;
        glyphs = label.translate([-(b.min[0] + b.max[0]) / 2, -side / 2 - 1.5 - b.max[1]]);
      }
    }
    const extraTop = v.hole > 0 ? v.hole + 4 : 0;
    const h = side + extraBottom + extraTop;
    const cy = (extraTop - extraBottom) / 2;
    const r = Math.max(0, Math.min(v.radius, side / 2 - 0.01, h / 2 - 0.01));
    let plate = (r > 0 ? CrossSection.square([side - 2 * r, h - 2 * r], true).offset(r, 'Round') : CrossSection.square([side, h], true)).translate([0, cy]);
    if (v.hole > 0) plate = plate.subtract(CrossSection.circle(v.hole / 2, 48).translate([0, side / 2 + extraTop / 2]));

    const T = v.thickness;
    const parts: Part[] = [
      { name: '底板', color: v.plateColor, object: 'QR 牌', solid: plate.extrude(T) },
      { name: 'QR 圖案', color: v.codeColor, object: 'QR 牌', solid: code.extrude(v.raise).translate([0, 0, T]) },
    ];
    if (!glyphs.isEmpty()) parts.push({ name: '文字', color: v.codeColor, object: 'QR 牌', solid: glyphs.extrude(v.raise).translate([0, 0, T]) });
    return { parts, notes };
  },
});
