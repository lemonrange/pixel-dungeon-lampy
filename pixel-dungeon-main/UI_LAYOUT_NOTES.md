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
| 5 | `#damage-panel` | DAMAGE 總傷害框（v1.5.3 從怪物血條下方搬來）；預設 `display: none`，僅 `#battle-view.is-resolving`（確認攻擊結算期間）顯示，排在側欄最底所以現身時不推擠其他卡片 |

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
- v1.5.1 敵我共用 5×5 棋盤：**`#monster-strip`（迷你 3×3 縮圖）與 `renderMonsterStrip()` 已整組刪除**——
  怪物直接以敵方棋子（`owner: "enemy"`）站上主棋盤，渲染掛鉤見 `ENEMY_BOARD_UI_HOOKS.md`；
  特性卡內部只剩 `#monster-trait` 一個文字節點。
- 已刪除的節點／樣式：`#side-trait-body`、`.side-trait-row`、`#monster-strip`、`.ms-*`、`.mmini`、
  舞台內的 `.stage-enemy .monster-trait`（該規則在 CSS 裡原本有兩份，兩份都移除了）。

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
| `.play-tray` | `bottom: 16px` | 手牌區離畫布底邊 16px（v1.4.6 起右側已無 🎒 道具鈕） |
| `#battle-fusion-hints` | `margin-left: 28px`（靜態排版，跟著 `.bv-player` 的 flex column ＋ `gap:10px` 排在資訊條下方） | 不再用絕對座標；大字模式資訊條長高時面板自動往下推。左緣 34 避開行動值條與 `50` 標籤、右界 306 不壓棋盤（356 起） |
| `.damage-panel` | v1.5.3 起不再自己定位 | 已搬進 `#battle-side`（聖物卡下方，寬度由 flex 撐成 248），`position: static`；顯示時機見第十四節 |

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
- CSS：`#battle-view.is-resolving { pointer-events: none; }`；例外 `#board-catcher` 維持 `pointer-events: auto`（結算中仍可切鏡頭偷看，但不會動到盤面資料）；`.board-stage` 加 `opacity: .8` 微暗提示。（v1.5.1：`#eye-btn` 已隨一鏡到底移除）
- 結算期間不得再掛新的互動入口到 `#battle-view` 底下；若未來新增結算中可用的按鈕，比照 `#eye-btn` 加例外選擇器。

### 棋盤渲染：全量與局部雙路徑
- `battle-ui.js buildBoardCell(r, c, effByCell, displayMode)` 是單一格子的唯一建構函式——`renderBattle()`（全量）與 `renderBoardCellsAt(cells)`（局部）共用，兩者畫出來的格必須一致；改格子樣式只改這裡。
- `renderBoardCellsAt(cells)`：吃 `Set<"r,c">` 或 `[{r,c}]`，只重建傳入座標（先 `removeChild`＋`insertBefore` 保序；測試假 DOM 走陣列原位替換），並把舊格上未播完的 `glow/pop/bounce/merge-pulse` 動畫 class 搬到新格。
- `battle-flow.js tryFieldMerge()` 結尾禁止呼叫 `renderBattle()`——熔合發生在結算動畫途中，全量重建會銷毀其他格正在播放的動畫節點（閃爍主因）。現改為收集「材料佔格∪產物佔格∪八鄰域」交給 `renderBoardCellsAt()`。
- `#board` 的子節點順序契約不變：前 16 個 children 恆為格子（`cellEl(r,c)` 依賴此順序）；fx 元素（`fx-wave`／`fx-beam-*`）只能 append 到尾部。

