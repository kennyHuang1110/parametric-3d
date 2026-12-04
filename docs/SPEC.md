# 個人參數化 3D 建模工具：規格與架構

更新：2026-11-18

## 產品概述

自用的網頁版參數化建模工具。用程式碼定義模型，調滑桿即時看 3D 預覽，一鍵匯出 STL/3MF 送進切片軟體列印。

- **使用者**：自己（單人、本機執行或私人部署）
- **要解決的問題**：同一個零件常要改尺寸、孔位、文字再印一次，每次回 CAD 改圖太慢，OpenSCAD 的介面又太陽春
- **核心價值**：模板寫一次，之後只調參數；預覽即時、匯出可直接列印
- **不做**：金流、訂單、報價、會員、多租戶、雲端切片

## 市場參考

要借鏡的是「參數面板 + 即時預覽 + 匯出」這套體驗，不是商城功能。下表依我已知的公開功能整理，未逐一查證。

| 工具 | 建模方式 | 值得借鏡 | 不適合的地方 |
| --- | --- | --- | --- |
| OpenSCAD Customizer | .scad 註解自動產生參數面板 | 用註解宣告參數範圍、下拉選單、分組；可存 preset | 桌面程式、預覽慢、介面舊 |
| MakerWorld Parametric Model Maker | 在網頁上跑 OpenSCAD | 瀏覽器內生成、參數化模板庫 | 綁平台，程式碼不好管理 |
| Thingiverse Customizer | 在伺服器端跑 OpenSCAD | 每組參數視為一個變體 | 生成要排隊，服務不穩 |
| Onshape Configurations | 雲端 CAD 配置表 | 用表格管理多組尺寸變體 | 要先學會完整的 CAD |
| CadQuery / build123d | Python 程式建模（OCCT 核心） | 圓角、倒角、STEP 匯出能力強 | 需要 Python 環境 |

## 使用流程

1. 選模板
2. 調參數（隨時可存成 preset）
3. Worker 生成幾何
4. 看預覽與尺寸：判斷能不能印。不行就回到第 2 步，或改模板程式
5. 匯出 STL / 3MF
6. 切片並列印

改參數到更新預覽全在瀏覽器內完成，不經過伺服器。只有匯出和存 preset 會產生檔案。

## 系統架構

```text
┌──────────────── 瀏覽器 ────────────────┐
│ 主執行緒（Next.js 頁面）  ⇄  幾何 Worker  │
│  參數面板、Three.js 預覽  comlink  manifold-3d WASM
│  zustand/React 狀態              模板 build(params)
└──────┬──────────────────────────┬──────┘
       │ fetch                    │ 下載 STL / 3MF
 Next.js 本機伺服器            切片軟體 → 3D 印表機
       │ 讀寫
 本機檔案（templates/、presets、config/）
```

重算放在 Worker 裡，拖滑桿時畫面不會卡。沒有資料庫、登入或外部服務。

## 參數化模板設計

每個模板是一支 TypeScript 檔，包含參數 schema 和幾何生成函式。幾何核心用 Manifold（manifold-3d WASM）。

| 幾何核心 | 優點 | 缺點 | 用途 |
| --- | --- | --- | --- |
| Manifold（採用） | 布林運算快、輸出保證是 manifold、可在瀏覽器執行 | 沒有真正的圓角/倒角 | 主力 |
| JSCAD | 純 JS、API 簡單 | 複雜布林運算慢 | 備案 |
| OpenSCAD WASM | 可直接用現有 .scad | 每次整體重算、慢 | 第 3 階段：匯入 |
| OCCT（CadQuery） | B-rep、圓角、STEP | 檔案大、需要後端 | 第 3 階段：STEP |

