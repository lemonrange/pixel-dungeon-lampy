# UI 佈局筆記（v1.3.6 戰鬥畫面排版整修）

> 本檔只記 UI 結構與 DOM 契約。戰鬥數值／回合流程在 `js/battle-flow.js`、`js/battle.js`（AI 2），
> 動到那些檔案時請不要改動下面列出的 ID 與 class。

## 一、右側垂直面板 `#battle-side`（全畫面唯一一條）

`index.html` 內的節點順序（由 `index.html` 的 `#battle-side` 往下）：

| 順序 | 節點 | 說明 |
|---|---|---|
| 1 | `#log-btn` | 戰報開合鈕，`width: 100%`，與下方卡片同寬同面板語彙 |
| 2 | `#log-wrap`（預設 `class="collapsed"`） | 展開時在面板內往下推，**不覆蓋**卡片；`id="log-wrap" class="collapsed"` 這段字串不可改（靜態測試直接比對原文） |
| 3 | `#side-trait-card` | 怪物特性卡（內含 3×3 陣型縮圖＋特性文字） |
| 4 | `#side-relic-card` | 聖物欄 |

面板幾何：`right: 6px; top: 0; width: 248px; gap: 6px`（x 範圍 746–994）。
4×4 棋盤 `.board-stage` 寬 288px 置中（x 356–644），兩者不重疊。

## 二、怪物特性卡內部（全畫面唯一的特性文字）

```html
<div class="side-card" id="side-trait-card">
  <p class="side-title">👹 怪物特性</p>
  <div class="side-trait-flex">                      <!-- flex：左縮圖、右文字 -->
    <div id="monster-strip"></div>                   <!-- 怪物 3×3 陣型縮圖 -->
    <p class="monster-trait" id="monster-trait"></p> <!-- 特性文字（唯一一處） -->
  </div>
</div>
```

- `#monster-trait`：**唯一**的特性文字節點，由 `renderMonsterInfo()` 寫入 `MONSTER_TYPES[type].desc`
  （雙特性時以「／」串接）。舞台紫框底部那條長框與舊 `#side-trait-body` 都已移除。
- `#monster-strip`：由 `renderMonsterStrip()` 寫入三塊——
  `.ms-ava`（頭像）、`.ms-board`／`.mmini`（3×3 陣型）、`.ms-name`（怪物名）。
  **不再輸出特性文字**（舊 `.ms-info`、`.ms-trait` 已刪）；兩個鏡頭都顯示（不再只限 `view-play`）。
- 已刪除的節點／樣式：`#side-trait-body`、`.side-trait-row`、舞台內的 `.stage-enemy .monster-trait`
  （該規則在 CSS 裡原本有兩份，兩份都移除了）。

## 三、手牌區

- `#hand`：`width: fit-content` ＋ `margin: 0 auto`，依張數收框並水平置中；`max-width: 752px`。
- `#hand-blue`（上行數字卡）／`#hand-red`（下行機制卡＋詛咒卡）：
  `flex-wrap: nowrap`（絕不換行）、`overflow-x: auto`、`scrollbar-width: none`、
  `::-webkit-scrollbar { display: none }`（原生捲軸全隱藏）。
- 卡寬由 `fitHandRow()` 寫入 `--cw`：上限 60px、下限 44px；`< 60px` 時行上加 `.crowded`
  （數字字級 15px、卡片名 7px、徽章 7px）。
- 機制卡徽章 `.mech-badge`：文字由 `mechBadgeText()` 產生（例：`×2`、`+3`、`盾60%`）。
  數字卡仍走原本的家族邊框（`diceHintParts()` 的 `fam-*` class）。

## 四、垂直間距（1000×596 戰鬥畫布內）

| 位置 | 值 | 備註 |
|---|---|---|
| `h1` | `margin: 0 0 4px` | 原 `2px 0 8px`，頂部標題列收緊 |
| `#hud` | `margin-bottom: 6px` | 原 8px |
| `.view-play .board-stage` | `top: 112px` | 原 132px；縮圖條移入側欄後棋盤上移 |
| `.play-tray` | `bottom: 16px` | 手牌區與「🎒 道具」按鈕離畫布底邊 16px |
| `.damage-panel` | `left: 10px`（原 `right: 10px`） | 原本會壓進右側面板（x 746–994）；改掛怪物左側仍貼著怪物 |

底部安全邊距換算：`fitScale()` 以 `min((innerWidth-16)/appW, (innerHeight-16)/appH, 1.6×字級)` 等比縮放，
`transform-origin: top center`，高度受限時視窗本身還留有約 16px 餘裕，
再加上畫布內的 16px（乘上縮放比）→ 實際離視窗底邊 **≥ 16px**，不會切邊。

## 五、字體大小（選項 → 字體大小）

- **單一來源**：`js/options.js` 只把偏好寫成 `<html data-font-size="sm|md|lg">`（外加 `fitScale()` 的放大上限
  `FONT_SCALE_FACTORS` = 1 / 1.25 / 1.5）。實際的文字比例 `--font-scale`（1 / 1.08 / 1.16）
  **只在 `css/style.css` 定義**（`:root` 預設 + `html[data-font-size="…"]` 屬性表），JS 不再自己算一份，
  改數值只要改 CSS。