### 特效清場 `fx.js clearBattleFx()`
- 移除暫態節點：`energy-orb / blood-orb / orb-num / float-num / hit-spark / death-px / drag-ghost / fx-wave / fx-beam-v / fx-beam-h / fx-impact / fx-flash / fx-lightning / fx-merge-ring / confetti / fx-px-wipe / fx-px-sq / round-banner`（宿主：`body`、`#battle-view`、`#board`、`#monster-avatar`、`#player-avatar`）。
- `#chain-counter` 為常駐節點只收折不刪除；頭像的 `hit-react`／`num-affected`、`#battle-view.hitstop` 一併摘除。
- v1.4.8 戰地熔合產物落點標記：`.cell.fuse-land`（金框脈動，多格產物每個佔格都掛）＋錨點格內的 `.fuse-land-tag`「新」徽章——由 `playOneFieldMergeFx()` 加上，**整段結算期間持續顯示**，`clearBattleFx()` 負責收掉（class 摘除＋徽章節點刪除）。
- 呼叫時機：`releaseSettlementLock()`（回合結束）、`battleVictory()`、`endRun()`、以及 `setBattleView("play")` 且 `!battle.animating`（結算中偷看不誤殺飛行中的光球）。

### 對應測試
`test/run-tests.js` 21e 區塊：鎖 class 開關、遠格哨兵 DOM 在熔合後存活（同一節點＋`data-qa` 保留）、產物格重建為綠色機制卡、16 格恆定；靜態檢查覆蓋 CSS 三條鎖規則、`setResolving` 掛點、`clearBattleFx` 存在、`tryFieldMerge` 不再含全量 `renderBattle()` 呼叫。

## 十一、物品卡進手牌／棋盤（v1.4.6，物品欄移除）

### 移除的 DOM 與其替代
| 舊 | 新 |
|---|---|
| `#item-drawer-btn`（🎒 道具鈕） | 無（HTML／CSS／`main.js` 監聽器全部刪除） |
| `#items`（道具抽屜與空狀態 `.items-empty`） | 無；物品卡直接抽到手牌紅排 |
| `.card.item.used-out` | 無「用完」樣式——物品卡結算後直接從場上／牌組消失，不需要灰掉狀態 |

- 手牌：白色物品卡（`card.type === "func"`）與機制卡、詛咒卡同住 `#hand-red`，渲染走 `battle-ui.js renderBattle()` 的 `func` 分支（`.card.func`），因此 `fitHandRow()` 的等比縮放／無捲軸規則自動套用，不需另寫。
- 棋盤：物品卡是 1×1，`placeCardAt()`／`buildBoardCell()` 不需要特例；能相鄰融合（func+func、mech+func 配方）。

### 結算順序（`battle-flow.js`）
1. `tryFieldMerge()`（戰地熔合）
2. `applyBoardItems("pre")`：`ITEM_PRE_FUNCS` = pierce / expose / haste / reroll / warp / orbital_beacon / alchemy / alchemy_compass / midas_touch / time_rewind
3. `calculateDamage()` → 不屈共鳴 → `applyBoardItems("post")`（heal / life_drain / block / absolute_counter / lifesteal）→ `relicsOnDamagePhase`
4. 回合結束：棋盤卡（去重）進棄牌堆；**物品卡不進棄牌堆**——`applyBoardItems` 觸發當下標 `consumed`（只代表「這一回合用完了」），下一回合由 `refreshItemHand()` 重新發回手上；牌組裡的定義不會被移除（只有被戰地熔合當材料才會永久消失）
5. 戰地熔合（v1.4.6 起）：**盤面上每一組相鄰配方都會合成**，產物若又能跟鄰卡熔合會繼續合到盤面沒有配方為止（上限 16 次防呆）；`battle.pendingMergeFx` 可能是單筆物件或多筆陣列，`playFieldMergeFx()` 會逐組播演出

