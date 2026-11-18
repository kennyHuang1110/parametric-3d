# 參數化 3D 建模工具

自用的網頁版參數化建模工具：用 TypeScript 寫模板，調滑桿即時預覽，匯出 STL 送進切片軟體。

規格與架構見 [docs/SPEC.md](docs/SPEC.md)。

## 執行

需要 Node.js 20 以上。

```bash
npm install      # 會自動把 manifold-3d 的 WASM 複製到 public/vendor/
npm run dev      # http://localhost:3000
```

其他指令：

| 指令 | 用途 |
| --- | --- |
| `npm run build` | 正式版建置 |
| `npm start` | 執行正式版 |
| `npm run typecheck` | TypeScript 型別檢查 |

## 新增模板

1. 建立 `templates/<id>/index.ts`，用 `defineTemplate` 定義 `params` 與 `build`（可參考 `templates/storage-box`）。
2. 在 `templates/index.ts` 的 `templates` 陣列加上它。

`build` 收到 `{ v, M }`：`v` 是參數值，`M` 是 manifold-3d（`M.Manifold`、`M.CrossSection`）。回傳 `{ parts: [{ name, color, solid }] }`。

注意事項：

- 不需要呼叫 `.delete()`，worker 會在每次生成後統一釋放 WASM 物件。
- 單位一律是 mm，Z 軸朝上；輸出會自動置中並貼齊印床。
- `extrude` 的 `scaleTop` 要傳 `[x, y]`。manifold-3d 3.5 傳單一數字會變成 `[n, 0]`。

## 目錄

```text
app/                 頁面（模板庫、編輯器）
components/          Editor、ParamPanel、Viewer（Three.js）
lib/template.ts      模板與參數型別
lib/geometry.worker.ts  在 Web Worker 執行模板、產生 mesh
lib/export/stl.ts    二進位 STL 匯出
templates/           參數化模板
config/printers.json 印表機成型尺寸
docs/                規格文件
```
