# test/run-tests.js 命令列參數與結束碼升級 — 計畫

## 目標
只改測試檔，為 `test/run-tests.js` 加上 `--quiet/-q`、明確的結束碼、
`--filter=<kw>`／`--filter <kw>`／`--only=<kw>` 篩選；遊戲本體檔案不動，
現有全部測試維持相容（實測 1540 項、0 失敗）。

## 規格
- `--quiet/-q`：關閉逐條 PASS 輸出；全數通過只印摘要（通過／失敗數與耗時）。
  任何失敗時仍完整印出失敗名稱、預期／實際（`eq` 名稱已含）與錯誤堆疊。
- 結束碼：全數通過 `0`；失敗或未捕捉例外 `1`；參數錯誤、或 filter 0 匹配 `2`。
- `--filter=<kw>`、`--filter <kw>`、`--only=<kw>`：不分大小寫子字串，
  比對測試名稱或區塊標題（由 TEST_CODE 內的 `/* ===== … ===== */` 自動注入）。
- 篩選只影響「記錄與輸出」，共用狀態的測試照常執行，避免破壞相依性；
  0 匹配時印錯誤訊息並以 2 退出。
- 未提供參數時行為與原本相同（逐條 PASS／FAIL＋摘要）。

## 步驟（皆已完成）
1. 檔頭新增 `parseCli()` 與 `CLI`、`T0`；未知參數／空關鍵字以 exit 2 退出，`-h` 顯示用法。
2. vm context 加入 `__cliFilter`；TEST_CODE 的 `ok()` 增加區塊追蹤與 filter 比對，
   `eq()` 名稱補上「預期／實際」；失敗時記錄 `Error.stack`。
3. 執行前把 TEST_CODE 的區塊標題註解替換成 `__setSection("…")`。
4. 外層統一 `report(okc, name, detail)`：篩選、計數、PASS 靜音、FAIL 明細；
   套用到 results、HTML／CSS 靜態檢查、`jsChecks` 與尾端內聯檢查。
5. 尾端輸出失敗明細區塊、摘要（含耗時）與結束碼邏輯。

## 驗收（確實指令與實測）
- `tools/node-v22.23.5-win-x64/node.exe --check test/run-tests.js` → exit 0（通過）
- `tools/node-v22.23.5-win-x64/node.exe test/run-tests.js --filter=20a --quiet`
  → **62 通過 / 0 失敗**，exit 0（58.9s）
- `tools/node-v22.23.5-win-x64/node.exe test/run-tests.js --filter=__nonexistent_test__ --quiet`
  → **0 通過 / 0 失敗**，exit 2，stderr 印出「沒有匹配任何測試」
- `tools/node-v22.23.5-win-x64/node.exe test/run-tests.js --quiet`
  → **1540 通過 / 0 失敗**，exit 0（58.9s）
- 全量非 quiet 模式：每項 PASS 只印一次（已移除靜態檢查重複列印）。
- 暫存：`.tmp-out.log` 等已刪除，無殘留。

## 風險與對策
- **測試數與 1522 的落差**：本工作區實測為 1540 項（0 失敗），本輪未新增測試；
  若 1522 來自另一份副本，需確認執行的是同一個 `test/run-tests.js`。
- **篩選不隔離狀態**：TEST_CODE 共用大量遊戲狀態，真正跳過會破壞相依；
  因此只過濾記錄，執行成本仍是全量（約 59 秒）。
- **失敗堆疊**：靜態檢查以 `new Error(name)` 取得呼叫點堆疊；
  非同步測試由 vm 內的 `Error.stack` 提供（指向 test-body.js 行號）。
- **退出碼**：未捕捉例外在 catch 中設 `exitCode = 1` 並提早 return；
  正常結束一律明確指定 0／1／2。
- **區塊標題注入**：以註解樣式 `/* ===== … ===== */` 為準；若新增區塊未用此格式，
  該段僅能以測試名稱比對。

## 目前狀態
已實作並通過全部驗收（1540 通過 / 0 失敗）；無暫存檔。
