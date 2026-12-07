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

## 第一階段：五項核心轉場與戰鬥演出

| # | 類型 | 證據／驗法 | Tag |
|---|---|---|---|
| E24 | CONVENTION | 改碼前與測試前分別使用六分鐘計時器的 check；全量零失敗才加點結算 | ✅可命令 |
| E25 | FACT | 六個流程 JS、專項驗收腳本與工作樹差異格式可用語法及 diff 檢查 | ✅可命令 |
| E26 | EDGE | 商品扣金一次，130 ms 翻摺後更新畫面，40 ms 錯峰；關動畫即時完成，不足不扣款 | ✅可命令 |
| E27 | EDGE | 右欄戰報以 180 ms 展收；快速點擊仍維持最後一次的可見性與 ARIA 狀態 | ✅可命令 |
| E28 | EDGE | 新 Boss 戰的 550 ms 警戒結束後顯示一次回合提示；非 Boss 戰沿用原橫幅 | ✅可命令 |
| E29 | EDGE | 確認敗北後先執行一次結算；450 ms 後顯示結果，取消不遲到切屏 | ✅可命令 |
| E30 | EDGE | 續玩只由按鈕包裝轉場；210 ms 中點觸發原還原入口，失效斷點解除遮罩 | ✅可命令 |
| E31 | CONVENTION | 新關鍵影格與 WAAPI 動畫只改 transform 或 opacity，沿用遊戲減少動態／轉場關閉設定 | ✅可命令 |
| E32 | FACT | 本輪以系統 Node 重跑全量，並以歷史列指定版本重跑重複的指令一次；結果以 P0 實測為準 | ✅可命令 |
| E33 | AMBIGUITY | 五項動畫的畫面位置、清晰度和感受須以實際遊戲確認；系統 Edge 無頭模式啟動遭拒絕 | 👁只能看圖 |

## Emoji 批次一：去冗餘首綴、核心像素 SVG 與英文同步

| ID | 分類 | 證據 | 分類標籤 |
| --- | --- | --- | --- |
| EM-E1 | CONVENTION | 本批 6 分鐘計時先於改碼；改碼前與最終測前皆在時限，未全綠不結算。 | ✅可命令 |
| EM-E2 | FACT | 原派工單 JS、核准的一行續玩標籤及受影響的斷言，合計 10 個修改的 JS 可解析。 | ✅可命令 |
| EM-E3 | EDGE | 9 個 16×16 crispEdges SVG、7 個靜態掛載、2 個音效狀態、16 組中英標籤、7 個動態英譯、2 種貨幣和 1 個紅底白字硬邊徽章通過定點檢查。 | ✅可命令 |
| EM-E4 | FACT | 最終全量 1750 通過／1 失敗（58.86 秒）；唯一失敗為既有 fuse-ready 邊框，未視為通過。 | ✅可命令 |
| EM-E5 | FACT | 本批定界的 Git 差異無空白錯誤。 | ✅可命令 |
| EM-E6 | EDGE | 縮放後的銳利度、幣種辨識、徽章是否遮擋牌面與雙語文字是否裁切需真實遊戲畫面；本批未目視。 | 👁只能看圖 |

只新增 EM1–EM5 的實測；依使用者指示，歷史 C1–C38 未重跑或回填。

## Emoji 批次二：聖物與卡包 16×16 像素插圖

| ID | 分類 | 證據 | 分類標籤 |
| --- | --- | --- | --- |
| B2-E1 | CONVENTION | 首個執行命令啟動六分鐘計時；改碼前和測試前都實際取得 `exit 0`。 | ✅可命令 |
| B2-E2 | FACT | 改動圖示庫、配置、狀態、商店、英文、地圖詳情及戰鬥側欄共 7 個 JS。 | ✅可命令 |
| B2-E3 | EDGE | 確認 10 起手＋6 掉落＋5 卡包；20 舊別名的 3 種變體；共享坩堝別名預設單坩堝。定點斷言通過五處顯示、五包價格、領取／跳過／限購及一筆未改寫的 v1 存檔續玩。語系往返遇到 VM 未載入 MECHANISMS，整列不視為通過。 | ✅可命令 |
| B2-E4 | FACT | 全量回歸 1750 通過／1 失敗，58.66 秒；唯一失敗為既有 fuse-ready 邊框。 | ✅可命令 |
| B2-E5 | FACT | 本批差異空白錯誤 0。 | ✅可命令 |
| B2-E6 | EDGE | 真實畫面的聖物輪廓、卡包圖案、高縮放清晰度與雙語裁切本批未目視。 | 👁只能看圖 |

只新增 B2-01–B2-05 實測；歷史 C 與批次一各列保持原值。未全綠，不結算計時獎勵。

## 深淵戒律 0–33 階與 RDI

| ID | 分類 | 證據 | 分類標籤 |
| --- | --- | --- | --- |
| RDI-E1 | CONVENTION | 核准後首個執行命令啟動六分鐘計時；改碼前、兩次測試前均 exit 0。 | ✅可命令 |
| RDI-E2 | FACT | 三個主檔與三個核准接線檔共 6 個 JS，語法全部通過。原 ID、解鎖門檻、深度視聽分段維持。 | ✅可命令 |
| RDI-E3 | AMBIGUITY | 附檔寫 d33 約 161×，精確公式為 162.6987×。同一係數推導的參考成本經全配置枚舉：4194304 組／34 深度，d3 最大 1.7165×，同深度最大 3.3452×，24→25 +20.7436%。此為模型分數，不是實測勝率。 | ✅可命令 |
| RDI-E4 | EDGE | 真實腳本順序的 VM：37／37 通過，含 33 階、0 深度與教學、敵方類型、真傷與穿透、結算和意圖回合一致、報價／扣款／取消、舊戰與新戰復原、77 條英譯和共鳴提示。只在新戰初始化套用生命和攻擊，續玩不乘第二次。 | ✅可命令 |
| RDI-E5 | FACT | 最後全量 1750 通過／1 失敗，58.64 秒；唯一失敗與前批相同，為 fuse-ready 動態微光邊框。未結算計時獎勵。 | ✅可命令 |
| RDI-E6 | EDGE | Git 追蹤差異檢查通過；未追蹤的戒律來源另查空白及衝突標記，合計 0。 | ✅可命令 |
| RDI-E7 | EDGE | 真實盤面、英譯裁切、跨 24→25 的戰鬥節奏及高深度可玩性不可由 RDI 或 VM 代替；本批未目視。 | 👁只能看圖 |

## 深淵戒律：雙 AI 交接

| ID | 分類 | 證據 | 分類標籤 |
| --- | --- | --- | --- |
| H-01 | FACT | 查到 6 筆既有 RDI 實測：5 通過、1 未過（RDI-05）。本次核對紀錄，未重跑遊戲測試。 | ✅可命令 |
| H-02 | FACT | 工作區中 6／6 個核准的接線來源存在。交接唯讀，檔案存在不代表新增寫入授權。 | ✅可命令 |
| H-V1 | EDGE | 遊戲畫面與高深度手感仍未目視；沿用 P1 的 RDI-V1／V2，不更新其狀態。 | 👁只能看圖 |