- 消費方式：`font-size: calc(<原字級>px * var(--font-scale, 1))`，掛在
  `html[data-font-size] <選擇器>` 上，只針對「文字密集且有換行空間」的面板：
  右側欄（`.side-title` / `.monster-trait` / `.relic-row` / `.ms-name`）、日誌（`.log-title` / `#log`）、
  選項面板、`.hint`、戰後商店、卡牌彈窗、`#hud`、`.dmg-label`、`.guide-text` 等。
- **刻意不放大**：4×4 棋盤數字、手牌卡寬、地圖節點——固定方格一放大就會撐破版面；
  手牌卡名與 `.mech-badge` 走 `clamp()`（最多 +1~2px）。
- 持久化：`setOption("fontScale", …)` → `saveOptions()` 寫 `localStorage["pixel-dungeon-options"]`；
  開機 `main.js` 呼叫 `loadOptions()` → `applyFontScale()` 立刻把屬性補回 `<html>`，
  所以重新整理或切換戰鬥／商店都不會重置。
- 數字字體（`data-numeral`）：`:root` 預設 `classic` 堆疊與原本完全相同；
  `html[data-numeral="carved"]` 將 Lamp Carved 放在原字體前，`@font-face` 的
  `unicode-range: U+0025, U+002B-003A, U+00D7, U+2212` 只涵蓋 0–9 與 `+ − × / % . , :`，
  不含 CJK，因此中文、英文仍由原本字體呈現。`setOption("numeral", …)` 只切 CSS 屬性，
  不重繪戰鬥；預設為 `classic`，未含新欄位的舊存檔也沿用預設。
- 刻意不切換的終端機裝飾讀數：`.cell.aura-danger::after`、`.core-boss-warning span`、
  `.tx-crt-label`、`.abyss-memory-seal`、`.abyss-terminal-box` 維持各自的 `monospace`。

## 六、大字模式（lg = 1.16）實測結果

以 headless Edge（1000×700，`data-font-size="lg"`）量 `scrollWidth vs clientWidth`：

| 容器 | 結果 |
|---|---|
| `#battle-side`（戰報鈕＋兩張卡片） | 修正後 `overflowX = 0`，三塊右緣同為 x=981 |
| `#log-btn` | 原本 `<button>` UA `margin: 4px` 讓它凸出 4px，已 `margin: 0` |
| `.monster-trait`（特性文字） | 無溢出，長句在卡內換行（3 行） |
| `#log` | `overflowX = 0`；`overflowY` 為日誌本身的滾動，屬預期 |
| 手牌（60px 正常／44px `.crowded`） | 卡名與 `.mech-badge` 皆無溢出（`scrollWidth == clientWidth`） |
| 選項面板／戰後商店 | 按鈕自動換行、卡包標籤折行，無重疊 |

## 七、給 AI 2／AI 3 的串接點

- 想更新怪物資訊（換怪、加第二特性、怪物陣型變動）→ 只需改 `battle.*` 狀態後呼叫：
  - `renderMonsterInfo()`：更新 `#monster-name`、`#monster-avatar`、`#monster-trait`
  - `renderMonsterStrip()`：更新 `#monster-strip`（頭像＋3×3＋名稱）
  兩者都已在 `renderBattle()` 內自動執行，**不要**另外新增特性文字節點。
- 想更新聖物欄 → `renderBattleSide()`（現在只負責 `#side-relic-body`）。
- 日誌：`log()` append 到 `#log`（位於側欄內），開合狀態只有 `open` / `collapsed` 兩個 class，
  由 `#log-btn`（`main.js` 綁定）與 `screens.js` 的 `ping` 提示控制。
- 若要再加一條新的側欄區塊，請直接放進 `#battle-side` 並沿用 `.side-card` / `.side-title`，
  寬度會自動等於 248px，不需要另外寫定位。

## 八、戰後商店卡包標籤與配方一覽綠框（v1.3.7）

### 8.1 卡包標籤
- 文案放在 `POST_PACKS[].tag`（`js/screens.js`），`renderPostPacks()` 會多輸出一個 `<div class="pack-tag">`；
  沒有 `tag` 的卡包不會多出空節點。
- **價格只有一個來源**：`POST_PACKS[].price`。畫面（`🪙 ${p.price}`）、扣款、買不起的灰階判斷全部讀同一個值，
  改價格只改這裡；`test` 也不再寫死數字（用 `POST_PACKS[2].price` 反推）。
- 秘術卡包現值：`price: 25`、`tag: "含回復／護盾／追加傷稀有綠卡"`。
- 英文模式：`js/lang-en.js` 的 `packs.green.tag` 對應，`js/i18n.js` 的 `_takeSnap` / `localizeData`
  已納入 `tag`（缺少時自動沿用中文，不會變成 undefined）。

### 8.2 配方一覽綠框
- 判定程式：`recipeIsGreen(r)`（`js/screens.js`）＝ `r.out.type === "mech"` 且 `r.out.mech` 屬於 `GREEN_MECHS`。
  **資料驅動**：之後再加綠卡配方，圖鑑會自動列出並標綠，不用改 UI。
