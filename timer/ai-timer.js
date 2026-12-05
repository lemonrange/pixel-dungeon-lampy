#!/usr/bin/env node
"use strict";
/* ============================================================
 * ai-timer.js — 開發節奏計時器 ＋ AI 精神調節器（Sanity Gauge）
 * 零外部依賴（僅用 Node 內建 fs / path）
 *
 * 計時：
 *   node timer/ai-timer.js start <分鐘數> "<任務名稱>"
 *   node timer/ai-timer.js check
 *   node timer/ai-timer.js done
 *
 * 精神值（-3 ~ +5，預設 +3）：
 *   node timer/ai-timer.js +1 "<原因>"   （或 pass）
 *   node timer/ai-timer.js -1 "<原因>"   （或 fail）
 *   node timer/ai-timer.js -2 "<原因>"
 *   node timer/ai-timer.js reset          重置回 +3
 *
 * 檔案：
 *   timer/current-task.json   進行中的計時狀態（done 後刪除）
 *   timer/state.json          精神值狀態（sanity 欄位）
 *   timer/history.log         每次結算／加減分的紀錄（附加寫入）
 *
 * 超時契約：check 發現 now >= endMs 時印出 [TIME UP] 並以 exit 1 結束。
 * ============================================================ */
const fs = require("fs");
const path = require("path");

const TIMER_DIR = __dirname;
const STORE = path.join(TIMER_DIR, "current-task.json");
const STATE = path.join(TIMER_DIR, "state.json");
const HISTORY = path.join(TIMER_DIR, "history.log");

const SANITY_MIN = -3;
const SANITY_MAX = 5;
const SANITY_START = 3;
const BAR_WIDTH = 24;

/* ---------- 精神值狀態 ---------- */
function readSanity() {
  try {
    const data = JSON.parse(fs.readFileSync(STATE, "utf8"));
    const n = Number(data && data.sanity);
    if (!Number.isFinite(n)) return SANITY_START;
    return Math.max(SANITY_MIN, Math.min(SANITY_MAX, Math.round(n)));
  } catch (e) {
    return SANITY_START;
  }
}

function writeSanity(n, reason) {
  const value = Math.max(SANITY_MIN, Math.min(SANITY_MAX, Math.round(n)));
  fs.writeFileSync(STATE, JSON.stringify({ sanity: value, reason: reason || "", updatedAt: new Date().toISOString() }, null, 2) + "\n", "utf8");
  return value;
}

function sanityMode(n) {
  if (n >= 2) {
    return {
      tag: "高專注模式",
      text: "[精神值 +" + n + "/5 | 高專注模式] 允許正常推進多檔案修改與重構，改完後執行測試驗證。",
    };
  }
  if (n >= 0) {
    return {
      tag: "謹慎驗證模式",
      text: "[精神值 +" + n + "/5 | 謹慎驗證模式] 每次僅限修改單一檔案的單一區塊，改完必須立刻跑測試，禁止連續追加程式碼！",
    };
  }
  return {
    tag: "強制熔斷冷靜期",
    text: "[精神值 " + n + "/5 | 強制熔斷冷靜期] 嚴禁寫入或追加任何新程式碼！請先執行只讀診斷（查看報錯行號與前後 20 行）→ 寫出真正根因 → 刪除無效補丁，確認測試回升後才可解除鎖定。",
  };
}

function printSanity() {
  const n = readSanity();
  const mode = sanityMode(n);
  console.log("");
  console.log("─".repeat(20) + " 精神狀態 " + "─".repeat(20));
  console.log(mode.text);
  console.log("─".repeat(52));
  return n;
}

/* ---------- 計時狀態 ---------- */
function readStore() {
  try {
    const data = JSON.parse(fs.readFileSync(STORE, "utf8"));
    if (!data || typeof data.startMs !== "number" || typeof data.endMs !== "number") return null;
    if (typeof data.task !== "string") return null;
    return data;
  } catch (e) {
    return null;
  }
}

