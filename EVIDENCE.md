# EVIDENCE —「地圖頂列：HP／流派聖物與點擊查閱詳情」

| # | 事實／慣例 | 來源 | Tag |
|-|-|-|-|
| E1 | 頂部 HUD 只有 GOLD／DECK／FLOOR；updateHud 在 js/map.js:409，另會寫 #hud-hp（元素不存在） | index.html:35-38、js/map.js:409-417 | ✅ |
| E2 | 既有測試斷言 index.html 不得含 hud-hp（test:5950）且 updateHud 需保留 const hpEl = document.getElementById("hud-hp")（test:5951）→ 新欄位必須用別的 id | test/run-tests.js:5950-5952 | ✅ |
| E3 | 起手配置資料：STARTER_LOADOUTS／starterLoadoutById／STARTER_RELICS（loadouts.js、state.js）；局內聖物 run.relics＋MAX_RELICS=5 | js/loadouts.js、js/state.js | ✅ |
| E4 | 永久被動 PASSIVE_GOODS（hand／recover／shield，screens.js:151）；聖泉待生效 run.shrineNextBattle（shield／retainedFusions／fusionJump／weaken／trialDamage／trialReward） | js/screens.js、js/state.js:8 | ✅ |
| E5 | 核心底牌判定 isCoreLockedCard(i) 存在（screens.js:656）；卡面 cardHtml 會輸出 big（76px），縮圖需移除並覆蓋尺寸 | js/screens.js、js/battle-ui.js | ✅ |
| E6 | 測試以假 DOM 執行，元素需先經 document.getElementById 才會出現在 T.byId | test/run-tests.js:116 | ✅ |
| E7 | 新彈窗與 HUD 按鈕的實際觀感（單排是否擠、硬邊高亮、彈窗密度）只能看圖 | — | 👁 → P1 V1-V3 |

## 已驗證輸出
- node --check js/map.js、test/run-tests.js → ALLCHECK_OK
- 子集：--filter=地圖頂列 → 13 通過 / 0 失敗（57.70s）
- 全量：1618 通過 / 0 失敗（57.67s；1605＋13）
- 靜態：index 新節點 8 命中、.hud-btn 2、.hud-popup-box 1、map.js 新函式 10、index 無 hud-hp 0、新區塊 border-radius 0

## 已驗證輸出 —「戰鬥聖物面板方式 1」

| # | 事實／慣例 | 來源 | Tag |
|-|-|-|-|
| E8 | 聖物公式依即時牌庫、行動值、金幣等狀態呈現；貪婪天平每 50G 增加每擊點數且封頂 +6 | js/battle-ui.js、test/run-tests.js | ✅ |
| E9 | 九列滿編時面板寬度 212px、scrollWidth 同為 212px；高度 250px、內容高 335px，以縱向捲動容納；列間無垂直重疊 | 瀏覽器 DOM 測量 | ✅ |
| E10 | 修改檔語法檢查通過；聖物面板 filter 21 通過／0 失敗；全量 1627 通過／0 失敗 | Node v22.23.5 測試輸出 | ✅ |

- `node --check js/battle-ui.js`、`node --check test/run-tests.js` → `NODE_CHECK_OK`
- 子集：`--filter=聖物面板： --quiet` → 21 通過 / 0 失敗（62.40s）
- 全量：`test/run-tests.js --quiet` → 1627 通過 / 0 失敗（59.71s）
- 瀏覽器滿編 9 列：水平溢出 false、列間重疊 false；overflow-x hidden、overflow-y auto

## 已驗證輸出 —「狀態列 HP／聖物資料口徑」

| # | 事實／慣例 | 來源 | Tag |
|-|-|-|-|
| E11 | 指定檔案中找不到 `run.hp`／`run.maxHp`；`loadouts.js` 將 `lo.hp` 換算為 `run.maxAct` 並寫入 `run.act`，`screens.js:initRunState()` 也只初始化行動值 | js/loadouts.js:99-101、js/screens.js:1080 | ⚠ |
| E12 | 起手聖物由套用配置時放入 `run.relics`；HUD 與詳情現在以當前配置的聖物 ID 排除起手聖物，局內數量及清單一致 | js/loadouts.js:108-112、js/map.js、test/run-tests.js | ✅ |
| E13 | 新增「資料口徑」回歸 filter 16 通過／0 失敗；全量 1630 通過／0 失敗；未產生測試暫存檔 | Node v22.23.5 測試輸出 | ✅ |

- `node --check js/map.js`、`node --check test/run-tests.js` → `NODE_CHECK_OK`
- 子集：`--filter=資料口徑 --quiet` → 16 通過 / 0 失敗（62.10s）
- 全量：`test/run-tests.js --quiet` → 1630 通過 / 0 失敗（58.60s）
- HP 顯示未改：僅以指定讀取範圍無法取得獨立 HP 狀態，不能安全以行動值冒充；真正 HP 需另接初始化與戰鬥變更流程。

## 已驗證輸出 —「起手牌組小卡雙行文字」

