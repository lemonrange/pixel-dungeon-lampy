# 像素畫 px 尺寸盤點

> 遊戲：PIXEL DUNGEON（本倉庫根目錄的網頁版）
> 查閱時間：2026-12-06，以工作區目前檔案為準（含未提交修改）。
> 範圍：只列遊戲本體 `index.html` / `js/` / `css/` / `assets/`。
> `pixel-dungeon-main/`（舊副本）、`desktop/dist/`（建置同步產物）、`exports/`、`preview-ideas/`（樣張）不列入。

## 0. 一句話結論

遊戲的像素畫只有兩種原生網格——**16×16 圖示（73 個）**與 **12×12 燈燈**——顯示時由 CSS 縮放到 **14～68px 共 12 段（實際生效 10 段，22／40 為後備或未掛載）**；
背景「巨塔電梯」窗景則是 16×16～640×640 的 SVG 像素畫，以 200～640px 平鋪。

## 1. 三層 px 模型（先分清楚在問哪一種）

```
原生網格 px         →   CSS 盒 px            →   螢幕 px
16×16 / 12×12          14 / 20 / 22 … 68         CSS px × fitScale(0.5–1.6)
```

| 層 | 怎麼決定 | 出處 |
|---|---|---|
| 原生網格 | `pxGridSvg()` 固定 `viewBox="0 0 16 16"`，1 格 = 1 個 `<rect>`，`shape-rendering="crispEdges"` 關掉反鋸齒 | `js/icons.js:1142-1153` |
| CSS 盒 | `.px-icon` 系列的 `width` / `height`（本次盤點的重點） | `css/style.css:234-245` 等 |
| 螢幕 | `fitScale()` 對 `#app` 做 `transform: scale(s)`，`s ∈ [0.5, 1.6×字體係數]`；字體係數 1／1.08／1.16 | `js/map.js:618-633`、`js/options.js` |

> 本文表格裡的 px **一律是 CSS px**；實際螢幕大小會再乘上 `fitScale`（桌機大視窗常見 1.0～1.6，小視窗可能 0.5～1.0）。

## 2. 表 1：固定尺寸（由小到大）

| # | CSS px | 原生 | 出現位置 | 規則與行號 | 狀態 |
|---|---|---|---|---|---|
| 1 | **14** | 16×16 | 手牌／商店／牌組卡面左上角的骰子種類角標 | `.dice-icon .px-icon` `css/style.css:4466`（盒 14×14，`:4458-4465`） | 生效 |
| 2 | **20** | 16×16 | 主棋盤上「敵方機制卡」的圖示 | `.cell.enemy-pawn .ep-card-mech .ep-mech-icon .px-icon` `css/enemy-cards.css:64-68` | 生效 |
| 3 | **22** | 16×16 | `.px-icon` 的後備尺寸：目前所有掛載點都有更明確的規則覆蓋，正常情況下不會以此尺寸出現（保留給未覆蓋的新容器） | `.px-icon` `css/style.css:234-239` | 後備 |
| 4 | **26** | 16×16 | ① 主棋盤上的敵方棋子立繪（含機制卡棋子）② 戰鬥畫面怪物資訊列的頭像 | ① `.cell.enemy-pawn svg` `css/style.css:3487` ② `#monster-avatar .px-icon` `css/style.css:4959`（外框 28×28，`:4953-4958`） | 生效 |
| 5 | **28** | 16×16 | 引導提示框（教學／燈燈對話）左上角的燈燈頭像 | `.guide-mascot .px-icon` `css/style.css:2992`（盒 32×32，`:2983-2991`） | 生效 |
| 6 | **30** | 16×16 | ① 卡牌圖示：手牌、獎勵、牌組一覽、商店服務卡 ② 商店品項卡 ③ 聖物選擇彈窗的大圖示（1em＝30px） | ① `.card .px-icon` `css/style.css:241` ② `.shop-item .px-icon` `:245` ③ `.relic-choice-icon` `font-size:30px` `:4378` | 生效 |
| 7 | **34** | 16×16 | 5×5 主棋盤上「玩家卡片」的圖示 | `.cell .px-icon` `css/style.css:240` | 生效 |
| 8 | **36** | 16×16 | 地圖節點圖示（戰鬥／精英／BOSS／商店／休息／寶箱…） | `.node .px-icon` `css/style.css:243` | 生效 |
| 9 | **40** | 16×16 | ① 標題畫面引導頭像（HTML 只剩文字，沒有 `.avatar` 節點）② v1.5.x 舞台怪物頭像（HTML 已無 `.stage-avatar`） | ① `.title-guide .avatar .px-icon` `css/style.css:2397` ② `.stage-avatar .px-icon` `:4907`（同 `:3753` 另有 68px，後者被此處覆蓋） | 未生效 |
| 10 | **42** | 16×16 | ① 戰鬥畫面玩家頭像（`#player-avatar`）② 佔多格的大型卡片（`multi` 形狀） | ① `.avatar .px-icon` `css/style.css:244` ② `.cell.multi .px-icon` `:1086` | 生效 |
| 11 | **64** | 16×16 | 棋盤「放下」狀態時，並排到棋盤後方舞台線的敵方立繪 | `#battle-view.is-gauntlet .cell.enemy-pawn .ep-fig .px-icon` `css/style.css:5038-5041` | 生效（僅 gauntlet／board-down 狀態） |
| 12 | **68** | 16×16 | ① 標題畫面玩家＋燈燈的對決頭像 ② 舊版舞台怪物頭像（HTML 已無掛載） | ① `.title-scene .avatar .px-icon` `css/style.css:2341` ② `.stage-avatar .px-icon` `:3753` | ① 生效 ② 未生效 |

