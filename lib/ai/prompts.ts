import type { RatioId } from './types';

/**
 * Prompt templates (docs/AI-IMAGE-TO-PRINT-SPEC.md, AI-01). The user writes
 * the subject; the template adds what a printable picture needs. The whole
 * text is shown on the page before it is sent, and nothing is added later.
 */
export interface PromptTemplate {
  id: 'relief' | 'silhouette' | 'heightmap' | 'tag' | 'poster' | 'litho';
  label: string;
  /** What the picture is for, shown under the choice. */
  help: string;
  example: string;
  ratio: RatioId;
  /** The model template the picture suits best. */
  use: 'art-relief' | 'image-outline' | 'lithophane';
  style: string;
}

const FLAT = '正面正交視角，沒有透視變形、投影、反光、文字、簽名或邊框';
const CLEAN = '線條粗細一致且夠粗，避免細碎孤立的點和線';

export const PROMPTS: PromptTemplate[] = [
  { id: 'relief', label: '藝術浮雕', help: '有層次的灰階圖，越亮越高。', example: '日式海浪，浪尖捲起，遠方有一座山', ratio: '2:1', use: 'art-relief', style: `灰階浮雕圖，主體最亮、背景最暗，以大塊而連續的明暗表現前後層次，${FLAT}，${CLEAN}，適合 FDM 浮雕建模` },
  { id: 'heightmap', label: '灰階高度圖', help: '亮度直接當高度用，最接近真正的高度。', example: '山谷間蜿蜒的河流', ratio: '4:3', use: 'art-relief', style: `灰階高度圖，黑色最低、白色最高，亮度只代表高度而不是光影，漸層平順，${FLAT}，${CLEAN}，適合 FDM 浮雕建模` },
  { id: 'poster', label: '多色藝術畫', help: '分成少數幾塊平塗色階，適合換色列印。', example: '夕陽下的針葉林和湖面', ratio: '3:4', use: 'art-relief', style: `平塗海報風格，只用四個明度差距清楚的色階，由暗到亮對應由遠到近，沒有漸層和紋理，色塊邊界俐落，${FLAT}，${CLEAN}` },
  { id: 'silhouette', label: '剪影線稿', help: '純黑白，描出輪廓做成立體圖形。', example: '跳躍的貓，側面', ratio: '1:1', use: 'image-outline', style: `純白背景上的純黑剪影，只有黑白兩色，沒有灰階，主體完整相連不缺塊，四周留白，${FLAT}，${CLEAN}` },
  { id: 'tag', label: '客製吊牌', help: '單一圖案的黑白圖，適合鑰匙圈和吊牌。', example: '一顆排球加上翅膀', ratio: '1:1', use: 'image-outline', style: `鑰匙圈吊牌圖案，純白背景、純黑圖形，造型簡潔圓潤，所有部分連成一體，沒有尖銳細長的突出，四周留白，${FLAT}，${CLEAN}` },
  { id: 'litho', label: '浮雕燈片', help: '像照片的完整灰階，背光時看得到細節。', example: '晨霧中的老橋', ratio: '4:3', use: 'lithophane', style: '黑白攝影風格，完整而平順的灰階，主體和背景對比分明，沒有大片死黑或死白，沒有文字、簽名或邊框' },
];

export const promptOf = (id: string) => PROMPTS.find((p) => p.id === id) ?? PROMPTS[0];

/** The text that is sent. With a reference picture the subject says what to change in it. */
export function buildPrompt(o: { template: string; subject: string; ratio: RatioId; edit: boolean; cropped: boolean }): string {
  const subject = o.subject.trim().replace(/\s+/g, ' ');
  if (!subject) return '';
  const t = promptOf(o.template);
  // A picture that is cut down afterwards must keep what matters clear of the cut edges.
  const room = !o.cropped ? '' : o.ratio === '2:1' ? '重要內容不要貼近上下邊緣。' : o.ratio === '1:2' ? '重要內容不要貼近左右邊緣。' : '';
  return o.edit ? `修改附上的圖片：${subject}。其他部分保持原樣。成品要求：${t.style}。${room}` : `生成一張圖片：${subject}。要求：${t.style}。${room}`;
}