| # | 事實／慣例 | 來源 | Tag |
|-|-|-|-|
| E14 | 開局與牌組詳情縮圖共用純文字卡名／效果標籤渲染；機制標籤沿用 `mechBadgeText`，不輸出 SVG／舊絕對定位徽章 | js/loadouts.js、js/map.js | ✅ |
| E15 | 開局預覽 28 張小卡維持 6 欄且無溢出／重疊；牌組詳情瀏覽器檢查 9 張卡皆 44px 高、無內容溢出／互相重疊；全量測試 1635 通過／0 失敗 | Browser DOM、Node v22.23.5 | ✅ |

- `node --check js/loadouts.js`、`node --check js/map.js`、`node --check test/run-tests.js` → `NODE_CHECK_OK`
- 全量：`test/run-tests.js --quiet` → 1635 通過 / 0 失敗（57.51s）
- 瀏覽器：起手配置 28 張卡、6 欄；牌組詳情 9 張卡、44px 高；內容溢出 0、卡片重疊 false

## 已驗證輸出 —「不限回合放牌數與裂隙沙漏」

| # | 事實／慣例 | 來源 | Tag |
|-|-|-|-|
| E16 | 10 套起手配置不再攜帶放牌上限；`canPlaceAt` 不再因回合已放張數或時鐘守衛阻擋，冰封格封鎖仍有效 | js/loadouts.js、js/battle.js、test/run-tests.js | ✅ |
| E17 | 裂隙沙漏按單回合累計出牌數在第 4 張觸發融合判定，每回合只觸發一次；新回合重置計數與觸發狀態 | js/state.js、js/battle.js、js/battle-flow.js | ✅ |
| E18 | 5 個 JS 檔 `node --check` 通過；新增前綴 filter 28 通過／0 失敗；全量 1640 通過／0 失敗 | Node v22.23.5 | ✅ |

- `node --check js/loadouts.js`、`js/battle.js`、`js/battle-flow.js`、`js/state.js`、`test/run-tests.js` → `NODE_CHECK_OK`
- 子集：`--filter=無放牌限制： --quiet` → 28 通過 / 0 失敗（57.76s）
- 全量：`test/run-tests.js --quiet` → 1640 通過 / 0 失敗（57.51s）
- 暫存檔檢查：專案根目錄與 `test` 目錄未發現測試輸出暫存檔

## 已驗證輸出 —「一次性物品卡」

| # | 事實／慣例 | 來源 | Tag |
|-|-|-|-|
| E19 | 物品卡以 `type === "func"` 獨立於抽牌堆；`refreshItemHand()` 依 UID 只重發仍存在於 `run.deck` 的卡 | js/battle.js:51 | ✅ |
| E20 | `applyBoardItems()` 標記已結算物品；`consumeResolvedBoardItems()` 於勝利、失敗及一般回合結算移除其牌組／手牌／棋盤實體，避免進棄牌堆或重發 | js/battle-flow.js:529,719,1473 | ✅ |
| E21 | 戰地熔合與牌組熔合仍消耗材料並保留新產物；核心刪牌保護只鎖數字牌 | js/battle-flow.js:299、js/screens.js:656,771、test/run-tests.js | ✅ |
| E22 | 六個修改 JS 檔語法檢查通過；新增前綴 filter 21 通過／0 失敗；全量 1654 通過／0 失敗；test 目錄無暫存檔 | Node v22.23.5 | ✅ |

- `node --check js/battle.js`、`js/battle-flow.js`、`js/cards.js`、`js/tutorial.js`、`js/lang-en.js`、`test/run-tests.js` → 全數通過
- 子集：`--filter=一次性物品： --quiet` → 21 通過 / 0 失敗（59.15s）
- 全量：`test/run-tests.js --quiet` → 1654 通過 / 0 失敗（58.21s）
- 暫存檔檢查：`test` 目錄僅有 `run-tests.js`，無測試暫存檔

## 已驗證輸出 —「敵棋死亡棋盤漣漪與 BOSS 超載浪」

| # | 事實／慣例 | 來源 | Tag |
|-|-|-|-|
| E23 | 敵棋中央死亡處理掛接金浪／紅浪；BOSS 使用更快擴散、加強外框、舞台閃光及超載浪；減少動態與快速結算略過動畫。瀏覽器確認一般金紅波、BOSS 超載波與減少動態略過皆正常，棋盤位置穩定且動畫清理完成。三個 JS 檔語法檢查通過；新增 filter 6 通過／0 失敗；全量 1711 通過／0 失敗 | `js/enemy-board.js`、`js/battle-ui.js`、`css/style.css`、`test/run-tests.js`、Node v22.23.5 | ✅ |

- `node --check js/battle-ui.js`、`js/enemy-board.js`、`test/run-tests.js` → 全數通過
- 子集：`--filter=BOARD_KILL_FX --quiet` → 6 通過 / 0 失敗（58.62s）
- 全量：`test/run-tests.js --quiet` → 1711 通過 / 0 失敗（58.57s）
- 瀏覽器：一般金紅波、BOSS 超載波、減少動態略過通過；動畫期間棋盤位置不變，結束後類別清乾淨
- 暫存檔檢查：專案根目錄及 `test` 目錄無測試輸出暫存檔