### 2.1 規則覆蓋關係（為什麼同一個圖示會有不同大小）

- `.cell`（34）是棋盤格基準，但**敵方棋子**用 `.cell.enemy-pawn svg`（26）蓋掉，**多格卡**用 `.cell.multi`（42）。
- `.avatar`（42）是頭像基準：標題畫面被 `.title-scene .avatar`（68）放大，怪物頭像被 `#monster-avatar`（26）縮小。
- `.card`（30）是卡面基準，卡包／聖物列改用 1em 內聯圖示（見表 2），不走 `.px-icon` 固定尺寸。

## 3. 表 2：隨字級縮放的內聯圖示（`.px-inline-icon`，1em）

`.px-inline-icon > .px-icon { width:1em; height:1em }`（`css/style.css:5987`）→ **實際 px＝所在容器字級**，不是固定值。

| 實際 px | 出現位置 | 依據 |
|---|---|---|
| 11 | 右側聖物欄每一列的聖物圖示 | `.relic-row { font-size:11px }` `css/style.css:4658-4662` |
| 11 | HUD「流派／聖物詳情」彈窗的列圖示 | `.hud-detail-row { font-size:11px }` `css/style.css:5541` |
| 11 | 標題畫面右上「餘燼碎晶」 | `.meta-title-hud { font-size:11px }` `css/style.css:2287-2298` |
| 13 | 商店「重新進貨」按鈕上的金幣圖示 | 按鈕基準 `button { font-size:13px }` `css/style.css:147-149`；`#shop-refresh-btn` 只改 margin `:2105` |
| 20 | HUD 右上音效／選項按鈕 | `#sfx-btn .px-inline-icon, #options-btn .px-inline-icon { font-size:20px }` `css/style.css:5988` |
| 20 | 卡包（藍／機關／綠／奇蹟／秘術包）的大圖示 | `.pack .pack-icon { font-size:20px }` `css/style.css:4229` |
| 30 | 聖物選擇彈窗（三選一）的大圖示 | `.relic-choice-icon { font-size:30px }` `css/style.css:4378` |

> 其餘內聯圖示（價格、任務提示、技能徽章…）都跟著當下文字大小（多為 11–13px），不另列。

## 4. 表 3：燈燈（原生 12×12）

由 `createLampSvg(size)` 產生 `<svg viewBox="0 0 12 12" width=size height=size>`（`js/lamp-companion.js:164-181`），預設 44。

| 呼叫 px | 出現位置 | 出處 |
|---|---|---|
| **48** | 地圖畫面右下角「燈燈」按鈕 | `index.html:162`；`js/lamp-companion.js:478`、`:654` |
| **48** | 戰報／輪次結算評語的燈燈 | `index.html:346`、`:363`；`js/lamp-companion.js:557` |
| **48** | 「燈燈營火奇遇」彈窗 | `js/lamp-companion.js:431` |
| **42** | 流派（Loadout）詳情頁的燈燈 | `index.html:452`；`js/lamp-companion.js:520`、`:661` |
| **38** | 地圖上的「燈燈深夜換物小攤」 | `js/lamp-companion.js:229` |
| **44** | 未帶參數時的預設值 | `js/lamp-companion.js:165` |

外框 `.lamp-sprite-button` 固定 52×52（`css/style.css:5726-5731`），精靈圖置中。

## 5. 表 4：背景像素畫（巨塔電梯窗景）

全部是 `<rect>` 拼成的 SVG 像素畫，`image-rendering: pixelated` 平鋪（`css/style.css:3949-3988`）。

