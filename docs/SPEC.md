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

- 參數型別：`number`、`integer`、`boolean`、`select`、`text`、`color`；可加 `group`（面板分組）、`visibleIf`（依其他參數決定是否顯示）、`help`
- `build` 必須是純函式：同樣的參數一定產生同樣的幾何
- `parts` 是多色列印的單位，匯出 3MF 時每個 part 是一個物件
- `validate` 失敗時保留上一個有效的預覽，只在畫面上顯示錯誤
- Worker 會攔截所有 Manifold/CrossSection 物件，生成結束後統一釋放 WASM 記憶體
- 文字：opentype.js 取字型輪廓，曲線以 0.02 mm 誤差展開成多邊形，用 NonZero 規則轉成 `CrossSection`（筆畫重疊會合併、口字的洞會保留）。內建 Noto Sans TC 粗體（約 5.8 MB），只有宣告 `fonts` 的模板才會載入
- 3MF：每個 part 一個 mesh 物件，顏色寫在 `basematerials`；`object` 相同的 part 用 `<components>` 組成一個物件

## 資料模型

不用資料庫，全部是可以進 git 的檔案。

| 實體 | 位置 | 主要欄位 |
| --- | --- | --- |
| Template | `templates/<id>/index.ts` | id、name、params、validate、build |
| Preset | `templates/<id>/presets/<name>.json` | name、values、note、updatedAt |
| Printer | `config/printers.json` | id、name、bed [x, y, z]（mm） |
| Material | `config/materials.json` | name、density（g/cm³）、minWall（mm） |

| Thumbnail | `templates/<id>/thumbnail.png` | 512×512 PNG，從預覽畫面中央裁切 |

瀏覽器的 localStorage 只用來記住上次的參數、上次用的 preset 和選的印表機。

API（Next.js Route Handler，只讀寫上述檔案；模板 id 一律比對 registry，不直接拼路徑）：

| 方法 | 路徑 | 用途 |
| --- | --- | --- |
| GET | `/api/templates/:id/presets` | 列出 preset |
| POST | `/api/templates/:id/presets` | 儲存 `{ name, values, overwrite? }`；同名且沒有 overwrite 時回 409 |
| DELETE | `/api/templates/:id/presets/:name` | 刪除 |
| GET / PUT | `/api/templates/:id/thumbnail` | 讀取／上傳縮圖（只接受 PNG，上限 2 MB） |

Preset 名稱就是檔名：最多 60 字，不能有 `\ / : * ? " < > | %`，不能是 Windows 保留名稱。`/t/<id>?preset=<名稱>` 可以直接開啟某個 preset。

## 列印估算（第 2 階段）

不做報價，只估材料用量；精確的時間和克數以切片軟體為準。

克數 ≈ ρ × (V外殼 + (V − V外殼) × 填充率)

- V：模型體積（cm³），由 Manifold 算出
- V外殼 ≈ 表面積 × 壁厚（壁層數 × 線寬）
- ρ：材料密度，例如 PLA 約 1.24 g/cm³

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
| 6 | 第 2 階段：可列印性檢查、材料估算、批次匯出 | 未開始 |

## 風險

| 風險 | 影響 | 對策 |
| --- | --- | --- |
| Manifold 沒有圓角/倒角 | 外觀較硬 | 用 2D offset（Round）、hull 近似；真的需要再導入 OCCT |
| 中文字型檔很大（數 MB） | 第一次載入慢 | 用到文字才載入，或改用子集字型 |
| 複雜模型重算超過 1 秒 | 拖滑桿不順 | 拖動時降低解析度，放開再算全精度；用參數 hash 快取 |
| 印出尺寸與模型不符 | 孔位套不進 | 模板加 `tolerance` 參數（預設 0.2 mm） |
