# AI Image-to-Print 開發規格

版本：v0.1（提案）  
專案：[parametric-3d](https://github.com/kennyHuang1110/parametric-3d)  
建議存放：`docs/AI-IMAGE-TO-PRINT-SPEC.md`

## 1. 目標與範圍

整合 Google Gemini Nano Banana 圖片生成能力與既有參數化建模工具，讓使用者從文字或照片產生可列印的藝術浮雕、鑰匙圈、名牌、盒蓋及多色藝術畫。優先保留圖案精緻度，減少不必要的換料、空駛及細碎走線。

沿用 Next.js、TypeScript、Three.js、Manifold WASM、Worker、IndexedDB 及既有 STL／3MF 匯出能力。不新增 Python 後端、第二套 CAD 核心、完整切片器、會員或金流。預設印表機為 Bambu Lab A2L，實際尺寸限制沿用既有印表機設定。

本規格依前次討論整理；尚未重新檢查最新 Git commit 或逐檔確認實作，以下路徑及介面均為建議，開發前須盤點既有模組，避免重複開發。

## 2. 系統架構

```mermaid
flowchart TD
    A[文字描述] --> B[Gemini 圖片 API]
    C[本機圖片匯入] --> D[影像前處理]
    B --> D
    D --> E[高度圖及色階量化]
    E --> F[分層換色及幾何生成]
    F --> G[既有 Geometry Worker]
    G --> H[Three.js 預覽及列印檢查]
    H --> I[STL / 3MF / 換色高度表]
    I --> J[Bambu Studio / A2L]
```

無 API Key 或離線時，本機圖片匯入與既有建模功能仍須可用。

## 3. 功能需求

### AI-01 AI 圖片工作室

建議路由 `/ai`，提供文字生圖、參考圖片修改、重新生成、版本歷史及 PNG 匯出。支援 1:1、2:1、1:2、4:3、3:4 比例（依供應商能力調整）。模型 ID 可設定，不硬編碼未驗證的型號。API Key 僅存於伺服器環境變數；若部署為純靜態網站，先保留手動匯入流程，API 功能另行部署。

內建提示詞模板：藝術浮雕、剪影線稿、灰階高度圖、客製吊牌、多色藝術畫、浮雕燈片。

提示詞範例：

> 生成正面正交視角的日式海浪灰階高度圖，黑色最低、白色最高，無投影、反光或透視變形，保留浪花紋路，避免細碎孤立線條，比例 2:1，適合 FDM 浮雕建模。

AI 圖片不是經驗證的深度資料；須經使用者預覽及幾何檢查。

### AI-02 影像前處理

| 功能 | 要求 |
|---|---|
| 亮度、對比、Gamma、反相 | 即時預覽、可復原 |
| 平滑、銳化 | 可獨立調整 |
| 去背、裁切 | 明確定義透明區域的處理方式 |
| 色階量化 | 2～32 級，受可用高度級數限制 |
| 最小特徵寬度 | 依模型實際尺寸及線寬計算 |
| 小區域過濾 | 合併或移除，須可預覽差異 |

原始圖片不可被覆蓋；保存處理參數，相同輸入及參數應產生相同幾何。高成本處理移至 Worker，支援取消與進度回報。

### AI-03 藝術浮雕模板

新增 `art-relief`，與背光浮雕燈片區分。

| 參數 | 建議初始值／範圍 |
|---|---|
| 模型寬度 | 90 mm，可調 40～300 mm |
| 高度 | 依圖片比例，可自訂 |
| 底板厚度 | 1.2 mm，可調 0.8～3.2 mm |
| 浮雕深度 | 1.6 mm，可調 0.4～4 mm |
| 噴嘴 | 0.2／0.4／0.6 mm，預設 0.4 mm |
| 層高 | 0.08／0.12／0.16／0.20 mm，須符合噴嘴設定 |
| 首層高度 | 依切片設定，獨立參數 |
| 耗材 | 2～4 色 |
| 最小特徵 | 初始建議為噴嘴直徑 × 1.2，依實際線寬修正 |

提供原圖、灰階圖、高度圖、3D 預覽、剖面及換色表。厚度與高度須對齊首層及後續層高；不得默默修改使用者指定的換色位置。

### AI-04 多色疊層引擎

1. 雙色輪廓：底板加凸起圖案，適合 Logo、名牌、鑰匙圈。
2. 高度分層：每一高度區間僅使用指定耗材，避免同層多色。
3. Filament Painting：利用耗材厚度與透光特性模擬疊色，類似 HueForge。

幾何須封閉、無體積重疊、上層有下層支撐。STL 匯出聯集實體；3MF 保留色彩部件及群組，並驗證 Bambu Studio 實際相容性。另輸出換色層號與 Z 高度表，作為切片器不保留換色設定時的備援。

單向 N 色分層的理想顏色切換次數為 N−1；切片器可能另計初始載料等操作，驗收時須區分。首層高度與一般層高不同時，層頂高度為 `firstLayerHeight + (n-1)*layerHeight`（n 從 1 起算）。

### AI-05 耗材資料庫及透光模擬

本機設定檔支援 Bambu Lab、eSUN、自訂耗材。不得以品牌或色名推定精確透光率。

```typescript
interface FilamentProfile {
  id: string;
  brand: string;
  name: string;
  material: 'PLA' | 'PETG' | 'ABS' | 'ASA' | 'TPU';
  color: string;
  density: number; // g/cm³
  transmissionDistanceMm?: number;
  calibrationSamples?: {
    thicknessMm: number;
    measuredColor: string;
  }[];
}
```

提供厚度校準試片及實測色彩輸入。未校準時須標示近似預覽；不得宣稱實物色彩完全一致。

### AI-06 列印複雜度最佳化

針對先前海浪浮雕案例（外牆、空駛、內部實心填充合計約 62.8% 時間），除了減少換料，也需降低不必要的路徑複雜度。

| 指標 | 處理方式 |
|---|---|
| 細碎輪廓、獨立島嶼 | 分層統計、可選合併 |
| 過細線條 | 依線寬標記 |
| 輪廓總長 | 分層統計 |
| 填縫風險 | 標記狹窄區域 |
| 三角面數 | 可選幾何簡化，保持封閉性 |
| 換色次數 | 依高度計畫推算 |
| 懸空區域 | 上下層投影檢查 |

三種模式：精緻優先（預設、不自動犧牲細節）、平衡、快速列印。最佳化前後並排預覽，提供差異圖與指標；使用者確認後才套用。三角面數不等於切片路徑數，不可將複雜度指標宣稱為精確列印時間。

## 4. 建議目錄

```text
app/ai/page.tsx
app/api/ai/image/route.ts
components/ai/{PromptEditor,ImageEditor,HeightmapPreview,FilamentSelector,LayerEditor,QualityComparison}.tsx
lib/ai/{provider,gemini,prompts,types}.ts
lib/image/{preprocess,heightmap,quantize,simplify}.ts
lib/relief/{build,layer-plan,filament-optics,complexity}.ts
templates/art-relief/
config/filaments.json
tests/unit/
tests/e2e/
docs/AI-IMAGE-TO-PRINT-SPEC.md
```

實作前核對現有目錄、模板註冊、Worker 協定、專案檔 schema 及匯出器，優先擴充既有介面。專案檔需版本化並維持向後相容；不得保存 API Key。

## 5. 安全與資源限制

- SEC-01：API Key 不得進入前端 Bundle、Git、localStorage、專案檔或日誌。
- SEC-02：驗證實際圖片格式、MIME、檔案大小及解碼後像素數，限制記憶體及幾何面數。
- SEC-03：禁止任意遠端 URL 抓圖，避免 SSRF。
- SEC-04：API 逾時、速率限制、費用上限；公開部署須有存取控制，避免 API 額度遭濫用。
- SEC-05：不得執行 AI 生成的任意程式碼；SVG 如納入支援，須移除腳本、事件及外部資源。
- SEC-06：圖片傳送至 Google 前取得使用者同意，告知資料會離開本機。
- SEC-07：API 失敗不得影響離線建模；錯誤訊息不得洩漏憑證。

## 6. 開發階段

| 階段 | 交付內容 |
|---|---|
| Phase 0 | 盤點既有程式、確認相容性及測試基準 |
| Phase 1 | 本機圖片轉藝術浮雕、高度量化、分層換色、STL／3MF |
| Phase 2 | Nano Banana API、提示詞模板、圖片修改、版本歷史 |
| Phase 3 | 最小特徵檢查、複雜度分析、最佳化前後比較 |
| Phase 4 | 耗材校準、透光模擬、自動色階與換色計畫 |
| Phase 5 | 鑰匙圈、盒蓋、杯墊、名牌及自由設計整合 |

各階段獨立驗收，先完成 Image-to-Relief 再接 AI API。

## 7. 驗收標準

- [ ] 無 API Key 仍可正常使用所有既有功能。
- [ ] AI 圖片及本機圖片均可轉為藝術浮雕。
- [ ] 相同圖片與參數生成相同幾何。
- [ ] 支援雙色、三色、四色單向高度分層。
- [ ] 雙色模型以一次實際顏色切換為目標。
- [ ] 首層與一般層高不同時，換色高度及層號仍正確。
- [ ] 匯出模型通過封閉實體、成型範圍及支撐檢查。
- [ ] Bambu Studio 正常開啟 STL／3MF 並切片，驗證色彩部件與換色表。
- [ ] 最佳化前後可比較，原始圖片及模型可復原。
- [ ] 專案可儲存、重新開啟，舊版專案仍可載入。
- [ ] Worker 支援取消，重算不長時間阻塞主執行緒。
- [ ] 通過既有單元及 E2E 回歸測試。
- [ ] 驗證 API 失敗、超大圖片、無效格式、速率限制及憑證保護。
- [ ] A2L 實印海浪、森林、人像三種作品，記錄時間、耗材、換色次數及細節品質。

## 8. 非目標

不做 AI 任意 3D Mesh 生成、自動控制印表機、完整切片器、第二套 CAD 核心、Python 微服務、會員、金流、雲端模型儲存或強制 Gemini 依賴。

## 9. 參考與限制

- [專案 GitHub](https://github.com/kennyHuang1110/parametric-3d)
- [既有 SPEC.md](https://github.com/kennyHuang1110/parametric-3d/blob/main/docs/SPEC.md)
- [Gemini 圖片生成官方文件](https://ai.google.dev/gemini-api/docs/image-generation)

本文件為開發提案，未修改 GitHub、未執行程式測試。實際 API 型號、部署方式、3MF 換色相容性及耗材光學效果須於開發階段確認。

## 10. 實作狀態

以下是實際做完並驗證過的部分；各階段的勾選以這裡為準。

### Phase 0 盤點（2026-12-28，基準 `bdfe79d`）

| 規格項目 | 既有模組 | 處理方式 |
|---|---|---|
| 圖片參數、解碼、縮圖 | `p.image`（`lib/template.ts`）、Worker 的 `decodeImage`、`components/ParamPanel.tsx` | 沿用；圖片以 PNG data URL 存在參數值，原圖不覆蓋 |
| 等高線、色階量化 | `lib/image.ts`（`traceContours`、`quantize`） | 沿用 `traceContours` |
| 層高換算、依高度切色 | `lib/studio/colors.ts`（自由設計用） | 浮雕模板自己的層計畫在 `lib/relief/plan.ts`，公式相同 |
| 3MF 色彩部件 | `lib/export/threemf.ts`（同一 `object` 的部件組成一件） | 沿用，無需修改 |
| 列印檢查、估重、各色用量 | `lib/analysis.ts`、`lib/issues.ts`、`lib/filament.ts` | 沿用；薄壁檢查加上「相疊部件視為同一實體」 |
| 背光燈片 | `templates/lithophane` | 不動；`art-relief` 是另一個模板 |
| 專案檔 schema | 模板參數值即專案內容 | 沒有改 schema，舊設定照常載入 |

規格第 4 節建議的 `lib/image/` 目錄與既有的 `lib/image.ts` 同名，改放 `lib/relief/` 與 `lib/image-guard.ts`。

### Phase 1 本機圖片轉藝術浮雕（完成）

| 項目 | 內容 | 位置 |
|---|---|---|
| AI-02 影像前處理 | 亮度、對比、Gamma、反相、平滑、銳化、透明處理（當最低／挖掉）、置中裁切、小區域過濾；純函式，相同輸入相同結果 | `lib/relief/field.ts` |
| AI-03 藝術浮雕模板 | `art-relief`：寬 40–300 mm、底板 0.8–3.2 mm、浮雕 0.4–4 mm、色階 2–32 級、噴嘴 0.2／0.4／0.6、層高 0.08–0.20、首層高度獨立、2–4 色 | `templates/art-relief/` |
| 層高對齊 | 底板與浮雕厚度對齊層頂並在提醒中說明；色階超過可用層數時改用層數 + 1 並說明；噴嘴與層高不相容時拒絕並說出可用範圍 | `lib/relief/plan.ts` |
| AI-04 雙色輪廓、高度分層 | 每一級是一個平台，上一級的輪廓一定在下一級之內（每層都有支撐）；依高度切成各色部件，部件共面不重疊，每層只有一色；N 色換色 N−1 次 | `lib/relief/build.ts` |
| 換色位置 | 自動：底板一色、浮雕平均分。手動：不在層界上的高度照使用者輸入保留，提醒並指出最近的層，不自動修改 | `lib/relief/plan.ts` |
| 換色表 | 檢查分頁列出次序、Z 高度、起始層號、顏色，可下載 CSV | `components/ChangeTable.tsx` |
| 預覽 | 原圖、調整後灰階、依線材上色的高度圖、中間橫切剖面；3D 預覽沿用 | `components/ReliefPreview.tsx` |
| 匯出 | 3MF 每色一個部件、同一件；STL 先聯集成單一封閉實體 | Worker `mergeParts` |
| SEC-02 圖片檢查 | 依檔案內容判斷格式（不看副檔名）、檔案上限 25 MB、解碼像素上限 5000 萬；模板圖片與工具照片兩個入口都套用 | `lib/image-guard.ts` |
| 最小特徵（先行） | 小於噴嘴 × 1.2 見方的孤島與小孔計數並提醒 | `templates/art-relief/` |

測試：`tests/unit/relief.mjs`（44 項）、`tests/e2e/relief.mjs`（23 項）。

Phase 1 尚未涵蓋、留給後續階段的：Filament Painting 與透光模擬（Phase 4）、去背（目前只處理圖片本身的透明度）、Worker 取消與進度回報（目前沿用既有的「只算最新一次」排隊機制，預設圖 0.2 秒、32 級約 0.8 秒）、Gemini API（Phase 2）。

### Phase 3 最小特徵、複雜度分析、最佳化前後比較（完成）

| 項目 | 內容 | 位置 |
|---|---|---|
| 分層統計 | 每一級的孤島數、孔數、單層輪廓長度、過細線條面積、狹窄縫隙面積、輪廓點數、該輪廓印幾層；加總成輪廓總長、孤島 × 層數、單層最多孤島 | `lib/relief/complexity.ts` |
| 最小特徵 | 「最小特徵」參數（0 = 噴嘴 × 1.2，可照實際線寬改）；比它細的線條、比它窄的縫隙各自量面積並提醒，點提醒會到「去除細線」欄位 | `templates/art-relief/` |
| 去除細線 | 新參數：輪廓先開後閉，比設定寬度細的線拿掉、窄的縫填起來；處理後仍保證每一級在下一級之內 | `lib/relief/build.ts` |
| 懸空檢查 | 逐級計算超出下一級的面積（構造上為 0，作為驗證值回報） | `lib/relief/complexity.ts` |
| 三種模式 | 精緻優先（預設，不提出任何更動）、平衡、快速列印；模式只會提出參數更動（平滑、小區域過濾、去除細線、色階、取樣間距），而且只往更簡單的方向調 | `suggest()` |
| 前後比較 | 模式先另外建一次模型，不動目前的模型：並排顯示兩張俯視圖、差異圖（變高／變低）、各指標的前後數值與百分比、會更動的設定；按「套用」才生效 | `components/ComplexityPanel.tsx` |
| 可復原 | 套用後可「還原到最佳化前」；原圖從頭到尾不變 | 同上 |
| 取消 | 試算中可取消（結果回來時丟棄，不會套用） | 同上 |

面板上註明：這些是模型輪廓的統計，不是切片路徑，也不能換算成精確列印時間。換色次數的規則沒有改變（N 色 N−1 次）。

測試：`tests/unit/complexity.mjs`（24 項）、`tests/e2e/complexity.mjs`（16 項）。

未做：依模式自動調整換色計畫（Phase 4 的範圍）；三角面簡化目前只透過「取樣間距」和輪廓簡化達成，沒有獨立的網格減面。

### API Key 輸入（Phase 2 的前置，完成）

模板庫頁的「AI 設定」可以輸入 Gemini API Key。為了同時符合 SEC-01：

- Key 由對話框送到本工具自己的伺服器（`PUT /api/ai/key`），存成專案資料夾的 `.env.ai.local`（已被 `.gitignore` 的 `.env*` 排除；Next.js 不會自動載入這個檔名，所以不會進前端 Bundle）。
- 伺服器只回報「有沒有設定、來源是檔案還是環境變數」，任何回應都不含 Key；瀏覽器不存 Key（不進 localStorage、sessionStorage、cookie、專案檔），重新開啟對話框時欄位是空的。
- 環境變數 `GEMINI_API_KEY` 優先，設了之後對話框不能更改。
- 只接受同源請求、JSON 內容，而且只能從執行本工具的電腦（localhost）設定或移除；要從其他電腦設定需由伺服器擁有者設 `P3D_REMOTE_KEY_SETUP=1`。
- 新的「AQ.」和舊的「AIza」兩種 Key 格式都接受。

測試：`tests/e2e/aikey.mjs`（自己開一台伺服器、用暫存的 Key 檔，不會讀寫機器上真的 Key）、`tests/unit/complexity.mjs` 的格式檢查。

### Phase 2 AI 圖片工作室（程式完成；尚未用真實生圖驗證）

| 項目 | 內容 | 位置 |
|---|---|---|
| 頁面 `/ai` | 文字生圖、用圖片修改（檔案或既有版本）、重新生成、取消、下載 PNG；可帶到藝術浮雕、圖片輪廓擠出、浮雕燈片，帶入後可換回原本的圖片 | `components/ai/AiStudio.tsx`、`lib/image-handoff.ts` |
| 提示詞模板 | 規格列的六種；實際送出的文字在頁面上看得到，伺服器不再加料 | `lib/ai/prompts.ts` |
| 比例 | 1:1、4:3、3:4 直接生成；Google 沒有 2:1 和 1:2，改生成 16:9／9:16 再置中裁切，頁面會說明 | `lib/ai/types.ts` |
| 版本歷史 | 每張都是新版本，記錄來源版本、文字與設定；存在瀏覽器的 IndexedDB，只有使用者按刪除才會移除 | `lib/ai/history.ts` |
| 供應商 | Interactions API，`store: false`；模型清單可選，伺服器可用 `GEMINI_IMAGE_MODEL` 指定別的模型並成為預設 | `lib/server/gemini.ts` |
| SEC-02 | 參考圖片與 Google 回傳的圖片都依位元組判斷格式（只收 PNG、JPG、WebP）並檢查大小與像素 | `app/api/ai/image/route.ts` |
| SEC-03 | 目的網址固定、不跟隨轉址；圖片只收內容，不收網址 | `lib/server/gemini.ts` |
| SEC-04 | 逾時 120 秒；每分鐘 5 次（`P3D_AI_PER_MINUTE`）；每日估算費用上限 US$1（`P3D_AI_DAILY_USD`，0 = 停用），存檔所以重啟不歸零；預設只接受用 localhost 開啟的頁面（`P3D_REMOTE_AI=1` 放行） | `lib/server/ai-usage.ts` |
| SEC-06 | 傳送文字要同意；每一張參考圖片各自要同意。圖片先縮到長邊 1536 px 並重新編碼，拍攝地點等資訊不會送出 | `components/ai/AiStudio.tsx` |
| SEC-07 | 錯誤分類成自己的說明，不轉述 Google 的原文，不記錄 Key 與提示詞 | `lib/server/gemini.ts` |

已對真實 API 確認的：Key 有效、模型清單、錯誤格式（401、404、比例不支援的 400、免費方案的 429）。**成功生圖的回應格式只依官方文件實作**：測試用的帳號是免費方案，影像模型額度為 0，要開通付費後才能驗證。

限制：

- 費用是照 2026-12-29 價目表的估算，不是帳單；每日上限只管這個工具送出的請求。請另外在 Google 那邊設預算。
- localhost 檢查看的是請求的 Host 標頭，擋得住瀏覽器，擋不住同一個區域網路上刻意偽造標頭的程式。不信任的網路請用 `npx next start -H 127.0.0.1` 啟動。
- OpenAI 預設保留 API 內容最多 30 天供濫用監控，不用於訓練（依其文件）。
- 免費方案的內容 Google 可能用來改善產品，付費方案不會（依其價目頁）。

#### 第二個供應商：OpenAI（GPT Image）

| 項目 | 內容 | 位置 |
|---|---|---|
| 模型 | GPT Image 2.6 Flare、Sunburst，和 Gemini 模型列在同一個選單；`OPENAI_IMAGE_MODEL` 可指定別的 | `lib/ai/types.ts` |
| 呼叫 | Images API：純文字走 `generations`，附圖走 `edits`（`store: false`）；品質固定 medium，約一百萬像素 | `lib/server/openai.ts` |
| 比例 | 直接指定像素尺寸，2:1 和 1:2 不需要裁切 | `lib/ai/types.ts` |
| Key | 兩家各自一欄、各自可移除，存在同一個 `.env.ai.local`；貼錯欄位會擋下，Key 只會送到自己那一家 | `lib/server/ai-key.ts` |
| 同意 | 兩家分開勾選；伺服器會核對同意的對象就是所選模型的公司 | `lib/ai/types.ts` |
| 費用 | 兩家合計一個每日上限；OpenAI 的圖片完成後，照回應裡的 token 數改記實際費用 | `lib/server/ai-usage.ts` |

已對真實 API 確認的只有「Key 不正確」的錯誤格式。成功生圖、安全篩選、額度不足、組織驗證的處理依官方文件和推測實作，要有付費的 OpenAI Key 才能驗證。

測試：`tests/unit/ai.mjs`（20 項）、`tests/e2e/ai.mjs`（自己開一台伺服器和假的 Google、OpenAI，不使用真的 Key、不花錢）。

### Phase 5 鑰匙圈、盒蓋、杯墊、名牌、自由設計（完成）

做法是讓同一個藝術浮雕換外形，而不是在每個舊模板裡各做一次浮雕：分層、換色表、複雜度檢查都只有一份。

| 項目 | 內容 | 位置 |
|---|---|---|
| 外形 | 方形、圓角、圓形（寬高不同是橢圓）；邊框（和圖案最高處同高）；吊孔（上方凸耳或板內，孔邊留 1.8 mm）；圖片下方一行凸起的字，太長自動縮小 | `lib/relief/shape.ts` |
| 分層 | 邊框、文字、凸耳和圖片走同一套層計畫：每層仍只有一個顏色、每一級都有支撐、換色次數不變 | `lib/relief/build.ts` |
| 用途 | 「平板、鑰匙圈、杯墊、名牌、盒蓋」一鍵套用尺寸、外形和厚度；不動圖片、影像調整和顏色；可還原一步 | `lib/relief/uses.ts`、`components/ReliefUses.tsx` |
| 盒蓋 | 收納盒新增「平蓋」：盒口做一圈階梯，蓋子沉進去與盒口齊平，前緣有取蓋缺口；提醒裡列出蓋子的寬、深、圓角、厚度，照這四個數字填進藝術浮雕就能當蓋子（預設尺寸的盒子直接按「盒蓋」即可） | `templates/storage-box/` |
| AI 圖片 | AI 圖片工作室的「浮雕做成」可直接帶到鑰匙圈、杯墊、名牌、盒蓋；帶入後可整組換回 | `components/ai/AiStudio.tsx` |
| 自由設計 | 藝術浮雕可以用「加入模板」放進自由設計，和其他形狀組合 | 既有的模板物件 |
| 字型 | 只有加了文字才載入字型（`fontsIf`），沒有文字的浮雕不受影響 | `lib/template.ts` |

限制：

- 在自由設計裡，浮雕是單一物件、單一顏色；要分色得用自由設計自己的「依高度分色」。換色表和複雜度面板只在模板頁。
- 盒蓋尺寸要照收納盒的提示手動填，兩個模板之間沒有自動連動。
- 既有的名牌、槓片杯墊、桌上名牌模板沒有改，它們仍然是文字為主的模板。
- 圓形外形不能加下方文字。

測試：`tests/unit/relief5.mjs`（26 項：五種用途都是封閉實體、色帶不重疊且都有支撐、吊孔貫穿、蓋子實際放進盒口不相撞也掉不下去）、`tests/e2e/relief5.mjs`（14 項）。

第 7 節驗收標準中已可勾選的：本機圖片轉浮雕、相同輸入相同幾何、雙／三／四色單向分層、雙色一次換色、首層與層高不同時的層號、封閉實體與成型範圍與支撐檢查、舊設定可載入、既有回歸測試。Bambu Studio 實際開檔切片與 A2L 實印三種作品尚未做，需要人工驗證。