### 給前端（AI 1／AI 3）的串接點
- `boardItemCards()`：回傳棋盤上不重複的 `func` 卡（依物件 identity）。
- `boardItemPierceMult()`：棋盤上最高狙擊倍率（1.5 + 0.2×★）；`boardItemHas(func)`：棋盤上是否已擺該物品卡。
- `previewDamage()`（`battle-ui.js`）已改用它倆，所以物品卡「還沒按確認攻擊」時，DAMAGE 預估就會反映 ×1.5／+30% 易傷，與實際結算同值。
- 浮動徽章：`floatBoardBadge(item.anchor.r, item.anchor.c, text, kind)`，文字例：`×1.5`、`🔻+30%`、`💊+15`、`🌬️×2`。
- `battle.roundItemDouble`（疾風）：本回合所有物品卡的數值效果結算兩次；`applyBoardItems("pre")` 進場時先掃到疾風就點亮旗標，所以同一波的其他物品卡與疾風自己（抽 4 張）都吃到雙倍。`startBattle()` 與回合結束都會歸 `false`。
- 物品卡每回合都拿得到（獨立於抽牌）：`refreshItemHand()`（`js/battle.js`）在 `startBattle()` 與每回合轉場時，把 `run.deck` 裡所有 `type === "func"` 的卡複製一份塞進手牌（uid 沿用牌組定義，方便熔合時比對）；`drawPile` 只放非 func 卡，所以物品卡不吃 6 張抽牌名額。`applyBoardItems()` 觸發當下設 `item.consumed = true`（只代表這回合用掉），回合結束清盤時 func 卡不進棄牌堆；下一回合重新發回。UI 不需要「已用完」樣式。

### 對應測試
`test/run-tests.js` 4d（棋盤物品卡各效果）、21b（狙擊／破防／疾風／治療）、21b2（物品卡入手牌與棋盤、行動值無上限、護盾跨戰鬥、不屈共鳴固定門檻 15／8）、21b3（物品卡每回合重新入手＋戰地熔合全盤實現）、19 教學（物品卡放棋盤步驟）。

## 十二、左側可用融合提示面板（v1.4.7 全面配對，AI 2）

容器不變：`#battle-fusion-hints` ＋ `.fh-list#fusion-hint-list` ＋ `#fusion-hint-empty`（index.html 已就位）。
本節只更新**掃描語意**，給 AI 1／AI 3 串接時參考：

- 掃描池＝`battle.hand` ＋ 棋盤去重卡（`fusionHintEntries()`，battle-ui.js）。物品卡 v1.4.6 起住手牌／棋盤，跨界配方材料自動在池內，**不需要**另掃道具欄。
- 條目結構：`{ a, aRef, b, bRef, product, cost, affordable, auto }`；`aRef/bRef`＝`{src:"hand",index}` 或 `{src:"board",r,c}`（多格卡用錨點格），滑過發光聯動沿用 `highlightFuseHint()`。
- `auto`＝兩張材料都已在棋盤且佔格十字相鄰（用佔格兩兩比對，多格卡身體格相鄰也算）→ 確認攻擊時一定熔合，列最前面（stable sort）。
- 順序敏感配方（正反序產物不同，如 雙子＋鏡像 vs 鏡像＋雙子）**兩種順序各列一條**；同名卡 ★+1 升級照列；通用同類升星（`kind === "generic"`）不入列。
- 以「產物＋兩張材料名」簽章去重（`seen` Set）——三張同名卡只提示一組。
- 奇蹟代價**付不起也列**：`affordable: false` → `.fh-row.unaffordable`（CSS opacity .55）＋ `.fh-lack` 附註（`fuseHintLackText()`：金幣不足／行動值不足／金幣／行動值不足）。
- 刷新時機：`renderBattle()` 尾端（放牌／收牌／換位／抽牌後的既有路徑全覆蓋）、`setBattleView("play")`、以及 `tryFieldMerge()` 結尾（只動 `#fusion-hint-list`，不碰 `#board`，不違反熔合途中禁全量 renderBattle 契約）。
- 結算中（`battle.phase === "SETTLING"`）或 `gameOver` → 條目清空＋灰色「暫無可用配方」；觀戰鏡頭整面板由 CSS `.view-stage #battle-fusion-hints { display: none }` 收起。


