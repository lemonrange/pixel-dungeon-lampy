# 敵我共用 5×5 棋盤 — UI 層串接掛鉤（AI 1 → AI 3）

> 對應 `js/enemy-board.js`（AI 3）的前端視覺與預覽層已就位（v1.5.1）。
> 已依 AI 3 落地的「平行層」架構對接完畢（`aliveEnemyPieces()`／`enemyAuraList()`／`enemyEffectiveAttack()`）。
> 本文件描述現行對接結果；AI 3 繼續改核心時**只需保持這三個函式簽名不變**，UI 就不會壞。

## 一、資料契約（AI 3 供給 → UI 自動渲染）

**敵方棋子**＝`battle.enemyPieces` 陣列內的存活棋子（平行層——**不塞進 `battle.board`**，佔格走 `enemyAt(r,c)`）：

```js
{ id: "ep0", owner: "enemy", r: 0, c: 0,
  attack: 6, hp: 12, maxHp: 12,   // attack＝右下徽章；光環預覽顯示「6→12」
  icon: "monster",               // pxSvg 圖示 key（MONSTER_TYPES[type].icon；fallback "monster"）
  alive: true }
```

`buildBoardCell()`（`js/battle-ui.js`）偵測到 `board[r][c] === null` 且 `enemyAt(r,c)` 有棋：
- 樣式 `.cell.enemy-pawn`：暗紅像素框＋深紅微光底＋怪物像素圖示＋右下 `.enemy-atk` 攻擊徽章
- **完全不掛任何監聽**（零 `listeners`）：不可拖曳、不可點擊放置、無滑過預覽
- 防禦性舊路徑：若敵棋物件直接放進 `board` 格（`owner === "enemy"`，帶 `value`）也照樣渲染

**注意**：兩個融合掃描器（`fusionHintEntries()`／`previewFieldFusionAt()`）已排除 `owner === "enemy"`——
敵棋 `type` 未定義會被 `findMerge` 誤判成「同名升級」，這條守衛請保留。

## 二、預覽掛鉤（`js/battle-ui.js`）——已直接吃 AI 3 的核心 API

### `showEnemyAuraPreview(mechCard, r, c, opts) → warned`
拖曳（`drag.js` pointermove）與點選（`buildBoardCell` mouseenter）**已自動呼叫**：

| 判定來源 | 說明 |
|---|---|
| 波及判定 | 優先 `enemyAuraList(piece, { card, r, c })`：候選卡有進入該棋光環才算——非光環機制卡（生命之泉等）自動不警示 |
| 數值顯示 | 優先 `enemyEffectiveAttack(piece, { card, r, c })`（與反擊結算同一條算式）；`opts.enemyValueAt(rr, cc)` 可覆寫（測試用） |
| 退化路徑 | 核心 API 不在場（`typeof` 防衛）→ 掃 `board` 上 `owner:"enemy"` 格＋`mechParams().scope` 幾何近似 |

行為：受波及敵格 ① 加 `.cell.enemy-warning` 紅色警告脈動（`enemyWarnPulse`）
② 徽章即時改為 `<span class="enemy-atk warn">6→12</span>`（原值→光環後數值，紅字放大）。
非機制卡／範圍外／結算中（SETTLING）→ 完全不警示。

### `hideEnemyAuraPreview()`
還原所有警示格（class 摘除＋innerHTML 原樣回存）。已接線的還原時機：
離開格子／放下卡／pointercancel／滑出格子（`mouseleave`）。AI 3 在核心結算開始前可直接呼叫保險。

## 三、已拆除的舊 DOM（AI 3 請勿再引用）

| 舊 | 狀態 |
|---|---|
| `#monster-strip`（迷你 3×3 縮圖）＋`renderMonsterStrip()` | **已刪**（index.html／battle-ui.js／CSS 全清）；怪物陣型由主棋盤敵棋直接呈現 |
| `#eye-btn`（眼睛切換鈕）＋`#board-catcher`（撿棋盤層） | **已刪**（一鏡到底，AI 3 已移除 catcher；main.js 監聽同步清掉） |
| `#damage-panel` | **已搬家**：從 `.stage-scene` 移到 `.bv-side.bv-monster`（怪物血條下方，`position: relative` 浮動顯示，不跟舞台顯隱） |
| `.ms-*`／`.mmini`／`.view-stage` 雙鏡頭 CSS | 已刪（AI 3 於 v1.5.0 統一清理） |

`setBattleView()` 保留（AI 3 把 `"stage"` 呼叫收斂到 `"play"`——舊呼叫點相容）。

## 四、5×5 比例與大字模式（已驗證）

- 單格 48px（`repeat(5, 48px)`），棋盤總寬 286px 貼近舊 288px，`.board-stage` 佈局不動
- 敵方攻擊徽章 `.enemy-atk`：`clamp(9px, 10px×--font-scale, 12px)`；光環預覽放大版 `.enemy-atk.warn`：`clamp(11px, 13px×--font-scale, 15px)`——大字模式封頂不溢出
- 融合方向箭頭（`.fuse-arrow .fa-dir`）從 24px 改 `clamp(14px, 16px×--font-scale, 20px)`（48px 單格的 1/3）
- 玩家卡面字級沿用 v1.4.4 基準（卡名 11px／手牌 10px，clamp 封頂），5×5 下不擠壓

## 五、對應測試（`test/run-tests.js`）

- 行為段「v1.5.1 敵方棋子 UI 層」（14 條全綠）：敵格渲染（樣式／徽章／圖示／零監聽／data-desc）、
  光環預覽（掃敵棋、6→12、warn 樣式、移開還原、範圍外 0、非光環卡 0、數字卡 0、核心算式接手）
- jsChecks v1.5.1 區塊全綠：敵格渲染 CSS、掛鉤存在、drag.js 接線、main.js 眼睛鈕移除、融合掃描排除敵棋、
  結算鎖無眼睛／偷看層例外、catcher 移除
- 舊斷言已同步：縮圖條 3 條、眼睛點擊 1 條、`monster-strip`／`renderMonsterStrip`／`damage-panel left:10px` 等 8 條靜態檢查改為「已移除／新位置」