- 參數型別：`number`、`integer`、`boolean`、`select`、`text`、`color`、`image`；可加 `group`（面板分組）、`visibleIf`（依其他參數決定是否顯示）、`help`
- `build` 必須是純函式：同樣的參數一定產生同樣的幾何
- `parts` 是多色列印的單位，匯出 3MF 時每個 part 是一個物件
- `validate` 失敗時保留上一個有效的預覽，只在畫面上顯示錯誤
- Worker 會攔截所有 Manifold/CrossSection 物件，生成結束後統一釋放 WASM 記憶體
- 文字：opentype.js 取字型輪廓，曲線以 0.02 mm 誤差展開成多邊形，用 NonZero 規則轉成 `CrossSection`（筆畫重疊會合併、口字的洞會保留）。內建 Noto Sans TC 粗體（約 5.8 MB），只有宣告 `fonts` 的模板才會載入
- 3MF：每個 part 一個 mesh 物件，顏色寫在 `basematerials`；`object` 相同的 part 用 `<components>` 組成一個物件

## Gridfinity 收納盒

尺寸取自社群規格（[gridfinity.xyz](https://gridfinity.xyz/specification/)），細節數值依 [gridfinity-rebuilt-openscad](https://github.com/kennetek/gridfinity-rebuilt-openscad) 的 `standard.scad`：

- 網格 42 mm，收納盒每格 41.5 mm（每邊留 0.25 mm），外圓角半徑 3.75 mm
- 每格一個底座腳：由下而上 45° 0.8、垂直 1.8、45° 2.15（共 4.75 mm），最底 35.6 mm
- 高度 = 7 mm × 單位，從底部量起、含底座、不含唇緣；內部底面在 7 mm
- 堆疊唇緣：45° 0.7、垂直 1.8、45° 1.9（標稱 4.4 mm）。頂端保留 0.6 mm 平面，不做刀口，所以實際多 3.8 mm；牆比唇緣薄時下方加 45° 支撐
- 隔板 1.2 mm，頂端低於盒口 1 mm（上層收納盒的腳會沉到 7u 下方約 0.35 mm）
- 磁鐵孔 Ø6.5 × 2.4 mm，距格中心 ±13 mm
- 已用幾何驗證：最底尺寸、總高，以及疊放時上下兩個盒子不重疊、接觸位置在 7u − 0.35 mm

### 底板

- 每格一個凹槽，輪廓依 `BASEPLATE_LIP`：由下而上 45° 0.7、垂直 1.8、45° 2.15（共 4.65 mm），頂端是整格 42 mm、圓角 4 mm，最底 36.3 mm
- 薄型：凹槽穿透底部，只剩格線，最省料；格線頂端和底部依規格是刀口，壁厚檢查會標出
- 實心底＋磁鐵孔：底下多 3.4 mm 實心，每格 4 個 Ø6.5 × 2.4 mm 孔，位置和收納盒相同
- 依抽屜內尺寸：每邊留 0.5 mm 間隙，放得下幾格放幾格，剩下的平均補成兩側實心邊
- 分片：任一方向超過「每片最多格數」就沿格線切開，片數取最少、格數平均分（10 格 → 5 + 5）。每片是獨立物件，預覽中留 4 mm 間距
- 成型範圍改為逐物件檢查（同 `object` 的零件算一個），超出時橫幅列出是哪幾片
- 已用幾何驗證：1×1 收納盒放進凹槽不重疊，水平每邊約 0.25 mm 間隙；磁鐵版往下 0.1 mm 就會碰到底面

## 圖片模板

上傳圖片在瀏覽器內轉成模型，不經過伺服器或外部服務。

- `image` 參數：上傳時縮到長邊 600 px、轉成灰階 PNG（保留透明度），以 data URL 當參數值（上限 4 MB），所以 preset、localStorage、匯出檔名都照常運作。批次 CSV 不能設定圖片
- Worker 生成前用 `createImageBitmap` + `OffscreenCanvas` 解碼成亮度陣列（快取最近 4 張），以 `images` 傳給模板
- 「墨量」= (1 − 亮度) × 不透明度：黑白線稿和透明背景 PNG 用同一套規則
- 浮雕燈片：以取樣間距（預設 0.4 mm）建高度圖網格，厚度在最薄與最厚之間線性對應墨量；直接組成 mesh（頂面網格、側牆、底面扇形）再 `Manifold.ofMesh`。彎曲時用 `warpBatch` 捲成圓弧並直立
- 圖片輪廓：marching squares 描出等值線（線性內插、鞍點以格子中心判斷、濾掉小於 4 px² 的雜點），用 EvenOdd 規則轉成 `CrossSection` 後 `simplify`。鑰匙圈的吊環接在輪廓最高點上方
- 不做：AI 照片轉 3D（需要外部服務或 GPU，產出通常也要修過才能印）

## 資料模型

不用資料庫，全部是可以進 git 的檔案。

| 實體 | 位置 | 主要欄位 |
| --- | --- | --- |
| Template | `templates/<id>/index.ts` | id、name、params、validate、build |
| Preset | `templates/<id>/presets/<name>.json` | name、values、note、updatedAt |
| Printer | `config/printers.json` | id、name、bed [x, y, z]（mm） |
| Material | `config/materials.json` | id、name、density（g/cm³） |
| Thumbnail | `templates/<id>/thumbnail.png` | 512×512 PNG，從預覽畫面中央裁切 |

瀏覽器的 localStorage 只用來記住上次的參數、上次用的 preset、選的印表機和列印設定（材料、牆數、線寬、填充率、懸空角度、最小壁厚）。

API（Next.js Route Handler，只讀寫上述檔案；模板 id 一律比對 registry，不直接拼路徑）：

| 方法 | 路徑 | 用途 |
| --- | --- | --- |
| GET | `/api/templates/:id/presets` | 列出 preset |
| POST | `/api/templates/:id/presets` | 儲存 `{ name, values, overwrite? }`；同名且沒有 overwrite 時回 409 |
| DELETE | `/api/templates/:id/presets/:name` | 刪除 |
| GET / PUT | `/api/templates/:id/thumbnail` | 讀取／上傳縮圖（只接受 PNG，上限 2 MB） |

Preset 名稱就是檔名：最多 60 字，不能有 `\ / : * ? " < > | %`，不能是 Windows 保留名稱。`/t/<id>?preset=<名稱>` 可以直接開啟某個 preset。

## 可列印性檢查

每次生成後，Worker 會在背景（延遲 250 ms，拖滑桿時不卡）檢查最新的 mesh。結果顯示在側欄，問題區域可在預覽上標示（橘色：懸空，紅色：薄壁）。

| 檢查 | 做法 |
| --- | --- |
| 封閉實體 | Manifold 保證輸出是 manifold；`status()` 有錯就直接生成失敗 |
| 成型範圍 | 每個物件（同 `object` 的零件合計）的外框尺寸和印表機 `bed` 比較 |
| 懸空 | 面朝下、與垂直方向夾角超過設定值（預設 45°，容許 0.1° 誤差）的三角面。貼在印床上，或正下方 0.05 mm 內有其他表面（例如凸字底面貼著底板）的不算 |
| 水平懸空（架橋） | 懸空面中與水平相差 3° 以內的另外列出、以黃色標示，只當提示：切片軟體會直接拉線架橋，跨距大才要支撐（例如 Gridfinity 底座之間的縫、磁鐵孔頂） |
| 薄壁 | 從每個三角面中心沿法線反方向往實體內打射線，在「最小壁厚」（預設 0.8 mm）內就穿出去的算薄壁，並記錄最薄處 |

射線用每個零件各自的 BVH 加速，3 萬個三角面約 0.15 秒。面積小於 4 mm² 的不警告（尖角一定量得很薄，切片軟體也會直接略過）。

已知限制：以三角面中心取樣，大面積三角形只有局部薄時會整片算進去或漏掉；水平懸空不計算實際跨距。

## 材料估算

不做報價，只估材料用量；精確的時間和克數以切片軟體為準。

克數 ≈ ρ × (V外殼 + (V − V外殼) × 填充率)

- V：模型體積（cm³），由 Manifold 算出
- V外殼 ≈ min(V, 表面積 × 牆數 × 線寬)
- ρ：材料密度，見 `config/materials.json`（PLA 1.24、PETG 1.27、ABS 1.04、ASA 1.07、TPU 1.21 g/cm³）
- 線材長度以 1.75 mm 線徑換算；多零件時分別列出每個零件的克數（多色列印用）

## 批次匯出

用 CSV 一次產生多個變體，打包成 ZIP 下載。

- 標題列：參數 key 或面板上的標籤，加上選填的 `name`（檔名）欄
- 每一列一個變體；空白格沿用編輯器目前的值。布林值可填 `true/false`、`1/0`、`是/否`；下拉選單可填值或標籤
- 數字超出範圍會夾回範圍並警告；不是數字、選項不存在等錯誤只跳過該列
- 「下載範本 CSV」會輸出目前參數和所有 preset，各一列（UTF-8 BOM，Excel 可直接開）
- ZIP 裡每列一個 STL 或 3MF，另附 `batch-report.csv`（尺寸、體積、估計克數、警告）
- 批次生成使用同一個 Worker，但不會覆蓋預覽用的 mesh

## 技術選型

| 層 | 選用 |
| --- | --- |
| 框架 | Next.js 16（App Router）+ TypeScript |
| 3D 預覽 | three + @react-three/fiber + @react-three/drei |
| 幾何 | manifold-3d 3.5（WASM，執行時從 `public/vendor/manifold` 載入） |
| Worker 通訊 | comlink |
| 文字 | opentype.js 2.0 + Noto Sans TC Bold |
| 匯出 | 自寫二進位 STL；3MF 以 fflate 打包 |

## 里程碑

| # | 內容 | 狀態 |
| --- | --- | --- |
| 1 | 骨架：Next.js 專案、Three.js 場景、印床格線 | 完成 |
| 2 | 幾何管線：Worker 載入 Manifold，收納盒模板可預覽 | 完成 |
| 3 | 參數面板 + STL 匯出 → 實際列印驗證尺寸 | 程式完成，待實際列印 |
| 4 | 文字擠出（含中文）、多 part、3MF 多色匯出；名牌模板 | 程式完成，待切片軟體與實際列印驗證 |
| 5 | Preset 存取、模板庫縮圖 | 完成 |
| 6 | 第 2 階段：可列印性檢查、材料估算、批次匯出 | 完成 |
| 7 | 圖片模板：浮雕燈片、圖片輪廓擠出（鑰匙圈、立體圖形、餅乾模） | 完成，待實際列印 |
| 8 | 實用模板：壁掛掛勾（側躺列印、淚滴形沉頭孔）、理線夾（C 形卡槽，開口 ≥ 71% 免支撐）；預設印表機改為 Bambu Lab A2L | 完成，待實際列印 |
| 9 | Gridfinity 相容收納盒（底座、堆疊唇緣、隔板、磁鐵孔）；列印檢查區分架橋 | 完成，待實際列印 |
| 10 | 躲貓貓小人：原創大頭小人，四十種姿勢（揮手、探頭、坐邊緣、吊邊緣附黏貼片、推東西、抱頭蹲下、抱膝坐、趴著托腮、倒立、爬繩子、拿放大鏡、靠牆坐、躺著翹腳、叉腰、托腮思考、伸懶腰、奔跑、盤腿坐、鞠躬、撐傘、拿旗子、敬禮、指向前方、摀眼數數、跪坐、爬行、坐著看書、躡手躡腳、側躺睡覺、單腳平衡、坐邊緣釣魚、搬箱子、拿氣球、伸腿坐、蹲馬步、側踢、雙手平舉、下腰、彎腰摸地、縮成一團），以骨架角度與兩段式 IK 生成；繩子、放大鏡、雨傘、旗子、書、釣竿、箱子、氣球為獨立零件可雙色列印；接觸面自動削平方便點膠 | 完成，待實際列印 |
| 11 | Gridfinity 底板：薄型或磁鐵孔、依抽屜尺寸補邊、超過列印床自動分片；成型範圍改為逐物件檢查 | 完成，待實際列印 |

## 風險

| 風險 | 影響 | 對策 |
| --- | --- | --- |
| Manifold 沒有圓角/倒角 | 外觀較硬 | 用 2D offset（Round）、hull 近似；真的需要再導入 OCCT |
| 中文字型檔很大（數 MB） | 第一次載入慢 | 用到文字才載入，或改用子集字型 |
| 複雜模型重算超過 1 秒 | 拖滑桿不順 | 拖動時降低解析度，放開再算全精度；用參數 hash 快取 |
| 印出尺寸與模型不符 | 孔位套不進 | 模板加 `tolerance` 參數（預設 0.2 mm） |