## 十二、左側可熔合提示面板（v1.4.6／v1.4.7／v1.4.8 定位修正，AI 1）

### 容器與位置（v1.4.8 起改用垂直 flex 排版，不再絕對定位）
| 節點 | 說明 |
|---|---|
| `.bv-player` | 玩家資訊欄＝`display:flex; flex-direction:column; gap:10px`。白色資訊條（`.label`）與 `#battle-fusion-hints` 是同一個 flex 容器的兩個子項，面板**一定排在資訊條下方**（間距 10px）；資訊條在大字模式長高時整塊往下推，不會反向壓到頭像或行動值數字。 |
| `#battle-fusion-hints` | 面板本體：`position:static`、`margin-left:28px`（＝白色資訊條左緣）、寬度由父層撐開（300 − 28 ＝ 272）、`max-height:340px`。左緣 34 > 行動值數字右界（約 24），完全避開 22px 行動值長條與 `50` 標籤；右界 306 < 中央棋盤左緣 356。 |
| `#fusion-hint-list`（`.fh-list`） | 配方列容器：`max-height: calc(96px * var(--font-scale, 1))`（預設約 4 列）＋ `overflow-y:auto`、`scrollbar-width:none`、`::-webkit-scrollbar { display:none }` → 內部可捲但**看不到原生捲軸**。 |
| `#fusion-hint-empty`（`.fh-empty`） | 無組合時的灰字「暫無可用配方」；有組合時加 `.hidden`。 |

- 顯示時機：只在出牌／佈陣鏡頭。CSS `.view-stage #battle-fusion-hints { display: none; }` 直接把整個面板收掉，所以觀戰、結算動畫、教學觀戰步驟都不會看到它；`renderFusionHints()` 在 `battle.phase === "SETTLING"` 時也會回空清單當第二層保險。
- 呼叫點：`renderBattle()` 尾端、`setBattleView("play")`（非結算中）各一次；放卡／移卡都走 `renderBattle()`，所以面板永遠跟盤面同步。

### 實測（Edge headless，1280×720，`data-font-size="lg"`，7 組配方）
| 量測 | 值 |
|---|---|
| 玩家資訊條 `.bv-player .label` | y 99–155（高 56） |
| `#battle-fusion-hints` | y 165–308（在資訊條下方 10px，零重疊）、x 與資訊條同為 161 |
| 行動值 `50` 標籤 | y 114–136、x 134–160 → 在面板左上方，未被遮擋 |
| 手牌提示列 `.play-tray` | y 512 起 → 面板底部 308 仍留有 204px |
| `.fh-list` | clientHeight 111 / scrollHeight 201（7 列）→ 內部捲動、無原生捲軸 |

### 一列配方的 DOM 結構
```text
.fh-row (＋ .auto 棋盤相鄰必熔合 / ＋ .unaffordable 代價付不起 / ＋ .active 點選中)
  .fh-chip.num|.mech|.func|.curse   材料 A（卡名，max-width:88px + ellipsis）
  .fh-arrow ＋
  .fh-chip ...                       材料 B
  .fh-arrow →
  .fh-out                            產物名
  .fh-land                           「📍 第R列第C行」落點徽章（auto 熔合才有；v1.4.9）
  .fh-cost                           「25G」「8 AP」代價徽章（有代價才有）
  .fh-lack                           「金幣不足／行動值不足／金幣／行動值不足」（付不起才有）
  .fh-hand-tag                       「✋ 手牌」（材料之一在手上才有）
```
- 資料來源 `fusionHintEntries()`（`js/battle-ui.js`）：掃描池＝手牌＋棋盤去重後的卡，兩兩跑 `findMerge`；只收 `recipe` 與同名 `upgrade`（通用同類升星 `generic` 不收）；棋盤十字相鄰的組合標 `auto: true` 並排最前面；正反序配方都列（順序敏感產物不同時）。
- 每筆形狀：`{ a, aRef, b, bRef, product, cost, affordable, auto }`，`aRef/bRef` 是 `{src:"board", r, c}` 或 `{src:"hand", index}`。AI 2 若要新增提示來源，只要回傳同樣形狀即可。
- 上限 `FUSE_HINT_MAX = 12` 列，其餘不渲染（避免一次算太多）。

