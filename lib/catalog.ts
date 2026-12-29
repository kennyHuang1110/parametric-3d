/**
 * The template library's catalogue: a category, a one-line "what it's for"
 * and search keywords per template, plus the search used on the library page.
 * Kept apart from the templates so the library can be reorganised without
 * touching any geometry. Pure: no DOM, no storage.
 */

export const CATEGORIES = [
  { id: 'names', label: '名牌文字' },
  { id: 'gifts', label: '禮物玩具' },
  { id: 'storage', label: '收納居家' },
  { id: 'images', label: '圖片模型' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export interface CatalogEntry {
  category: CategoryId;
  /** One line: what people make with it. */
  use: string;
  /** Extra words people search for that are not in the name or description. */
  keywords: string[];
}

export const CATALOG: Record<string, CatalogEntry> = {
  'name-tag': { category: 'names', use: '書包吊牌、鑰匙圈、寵物名牌', keywords: ['鑰匙圈', '吊牌', '名字', '雙色', 'keychain', 'tag'] },
  'plate-coaster': { category: 'names', use: '健身房風格的杯墊或紀念牌', keywords: ['杯墊', '槓片', '圓牌', '健身', 'coaster'] },
  'leaf-keyring': { category: 'names', use: '葉子造型的名字鑰匙圈、露營吊牌', keywords: ['鑰匙圈', '葉子', '森林', '露營', '吊牌', 'leaf'] },
  'climbing-hold': { category: 'names', use: '岩館、攀岩夥伴的岩點鑰匙圈', keywords: ['鑰匙圈', '攀岩', '岩點', '抱石', 'climbing'] },
  'team-jersey': { category: 'names', use: '球隊每人一個的球衣吊牌，名字加背號', keywords: ['鑰匙圈', '球隊', '球衣', '背號', '紀念品', '吊牌', 'jersey'] },
  'sports-medal': { category: 'names', use: '路跑、運動會、社團比賽的獎牌', keywords: ['獎牌', '名次', '比賽', '路跑', '紀念', 'medal'] },
  'qr-plate': { category: 'names', use: 'Wi-Fi、網站、名片連結的立體 QR Code 牌', keywords: ['qr', 'qrcode', '二維碼', '條碼', '網址', 'wifi', '掃描'] },
  'nfc-tag': { category: 'names', use: '放 NFC 貼紙的吊牌，手機碰一下就開連結', keywords: ['nfc', '晶片', '感應', '吊牌', 'ntag', '鑰匙圈'] },
  'electronics-enclosure': { category: 'storage', use: '開發板、感測器、小電路的外殼', keywords: ['外殼', '電路板', 'pcb', '開發板', 'arduino', 'raspberry', '機殼', '盒子', 'case'] },
  'desiccant-box': { category: 'storage', use: '裝散裝矽膠乾燥劑的透氣盒', keywords: ['乾燥劑', '矽膠', '防潮', '除濕', '透氣', '盒子'] },
  'spool-desiccant': { category: 'storage', use: '放進線材盤中心孔的乾燥劑筒，可裝濕度計', keywords: ['乾燥劑', '線材', '線盤', '耗材', '濕度計', '防潮', 'filament', 'spool'] },
  'desk-nameplate': { category: 'names', use: '辦公桌、會議桌上的姓名牌', keywords: ['名牌', '立牌', '職稱', '桌牌'] },
  'figure-gift-box': { category: 'gifts', use: '把小人裝起來送人的禮盒', keywords: ['禮物', '盒子', '抽屜', 'gift'] },
  'hide-figure': { category: 'gifts', use: '藏在家裡角落的小公仔', keywords: ['公仔', '小人', '擺飾', 'figure'] },
  'flame-buddy': { category: 'gifts', use: '原創的小火焰公仔，和躲貓貓小人一起擺', keywords: ['火焰', '火苗', '公仔', '擺飾', '小火', 'flame'] },
  'maze-box': { category: 'gifts', use: '要走出迷宮才打得開的禮物盒', keywords: ['禮物', '機關', '謎題', '紅包', 'puzzle'] },
  'cube-puzzle': { category: 'gifts', use: '送人的立體拼圖，附收納盒', keywords: ['拼圖', '益智', '玩具', 'puzzle'] },
  'desk-calendar': { category: 'gifts', use: '桌上的萬年曆擺飾', keywords: ['日曆', '月曆', '桌曆', 'calendar'] },
  'storage-box': { category: 'storage', use: '小東西的收納盒，可加蓋', keywords: ['盒子', '收納', '置物', 'box'] },
  'gridfinity-bin': { category: 'storage', use: '抽屜整理用的模組化收納格', keywords: ['收納', '抽屜', '分格', 'gridfinity'] },
  'gridfinity-baseplate': { category: 'storage', use: '放收納格的抽屜底板', keywords: ['抽屜', '底板', 'gridfinity'] },
  'pen-holder': { category: 'storage', use: '桌上的筆筒', keywords: ['筆', '桌面', '文具'] },
  'phone-stand': { category: 'storage', use: '看影片、視訊用的手機立架', keywords: ['手機', '支架', '平板', 'stand'] },
  'wall-hook': { category: 'storage', use: '貼牆或鎖牆的掛勾', keywords: ['掛勾', '牆', '鑰匙', 'hook'] },
  'cable-clip': { category: 'storage', use: '桌邊整理電線', keywords: ['電線', '理線', '充電線', 'cable'] },
  lithophane: { category: 'images', use: '照片做成背光燈片', keywords: ['照片', '燈', '夜燈', 'lithophane'] },
  'art-relief': { category: 'images', use: '圖片做成分層換色的多色浮雕畫、鑰匙圈、杯墊、名牌、盒蓋', keywords: ['鑰匙圈', '杯墊', '名牌', '盒蓋', '浮雕', '多色', '換色', '分層', '藝術', '海浪', '高度圖', 'relief', 'hueforge'] },
  'image-outline': { category: 'images', use: 'Logo、剪影做成鑰匙圈或餅乾模', keywords: ['鑰匙圈', 'logo', '剪影', '餅乾模', 'svg', 'png'] },
  'mesh-prep': { category: 'images', use: '整理別處下載或 AI 生成的模型', keywords: ['stl', 'obj', 'glb', '修復', '匯入', '底座'] },
};

const FALLBACK: CatalogEntry = { category: 'storage', use: '', keywords: [] };

export function catalogOf(id: string): CatalogEntry {
  return CATALOG[id] ?? FALLBACK;
}

export function categoryLabel(id: CategoryId): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? '';
}

/** Lower-case, full-width ASCII to half-width, spaces and slashes dropped. */
export function fold(s: string): string {
  return s
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .toLowerCase()
    .replace(/[\s/／・·、,，]+/g, '');
}

/** What a library card can be searched by. */
export interface Searchable {
  name: string;
  description?: string;
  use?: string;
  category?: string;
  keywords?: string[];
  fields?: string[];
}

/**
 * Every word of the query (split on spaces) must appear somewhere; name hits
 * rank above keyword hits, which rank above description and field hits.
 * Returns the indexes of the matches in rank order (ties keep the input order).
 */
export function searchCards(items: Searchable[], query: string): number[] {
  const words = query.split(/[\s　]+/).map(fold).filter(Boolean);
  if (!words.length) return items.map((_, i) => i);
  const scored: { i: number; score: number }[] = [];
  items.forEach((it, i) => {
    const name = fold(it.name);
    const strong = fold([it.use ?? '', it.category ?? '', ...(it.keywords ?? [])].join(' '));
    const weak = fold([it.description ?? '', ...(it.fields ?? [])].join(' '));
    let score = 0;
    for (const w of words) {
      if (name.includes(w)) score += 3;
      else if (strong.includes(w)) score += 2;
      else if (weak.includes(w)) score += 1;
      else return;
    }
    scored.push({ i, score });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.i);
}