- 樣式：`.recipe-modal .rm-line.green`（綠框＋綠底）、`.recipe-modal .rm-legend`（圖例）；
  綠卡配方排序時排在最後（穩定排序，其餘配方順序不變），文字前綴 `🌿`。
- 目前列出 3 組：翡翠藤蔓（增幅＋生命之泉）、荊棘之心（狂暴＋聖光祭壇）、幸運草（連鎖＋增幅）。

### 8.3 大字模式量測（lg = 1.16）
| 元件 | 結果 |
|---|---|
| `.pack`（寬 138px） | 無溢出 |
| `.pack-tag`（寬 120px，文字換 2 行） | `scrollWidth == clientWidth`、`scrollHeight == clientHeight` |
| `.rm-legend` / `.rm-line` / `.rm-line.green` | 皆無溢出，綠框線不壓字 |
| 新元件字級 | `html[data-font-size] .pack-tag` / `.recipe-modal .rm-line` / `.rm-legend` 已接上 `var(--font-scale)` |

## 九、對應測試

`test/run-tests.js` 末端的靜態檢查（v1.3.6 區塊）覆蓋本檔的不變量：
舞台長框已移除、戰報鈕與卡片同屬 `#battle-side`、`#log-btn` 為 `width: 100%`、
`.play-tray` 底部 16px、手牌 `flex-wrap: nowrap` ＋ `.crowded` 徽章縮小、
`html[data-font-size]` 各段字級規則存在。
運行期測試（第 22 區塊）另外驗：`applyFontScale()` 會把 `data-font-size` 寫到 `<html>`、
設定寫進 `localStorage`、`loadOptions()` 重新載入後沿用並立刻套用、JS 不再自行定義 `--font-scale` 數值。


## 十、結算鎖與棋盤 DOM 契約（v1.4.3，AI 1）

### `.is-resolving`（可看不可動）
- `battle-flow.js` 的 `setResolving(on)` 在 `battle.animating = true` 同步開啟、`releaseSettlementLock()` 解除；`battle.js startBattle()` 防禦性關閉。
- CSS：`#battle-view.is-resolving { pointer-events: none; }`；例外 `#board-catcher`、`#eye-btn` 維持 `pointer-events: auto`（結算中仍可切鏡頭偷看，但不會動到盤面資料）；`.board-stage` 加 `opacity: .8` 微暗提示。
- 結算期間不得再掛新的互動入口到 `#battle-view` 底下；若未來新增結算中可用的按鈕，比照 `#eye-btn` 加例外選擇器。

### 棋盤渲染：全量與局部雙路徑
- `battle-ui.js buildBoardCell(r, c, effByCell, displayMode)` 是單一格子的唯一建構函式——`renderBattle()`（全量）與 `renderBoardCellsAt(cells)`（局部）共用，兩者畫出來的格必須一致；改格子樣式只改這裡。
- `renderBoardCellsAt(cells)`：吃 `Set<"r,c">` 或 `[{r,c}]`，只重建傳入座標（先 `removeChild`＋`insertBefore` 保序；測試假 DOM 走陣列原位替換），並把舊格上未播完的 `glow/pop/bounce/merge-pulse` 動畫 class 搬到新格。
- `battle-flow.js tryFieldMerge()` 結尾禁止呼叫 `renderBattle()`——熔合發生在結算動畫途中，全量重建會銷毀其他格正在播放的動畫節點（閃爍主因）。現改為收集「材料佔格∪產物佔格∪八鄰域」交給 `renderBoardCellsAt()`。
- `#board` 的子節點順序契約不變：前 16 個 children 恆為格子（`cellEl(r,c)` 依賴此順序）；fx 元素（`fx-wave`／`fx-beam-*`）只能 append 到尾部。

### 特效清場 `fx.js clearBattleFx()`
- 移除暫態節點：`energy-orb / blood-orb / orb-num / float-num / hit-spark / death-px / drag-ghost / fx-wave / fx-beam-v / fx-beam-h / fx-impact / fx-flash / fx-lightning / fx-merge-ring / confetti / fx-px-wipe / fx-px-sq / round-banner`（宿主：`body`、`#battle-view`、`#board`、`#monster-avatar`、`#player-avatar`）。
- `#chain-counter` 為常駐節點只收折不刪除；頭像的 `hit-react`／`num-affected`、`#battle-view.hitstop` 一併摘除。
- 呼叫時機：`releaseSettlementLock()`（回合結束）、`battleVictory()`、`endRun()`、以及 `setBattleView("play")` 且 `!battle.animating`（結算中偷看不誤殺飛行中的光球）。

### 對應測試
`test/run-tests.js` 21e 區塊：鎖 class 開關、遠格哨兵 DOM 在熔合後存活（同一節點＋`data-qa` 保留）、產物格重建為綠色機制卡、16 格恆定；靜態檢查覆蓋 CSS 三條鎖規則、`setResolving` 掛點、`clearBattleFx` 存在、`tryFieldMerge` 不再含全量 `renderBattle()` 呼叫。
