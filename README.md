# 參數化 3D 建模工具

自用的網頁版參數化建模工具：用 TypeScript 寫模板，調滑桿即時預覽，匯出 STL 送進切片軟體。

規格與架構見 [docs/SPEC.md](docs/SPEC.md)；匯出後怎麼切片、送到印表機見 [docs/PRINTING.md](docs/PRINTING.md)。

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

## Preset 與縮圖

- 編輯器左上角可以選 preset、另存、更新、刪除。檔案存在 `templates/<id>/presets/<名稱>.json`，可以直接進 git 或手動編輯
- `/t/<id>?preset=<名稱>` 會直接開啟該 preset；模板庫卡片下方也有 preset 連結
- 模板第一次開啟時會自動擷取縮圖；想換角度就調好視角，按「設為模板縮圖」

## 用圖片建模

- **浮雕燈片**：上傳照片，越暗越厚，背光就看得到照片。可加外框、捲成弧形（弧形會直立列印）
- **圖片輪廓擠出**：上傳 Logo、剪影或線稿（深色或不透明的部分是實體），做成鑰匙圈（兩色）、立體圖形或餅乾模
- 圖片上傳後會轉灰階、長邊縮到 600 px，存成參數值，所以 preset 也會一起存圖片。也可以直接拖曳圖片到預覽框
- 沒上傳時使用內建範例圖；批次匯出的 CSV 不能設定圖片，會沿用編輯器目前的圖片

## 匯入模型

- 「匯入模型整理」模板：匯入 STL、OBJ、GLB（例如圖片轉 3D 服務的結果），自動修復成封閉實體，再轉正、縮放、切平底部，可加底座、文字和吊環
- 檔案只存在這個瀏覽器（IndexedDB），不會上傳；換瀏覽器要重新選檔

## 自由設計

模板庫上方的「自由設計」（`/studio`）可以自己組合形狀，像 CAD 的時間軸一樣由上往下套用：

- 新增方塊（可圓角）、圓柱、圓錐、球、圓環、文字、匯入模型，或把任何模板當成一個零件
- 草圖：自己畫輪廓（每個角可以設圓角，內圈會變成洞），再擠出（可往內、加斜度、扭轉）或繞軸旋轉成杯子、花瓶這類回轉體
- 尺寸標註：草圖上點邊長的數字，輸入長度就會鎖定（🔒）。之後拖曳點或改其他尺寸時，鎖定的長度和原本水平／垂直的邊都會保持；按住 Alt 拖曳可以不受限制。點「R…」可以直接輸入圓角
- 限制條件：草圖編輯器右側「加限制條件」可以設水平、垂直、平行、互相垂直、等長、角度、水平／垂直距離和兩點距離（點原點也可以，例如把圓洞定在離外框角 5 mm 的地方）；選取一個點後點旁邊的 ∠ 數字也能直接鎖角度。全部列在「尺寸與限制」裡，可以改數值或解除
- 用圓心定位、對稱：用距離或對稱工具時，每個輪廓中間會出現黃色「＋」（輪廓中心，圓就是圓心），可以直接點它。「左右對稱」「上下對稱」讓兩個點或兩個洞對軸鏡像；同一個點點兩次就把它放到軸上，例如點外框中心兩次讓整個外框置中
- 對邊對稱、點到邊、相切：「對邊對稱」先點一條邊當鏡射線（斜的也可以），再點兩個點或中心；同一點點兩次就把它放到那條線上。「點到邊」鎖定點到一條邊（延伸成直線）的距離。「相切」先點一個圓，再點一條邊或另一個圓：圓會貼著邊，或兩個圓剛好碰在一起（一個在另一個裡面就是內切）
- 圓弧：「圓弧」工具點一條邊就變成向外凸的圓弧，再點一次變回直線；拖曳弧中間的菱形調整彎度（等於用三點畫圓弧），點「R…」直接輸入半徑。在圓弧上點一下會在弧上加點
- 鏡射：「鏡射 ⇆／⇅」把目前的輪廓對 Y／X 軸鏡射；只畫一半、兩端點都在軸上的話，會直接補成一個完整的輪廓。「對邊鏡射」對任一條邊鏡射出一份。鏡射後兩邊用對稱限制綁著，改一邊另一邊跟著動
- 完全定義：「尺寸與限制」上方會顯示還有幾個自由度；所有點都被尺寸和限制固定時顯示「✓ 完全定義」，已固定的點是綠色、還能動的是藍色
- 在面上畫草圖：按「在面上畫草圖」再點模型上的面，草圖就貼在那個面上，編輯器會用虛線畫出那個面的輪廓讓點吸附；選「挖掉」＋「往內」就是挖槽
- 每個物件可以「加上」、「挖掉」或「只留交集」；挖掉和交集只影響排在它前面的物件，在預覽中以半透明紅色／藍色顯示
- 在預覽中點選物件，用控制器拖曳移動、旋轉、縮放（W／E／R 切換，可對齊 1 mm／15°），或在側欄輸入精確數值
- 鏡像、直線陣列、環形陣列；放到床上、複製（Ctrl+D）、刪除（Delete）、復原／重做（Ctrl+Z／Ctrl+Y）
- 專案自動存在瀏覽器裡，也可以存成 `.p3d.json` 檔帶到別台電腦；匯出 STL／3MF 時每個「加上」的物件是一個有自己顏色的部件