function writeStore(data) {
  fs.writeFileSync(STORE, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function clearStore() {
  try { fs.unlinkSync(STORE); } catch (e) { /* 沒有暫存檔：忽略 */ }
}

function appendHistory(line) {
  fs.appendFileSync(HISTORY, line + "\n", "utf8");
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

/* 毫秒 → 「12分34秒」 */
function mss(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}分${pad2(total % 60)}秒`;
}

/* 時間戳 → 當地 HH:MM:SS */
function clockHms(ms) {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/* 時間戳 → 當地 YYYY-MM-DD HH:MM:SS（歷史紀錄用） */
function stamp(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ` +
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/* 0..1 → 文字進度條 */
function bar(ratio) {
  const filled = Math.max(0, Math.min(BAR_WIDTH, Math.round(ratio * BAR_WIDTH)));
  return "[" + "#".repeat(filled) + "-".repeat(BAR_WIDTH - filled) + "]";
}

function usage() {
  console.log("用法：");
  console.log('  node timer/ai-timer.js start <分鐘數> "<任務名稱>"');
  console.log("  node timer/ai-timer.js check");
  console.log("  node timer/ai-timer.js done");
  console.log('  node timer/ai-timer.js +1 "<原因>"   （或 pass）');
  console.log('  node timer/ai-timer.js -1 "<原因>"   （或 fail）');
  console.log('  node timer/ai-timer.js -2 "<原因>"');
  console.log("  node timer/ai-timer.js reset");
}

/* ---------- 指令 ---------- */
function cmdStart(args) {
  const minutes = Number.parseFloat(args[0]);
  const task = args.slice(1).join(" ").trim() || "未命名任務";
  if (!Number.isFinite(minutes) || minutes <= 0) {
    console.log('錯誤：分鐘數必須是大於零的數字，例如 node timer/ai-timer.js start 25 "整理棋盤結算"');
    process.exit(1);
  }

  const previous = readStore();
  if (previous) {
    const elapsed = Math.max(0, Date.now() - previous.startMs);
    appendHistory(`${stamp(Date.now())} | 覆蓋 | ${previous.task} | 預定 ${previous.minutes} 分 | 已用 ${mss(elapsed)} | 未結算`);
    console.log(`提醒：先前的計時「${previous.task}」尚未結算，已寫入 history.log。`);
  }

  const now = Date.now();
  const spanMs = Math.round(minutes * 60 * 1000);
  const data = {
    task,
    minutes,
    startMs: now,
    endMs: now + spanMs,
    startedAt: new Date(now).toISOString(),
    endsAt: new Date(now + spanMs).toISOString()
  };
  writeStore(data);

  console.log(`計時開始：${task}`);
  console.log(`時長 ${mss(spanMs)}｜預計結束 ${clockHms(data.endMs)}`);
  printSanity();
}

function cmdCheck() {
  const data = readStore();
  if (!data) {
    console.log('（沒有進行中的計時——用 start <分鐘數> "<任務名稱>" 開始）');
    printSanity();
    return;
  }

  const now = Date.now();
  const span = Math.max(1, data.endMs - data.startMs);
  const elapsed = Math.max(0, now - data.startMs);
  const remain = Math.max(0, data.endMs - now);
  const ratio = Math.min(1, elapsed / span);

  console.log(`任務：${data.task}`);
  console.log(`已用 ${mss(elapsed)}｜剩餘 ${mss(remain)}｜進度 ${(ratio * 100).toFixed(1)}%`);
  console.log(bar(ratio));
  printSanity();

  if (now >= data.endMs) {
    console.log("[TIME UP] 時間已到！請停止新增改動，執行測試並回報目前成果。");
    process.exit(1);
  }
}

function cmdDone() {
  const data = readStore();
  if (!data) {
    console.log("（沒有進行中的計時可結算）");
    printSanity();
    return;
  }

  const now = Date.now();
  const elapsed = Math.max(0, now - data.startMs);
  const overtime = Math.max(0, now - data.endMs);
  const result = overtime > 0 ? "超時完成" : "完成";

  appendHistory(
    `${stamp(now)} | ${result} | ${data.task} | 預定 ${data.minutes} 分 | ` +
    `已用 ${mss(elapsed)} | 超時 ${mss(overtime)}`
  );
  clearStore();

  console.log(`任務結算：${data.task}`);
  console.log(`總耗時 ${mss(elapsed)}${overtime > 0 ? `（超出 ${mss(overtime)}）` : ""}｜已寫入 history.log`);
  printSanity();
}

/* 精神值加減：delta、原因 */
function cmdSanity(delta, args) {
  const reason = args.join(" ").trim() || "（未填原因）";
  const before = readSanity();
  const after = writeSanity(before + delta, reason);
  appendHistory(`${stamp(Date.now())} | 精神 ${delta > 0 ? "+" + delta : delta} | ${reason} | ${before} → ${after}`);
  console.log(`精神值 ${before > 0 ? "+" + before : before} → ${after > 0 ? "+" + after : after}（${delta > 0 ? "+" : ""}${delta}｜${reason}）`);
  printSanity();
}

function cmdReset(args) {
  const reason = args.join(" ").trim() || "reset";
  const before = readSanity();
  const after = writeSanity(SANITY_START, reason);
  appendHistory(`${stamp(Date.now())} | 精神重置 | ${reason} | ${before} → ${after}`);
  console.log(`精神值已重置：${before > 0 ? "+" + before : before} → +${after}（上限 +${SANITY_MAX}／下限 ${SANITY_MIN}）`);
  printSanity();
}

function main() {
  const raw = (process.argv[2] || "").toLowerCase();
  const args = process.argv.slice(3);

  if (raw === "start") cmdStart(args);
  else if (raw === "check") cmdCheck();
  else if (raw === "done") cmdDone();
  else if (raw === "+1" || raw === "pass") cmdSanity(1, args);
  else if (raw === "-1" || raw === "fail") cmdSanity(-1, args);
  else if (raw === "-2") cmdSanity(-2, args);
  else if (raw === "reset") cmdReset(args);
  else {
    usage();
    process.exit(raw ? 1 : 0);
  }
}

main();