### 高亮聯動
- 滑過（`mouseenter`）或點擊 `.fh-row` → `highlightFuseHint(entry)`：棋盤材料用 `cellEl(r,c)`、手牌材料用 `handElByIndex[index]`（`renderBattle()` 建立的手牌 DOM 索引表），加上 `.fuse-hint-glow`（金框＋`fuseHintPulse` 脈動）；`mouseleave` 或再點一次即清除。
- `.fuse-hint-glow` 只加在 `.card`／`.cell` 上，不會動到卡片資料；結算流程完全不受影響。

### 產物落點預演（v1.4.9）——確認攻擊「之前」就知道合成卡會落在哪格
- `fuseLandingPlan(entries)`（`js/battle-ui.js`）做沙盤推演：複製盤面後，照 `tryFieldMerge` 的同一套規則（配方優先、其餘掃描順序；先放主材料錨點、放不下掃第一個可放格）逐組模擬，前一組清掉的格與新產物佔格都會算進去——多組連鎖時落點也準。**純讀盤面，不動任何戰鬥狀態**；放不下回 `null`（＝ tryFieldMerge 會把產物塞進手牌）。
- v1.4.9 資料層修正：`fusionHintEntries()` 的同名簽章去重改為「auto 版優先」（`Map` 簽章表）——手牌有同名材料時，棋盤相鄰那組（一定會熔合）會原位取代手牌搭配版，否則 auto 列與 📍 落點預演會憑空消失（真實瀏覽器 QA 實測案例：手牌增幅＋盤面狂暴＋增幅）。
- `renderFusionHints()` 會把結果寫進 `entry.landing`，`auto` 列多一個徽章：`📍 第R列第C行`（放不下則 `📍 放不下→手牌`）；手牌搭配列（非 auto）不預演——位置取決於玩家放哪。
- 滑過該列時：落點不是材料格 → `.cell.fuse-land-glow` 綠框脈動；落點就是材料格（原地合成）→ 金框上疊 `.fuse-land-pin` 📍 大頭釘。兩者都由 `clearFuseHintGlow()` 在滑離／換列／重繪時收掉（`fuseHintPinEls` 陣列記錄大頭釘節點）。
- 用途：玩家看著落點決定機制卡要貼哪——「合成卡會停在這格」→ 增幅／連鎖／超新星貼著放＝最高傷害。

### 大字模式（lg = 1.16）
- 所有字級都是 `calc(px * var(--font-scale, 1))`；卡名／產物名用 `max-width` + `text-overflow: ellipsis` + `white-space: nowrap`，列本身 `flex-wrap: wrap` → 大字時自動換行，面板寬度固定 272px 不會被撐爆。
- `.fh-list` 的 `max-height` 也乘上 `--font-scale`，所以大字模式列高變高時，捲動區仍維持約 4 列的可視高度。
- 列內距 `padding: 1px 3px`、`line-height: 1.2`（`--font-scale` 同步），實測 lg 模式 7 列 / 可視 111px ≈ 4 列完整＋第 5 列露出，不擁擠。

### 對應測試
`test/run-tests.js` 21f 區塊（21f＝面板：空盤灰字、`auto` 列、滑過材料格發光、點擊保持/取消、手牌搭配 `✋` 標記與手牌發光、結算中不列）＋ v1.4.7 區塊（全面配對、順序敏感配方、`unaffordable`／`金幣不足`）＋ v1.4.8 靜態檢查（`.bv-player` flex column＋gap 10px、面板非絕對定位且 `margin-left:28px`、`.fh-list` 隱藏捲軸、`.fh-row` 收緊內距、HTML 內面板位於玩家資訊欄中）。