## 列印檢查與批次匯出

- 側欄「列印檢查」會標出懸空（預設超過 45°）和薄壁（預設低於 0.8 mm），勾選後在預覽上用橘色／紅色標示
- 「材料估算」依材料密度、牆數、線寬、填充率估克數和線材長度，設定在「列印設定」裡調整
- 「批次匯出…」貼上或開啟 CSV（第一列是參數名稱，`name` 欄是檔名），一次產生多個 STL/3MF 並打包成 ZIP。先按「下載範本 CSV」拿到目前參數和所有 preset 當起點

## 新增模板

1. 建立 `templates/<id>/index.ts`，用 `defineTemplate` 定義 `params` 與 `build`（可參考 `templates/storage-box`）。
2. 在 `templates/index.ts` 的 `templates` 陣列加上它。

`build` 收到 `{ v, M, text }`：

- `v`：參數值
- `M`：manifold-3d（`M.Manifold`、`M.CrossSection`）
- `text(str, { size, spacing?, align? })`：回傳文字輪廓的 `CrossSection`（單位 mm，垂直置中），`.extrude(h)` 就是立體字。模板要宣告 `fonts: ['noto-sans-tc-bold']`，可參考 `templates/name-tag`。
- `images`：已上傳的 `p.image` 參數解碼後的灰階圖（`{ width, height, gray, alpha }`）。搭配 `lib/image.ts` 的 `inkField`、`sampleField`（取樣）、`traceContours`（描輪廓），可參考 `templates/lithophane` 與 `templates/image-outline`。

回傳 `{ parts: [{ name, color, object?, solid }] }`。`object` 相同的零件在 3MF 中會合成一個多零件物件（例如底板與文字），方便在切片軟體分別指定線材；沒填就是各自獨立的物件。

參數型別：`p.number`、`p.integer`、`p.boolean`、`p.select`、`p.text`、`p.color`、`p.image`。

注意事項：

- 不需要呼叫 `.delete()`，worker 會在每次生成後統一釋放 WASM 物件。
- 單位一律是 mm，Z 軸朝上；輸出會自動置中並貼齊印床。
- `extrude` 的 `scaleTop` 要傳 `[x, y]`。manifold-3d 3.5 傳單一數字會變成 `[n, 0]`。

## 目錄

```text
app/                 頁面（模板庫、編輯器、自由設計）
components/          Editor、ParamPanel、Viewer（Three.js）
components/studio/   自由設計的頁面、預覽（控制器）、草圖編輯器
lib/studio/          自由設計的資料模型、場景計算、草圖幾何、復原歷史
lib/mesh-*.ts        模型檔讀取（STL／OBJ／GLB）、修復、瀏覽器儲存
lib/template.ts      模板與參數型別
lib/geometry.worker.ts  在 Web Worker 執行模板、產生 mesh
lib/text.ts          字型輪廓 → CrossSection
lib/image.ts         灰階圖取樣、marching squares 描輪廓、範例圖
lib/export/          STL、3MF（多色）匯出
templates/           參數化模板
config/printers.json 印表機成型尺寸
config/materials.json 材料密度（估算克數用）
lib/analysis.ts      懸空、薄壁檢查（BVH 射線）
lib/batch.ts         CSV 批次匯出解析
public/fonts/        Noto Sans TC 粗體（SIL OFL 1.1，授權見 OFL-LICENSE.txt）
docs/                規格文件
```