| 檔案 | 原生 px | 平鋪高度（`--tile`） | 圖層 |
|---|---|---|---|
| `assets/lift-tower-far.svg` | 640×480 | 480 | `.lift-tower`（最遠塔身）`:3959-3964` |
| `assets/lift-tower-mid.svg` | 640×400 | 400 | `.lift-far` `:3965-3970` |
| `assets/lift-gear.svg` | 640×640 | 640 | `.lift-mid`（1-3 層齒輪鐘樓，預設）`:3971-3975` |
| `assets/lift-neon.svg` | 640×640 | 640 | `.lift-mid`（4-6 層霓虹，`:4105`） |
| `assets/lift-atrium.svg` | 640×640 | 640 | `.lift-mid`（7-9 層中庭，`:4107`） |
| `assets/lift-core.svg` | 640×640 | 640 | `.lift-mid`（10 層／BOSS 熔爐，`:4109`） |
| `assets/lift-fore.svg` | 640×360 | 360 | `.lift-near`（近景鋼架）`:3976-3982` |
| `assets/lift-dust.svg` | 200×200 | 200 | `.lift-dust`（粉塵）`:3983-3988` |
| `assets/lift-city-far.svg` | 16×16 | — | **未被任何 CSS／JS 引用**（城市剪影） |
| `assets/lift-city-near.svg` | 16×16 | — | **未被任何 CSS／JS 引用** |

> 場景切換：`#bg-lift[data-scene="gear／neon／atrium／core"]`（`css/style.css:4103-4109`），
> 由 `js/map.js` 的 `liftSceneFor()`（:343）依樓層選場景、`:563` 寫入 `data-scene`，`liftDrive` 負責視差位移。

## 6. 表 5：桌面／安裝檔圖示（PNG）

| 檔案 | px |
|---|---|
| `desktop/src-tauri/icons/32x32.png` | 32×32 |
| `desktop/src-tauri/icons/128x128.png` | 128×128 |
| `desktop/src-tauri/icons/128x128@2x.png` | 256×256 |
| `desktop/src-tauri/icons/icon.ico` | 多尺寸 ICO |

## 7. 失效與後備規則（重要，避免照著改錯）

| 規則 | 值 | 為什麼沒生效 |
|---|---|---|
| `.mcell .px-icon` | 20px | 舊版 3×3 怪物陣型在 v1.5.0 已移除，只剩死 CSS（`css/style.css:242`，`:953` 有註解） |
| `.px-icon`（base） | 22px | 只是後備；目前所有掛載點都被 `.card`／`.cell`／`.node`／`.avatar`／`#monster-avatar` 等覆蓋 |
| `.title-guide .avatar .px-icon` | 40px | 標題畫面引導框只有文字 `<p>`，沒有 `.avatar` 節點（`index.html:67-69`）；測試仍鎖定這行字串 |
| `.stage-avatar .px-icon` | 68px → 40px | HTML 已無 `.stage-avatar`（`index.html:256-260` 只剩聚光燈裝飾），兩條規則都不會套用 |
| `#stage-enemy-box.danger-pulse` | — | `js/battle.js:348` 仍在找 `#stage-enemy-box`，但 HTML 已無此節點 |

## 8. 換算備註

- 原生 16 格 → 顯示 30px = **1.875 倍**；34px = 2.125 倍；26px = 1.625 倍；14px = **0.875 倍（比原生還小，細節會被吃掉）**。
- `crispEdges` 只保證邊緣不模糊，非整數倍時每一格的實際寬度會在 1px／2px 之間跳，像素節奏會不齊。
- 若要做「整數倍」版本，建議的對應是：16→32（2×）、16→48（3×）、16→64（4×）；12→36（3×）、12→48（4×）。
- `fitScale` 會再乘 0.5–1.6，因此同一張圖在不同視窗大小下，螢幕 px 也會不同。

## 9. 出處索引

| 檔案 | 內容 |
|---|---|
| `js/icons.js` | `PX_COLORS`（:8）、`PX_GRIDS` 50 組（:25）、`PX_RELIC_ART` 17 組（:953）、`PX_PACK_ART` 6 組（:1057）、`pxSvg`（:1137）、`pxGridSvg`（:1142）、`pxInlineIcon`（:1156） |
| `js/lamp-companion.js` | `createLampSvg()`（:164），尺寸呼叫點 38／42／48 |
| `css/style.css` | `.px-icon` 家族 18 條尺寸規則（13 條生效、5 條後備／失效；:234-245、:1086、:2341、:2397、:2992、:3487、:3753、:4466、:4907、:4959、:5038-5039、:5987） |
| `css/enemy-cards.css` | 敵方機制卡圖示 20px（:64-68） |
| `assets/lift-*.svg` | 電梯窗景像素畫（16×16～640×640） |
| `js/map.js` | `fitScale()`（:618-633）、地圖節點圖示掛載（:826） |
| `js/battle-ui.js` | 卡面／棋子／頭像圖示掛載（:13、:98-101、:123、:358-404、:481、:986-989） |
| `desktop/src-tauri/icons/` | 桌面版 PNG／ICO |

## 10. 快速查證指令

```bash
# 所有 .px-icon 固定尺寸規則（含行號）
grep -n "px-icon" css/style.css css/enemy-cards.css

# 原生網格與 SVG 產生器
grep -n "viewBox=..0 0 16 16" js/icons.js

# 燈燈尺寸呼叫點
grep -n "createLampSvg(" js/lamp-companion.js

# 背景像素畫 viewBox
for f in assets/*.svg; do printf '%s ' "$f"; grep -o 'viewBox="[^"]*"' "$f" | head -1; done
```