## 十三、敵方棋子與一鏡到底（v1.5.0，AI 3 核心玩法重構）

### 資料層（js/enemy-board.js）
- `battle.enemyPieces: [{ id, owner:"enemy", r, c, attack, hp, maxHp, icon, alive }]` 是**平行層**：敵棋不塞進 `battle.board`（玩家卡專用）。佔格判定唯一入口 `enemyAt(r, c)`（只認存活棋）；`aliveEnemyPieces()` / `syncMonsterHpFromPieces()` 為聚合輔助。
- `battle.monsterHp` 保留為聚合血量（＝存活棋 hp 加總）；血條 UI、勝負判定、`damageShown` 語意完全不變。**測試或主控台直接覆寫 `monsterHp` 會被 sync 蓋掉**——要設血量請改 `battle.enemyPieces`（測試用 `setSoloPiece(hp, atk)` 輔助）。
- 生成：`spawnEnemyPieces(cfg, nodeType)` 於 `startBattle` 呼叫；數量 `min(5, 1+run.layer)`（BOSS 恆 5），站位模板 `ENEMY_PATTERNS` 只佔列 0～1（列 2～4 恆淨空 ≥15 格）。每回合**不重建**（舊 `buildMonsterFormation` 已刪）。
- 傷害分配：`planPieceHits(sources)` 靜態規劃（每源打曼哈頓最近存活棋、溢出流下一顆）→ `volleyIntoPieces`（battle-flow.js 內 closure）按目標棋分組齊射，彈道從來源格飛向**敵棋格**；陣亡即 `renderBoardCellsAt` 騰空格子。
- 反擊：`aliveEnemyPieces()` 逐顆出手（`enemyEffectiveAttack(piece)` 含光環），蜂群每顆拆 2 段，格擋只擋一段，絕對反擊反彈給「出手的那顆」。
- 無差別光環：`ENEMY_AURA_MECHS = [boost, berserk, chain, parity, overclock, amp_tower]`；`enemyEffectiveAttack(piece, extra)` 是唯一算式（反擊、意圖列、渲染、拖曳預覽共用）；`mechAffectsEnemy(card, r, c)` 決定 ⚠️ 角標。

### DOM 契約（battle-ui.js）
- 敵棋格由 `buildBoardCell` 的 `epPiece` 分支渲染：`.cell.enemy-pawn`（AI 2 樣式）＋ `.enemy-atk` 徽章；受已放置光環波及時加 `.aura-hit` 並顯示 `6→12`。**敵棋格零監聽**（不掛 setupPointerDrag／mouseenter）。
- 範圍機制卡蓋到敵棋 → 卡格加 `.aura-danger`（CSS ::after ⚠️ 角標）。
- 拖曳／滑過預覽：`showEnemyAuraPreview(card, r, c)` / `hideEnemyAuraPreview()`（AI 2 前端層）——innerHTML 快照還原＋`.enemy-warning` 紅框＋`enemy-atk warn` 紅字 `6→12`；資料由 `enemyEffectiveAttack(piece, {card,r,c})` 注入。drag.js pointermove／buildBoardCell mouseenter 呼叫。
- 反擊演出：敵棋格加 `.piece-strike`（220ms 紅閃）。

### 一鏡到底
- `setBattleView(view)` 收斂恆 `"play"`（舊呼叫點全相容）：`#battle-view` 恆帶 `view-play`、永不帶 `view-stage`；`#stage-scene` 收成精簡敵方橫幅（`top:40px`、高 64px，光錐／光池／地板 display:none）；`.board-stage` 恆 `top:112px` + `rotateX(0deg)`。
- 已移除節點：`#monster-board`（3×3 舞台）、`#monster-strip`、`#eye-btn`、`#board-catcher`；`.is-resolving` 不再有例外放行對象。
- `#damage-panel` 已於 v1.5.3 搬到右側欄聖物卡下方（不再位於 `bv-top`）；危險脈衝改掛 `#stage-enemy-box`。

