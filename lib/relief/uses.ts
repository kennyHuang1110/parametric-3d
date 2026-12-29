import type { Values } from '../template';

/**
 * What an art relief is made into (docs/AI-IMAGE-TO-PRINT-SPEC.md, phase 5).
 * A use changes the size, the outline and the thicknesses in one step; the
 * picture, its adjustments and the colours are left as they are.
 */
export interface ReliefUse {
  id: 'panel' | 'keyring' | 'coaster' | 'nameplate' | 'lid';
  label: string;
  help: string;
  patch: (v: Values) => Values;
}

export const USES: ReliefUse[] = [
  { id: 'panel', label: '平板', help: '方形的浮雕畫，沒有邊框和吊孔。', patch: () => ({ shape: 'rect', frame: 0, ring: 'none', caption: '' }) },
  { id: 'keyring', label: '鑰匙圈', help: '45 mm 寬、圓角、細邊框，上方有吊孔。', patch: () => ({ width: 45, height: 0, shape: 'round', corner: 5, frame: 1.2, ring: 'tab', ringD: 4, base: 1.6, relief: 1.2, caption: '' }) },
  { id: 'coaster', label: '杯墊', help: '95 mm 圓形，邊框和圖案一樣高，杯子放得穩。', patch: () => ({ width: 95, height: 95, shape: 'circle', frame: 2.4, ring: 'none', base: 2, relief: 0.8, caption: '' }) },
  { id: 'nameplate', label: '名牌', help: '80 mm 寬，圖片下方一行名字。', patch: (v) => ({ width: 80, height: 0, shape: 'round', corner: 4, frame: 1.2, ring: 'none', base: 1.6, relief: 1.2, caption: String(v.caption ?? '').trim() || 'NAME', captionSize: 9 }) },
  // Fits the storage box's flat lid at its default size (80 × 60, 1.6 wall): see the box's own note for other sizes.
  { id: 'lid', label: '盒蓋', help: '78 × 58 mm，剛好放進預設尺寸收納盒的「平蓋」位置；其他尺寸照收納盒的提示填。', patch: () => ({ width: 78, height: 58, shape: 'round', corner: 3, frame: 0, ring: 'none', base: 1.6, relief: 1.2, caption: '' }) },
];

export const useOf = (id: unknown) => USES.find((u) => u.id === id);