### 對應測試
`run-tests.js` 21g（棋子數量／站位模板／佔格守衛／planPieceHits 溢出／光環同倍率／鏡像骰與次元魔鏡連動）；24／25 節改寫為一鏡到底＋全滅語意；`setSoloPiece(hp, atk)` 測試輔助取代直接覆寫 monsterHp。

## 十四、放下棋盤（交鋒）排版修正（v1.5.3，AI 1）

三條不變量（改這區塊前先讀完）：

1. **右下兩顆按鈕兩態同座標**：`.is-gauntlet` 不再隱藏 `#hand` 與 `.play-hint`，
   `.play-main` 的 flex 排版因此完全不動 → `#lift-btn`／`#confirm-btn` 在「拿起／放下」兩態座標逐一相同。
   舊規則 `#battle-view.is-gauntlet #hand, .play-hint { display: none }` 正是「按鈕跑到畫面中央下方」的根因，已刪除。
   `#battle-fusion-hints` 仍只在佈陣鏡頭出現（`.is-gauntlet` 收掉），不影響下方版面。
2. **棋盤下沉＋上緣收縮**：`.board-stage` 全域加 `transform-origin: top center`（拿起態 transform 為 identity，不影響原版面）；
   放下態 `top: 112px → 157px`（+45px）＋`perspective(1100px) rotateX(16deg) scale(.85)`。
   因 origin 在上緣，縮放只往下吃掉空間：棋盤上緣 163、下緣 407，仍在操作提示列（414）與手牌（444）之上。
   怪物血條下緣 68 → 棋盤上緣 163 之間留 95px 舞台高度，跳出的敵棋站得下且不頂到血條。
   `.board-stage` 的 transition 同時包含 `top`，下沉不會瞬間跳位。
3. **DAMAGE 框搬到側欄**：`#battle-side` 第 5 個區塊（聖物卡下方），`position: static`、寬度由 flex 撐成 248。
   顯示規則：`.damage-panel { display: none }` ＋ `#battle-view.is-resolving .damage-panel { display: block }`；
   `.damage-panel.guide-focus { display: block }` 只給教學導覽那一步（避免箭頭指向隱形節點）。
   **不再**跟著 `is-gauntlet` 出現——手動放下棋盤檢視時維持隱藏。操作鎖仍只由 `.is-resolving` 負責。

### 實測（Edge headless，座標為 1000×596 戰鬥畫布內、與縮放比無關）

| 元件 | 拿起 | 放下 | 放下＋結算中 |
|---|---|---|---|
| `.board-stage` 框 | 356–644 ／ 112–406 | 369–631 ／ 157–413 | 同放下 |
| 棋盤可見上／下緣 | 119 ／ 399 | 163 ／ 407 | 163 ／ 407 |
| 敵棋 `.ep-fig`（列 0／列 2） | 130–172 ／ 238–280（站盤內） | 兩列都 131–165（並排站在棋盤後方） | 同放下 |
| `#hand` | 444–580 | 444–580 | 444–580 |
| `.play-hint` | 414–441 | 414–441 | 414–441 |
| `#lift-btn` / `#confirm-btn` | 826–970 ／ 448–491・507–561 | 完全相同 | 完全相同 |
| `.damage-panel` | `display: none` | `display: none` | 746–994 ／ 130–222（聖物卡 124 之下，零重疊） |

### 對應測試
`run-tests.js` v1.5.3 靜態檢查：DAMAGE 面板在 `#side-relic-card` 之後且只由 `.is-resolving` 顯示、
`transform-origin: top center` ＋放下態 `top: 157px`／`scale(.85)`、
`#battle-view.is-gauntlet #hand` 與 `.play-hint` 不再存在、`.damage-panel.guide-focus` 露出規則；
執行期檢查 `setBoardLift()` 的 `aria-pressed` 切換（false／true）。
