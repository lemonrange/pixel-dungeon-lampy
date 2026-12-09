"use strict";


/* ============================================================
 * 【戰鬥：結算流程】
 * ============================================================ */
// 飄浮數字的車道（dx, dy）：連續命中時左右交錯，避免疊成一團
const FLOAT_LANES = [[-46, 2], [46, 4], [0, -8], [-23, 9], [23, -3]];
let floatLane = 0;

function floatNumber(avatarId, text, cls) {
  const avatar = document.getElementById(avatarId);
  if (!avatar || !avatar.appendChild) return;
  const span = document.createElement("span");
  // v1.3.4 跳字分層（僅傷害類）：<15 白字 400ms／15~49 金黃彈入 650ms／>=50 核爆 800ms＋"!!"＋火花
  const isDmg = cls === "damage";
  const tier = isDmg ? damageTier(text) : "";
  span.className = "float-num " + cls + (tier ? " " + tier : "");
  span.textContent = tier === "big-blast" ? text + "!!" : text;
  // 齊射時多顆數字在 200ms 內連續生成：依序換車道，不然全疊在同一個點看不清
  if (span.style && span.style.setProperty) {
    const lane = FLOAT_LANES[floatLane++ % FLOAT_LANES.length];
    span.style.setProperty("--fx-dx", (lane[0] + rand(5) - 2) + "px");
    span.style.setProperty("--fx-dy", (lane[1] + rand(5) - 2) + "px");
  }
  avatar.appendChild(span);
  const life = !isDmg ? 450 : (tier === "big-blast" ? 800 : (tier === "big-hit" ? 650 : 400));
  setTimeout(() => span.remove(), life);
  if (tier === "big-blast") hitSparks(avatar);   // 核爆傷害：像素火花炸開
}

function cellEl(r, c) {
  return document.getElementById("board").children[r * CONFIG.gridSize + c];
}

let boardFxGeneration = 0;

function beginBoardFx() {
  const board = document.getElementById("board");
  if (!board || typeof document.createElementNS !== "function") return null;
  let svg = board.querySelector(".board-fx-svg");
  if (!svg) {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "board-fx-svg");
    svg.setAttribute("aria-hidden", "true");
    board.appendChild(svg);
  }
  const bounds = svg.getBoundingClientRect();
  svg.setAttribute("viewBox", `0 0 ${Math.max(1, bounds.width)} ${Math.max(1, bounds.height)}`);
  svg.innerHTML = "";
  return { svg, generation: ++boardFxGeneration };
}

function boardFxPoint(el, svg) {
  if (!el || !svg || !el.getBoundingClientRect) return null;
  const rect = el.getBoundingClientRect();
  const layer = svg.getBoundingClientRect();
  return { x: rect.left + rect.width / 2 - layer.left, y: rect.top + rect.height / 2 - layer.top };
}

function drawBoardFxPath(svg, fromEl, toEl, className, bend) {
  const from = boardFxPoint(fromEl, svg);
  const to = boardFxPoint(toEl, svg);
  if (!from || !to) return;
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2 + (bend || 0);
  path.setAttribute("d", `M ${from.x} ${from.y} L ${midX} ${midY} L ${to.x} ${to.y}`);
  path.setAttribute("class", className);
  svg.appendChild(path);
}

function clearBoardFx(fx, delay) {
  if (!fx) return;
  setTimeout(() => {
    if (fx.generation === boardFxGeneration) fx.svg.innerHTML = "";
  }, delay);
}

function playShieldReflectFx(attackerEl, shieldEl, damage) {
  const fx = beginBoardFx();
  if (!fx) return;
  drawBoardFxPath(fx.svg, attackerEl, shieldEl, "board-fx-shield-strike", -8);
  if (shieldEl && shieldEl.classList) shieldEl.classList.add("shield-reflect-hit");
  setTimeout(() => {
    if (fx.generation !== boardFxGeneration) return;
    drawBoardFxPath(fx.svg, shieldEl, attackerEl, "board-fx-shield-return", 8);
    floatNumber("monster-avatar", `反彈真傷 ${damage}`, "splash");
  }, 160);
  if (shieldEl && shieldEl.classList) {
    setTimeout(() => shieldEl.classList.remove("shield-reflect-hit"), 320);
  }
  clearBoardFx(fx, 620);
}

/* ============================================================
 * 【結算漂浮提示】把機制參數轉成一眼看懂的短標籤：
 *   加法階段 → ＋5、乘法階段 → ×2、特殊階段 → 🕳／🛡60%／♥+8…
 *   實際繪製交給 fx.js 的 floatBoardBadge（掛在格子內上浮淡出）。
 * ============================================================ */
function fmtMultValue(v) {
  const n = Number(v);
  if (!isFinite(n)) return "";
  return String(Math.round(n * 100) / 100);
}

function mechFloatLabel(m) {
  const p = (m && m.params) || {};
  const out = [];
  const addVal = p.add != null ? p.add : (p.plus != null ? p.plus : (p.flat != null ? p.flat : null));
  if (addVal) out.push("+" + addVal);
  if (p.singleAdd && p.singleMult) out.push("+" + p.singleAdd + " ×" + fmtMultValue(p.singleMult));
  if (p.mult != null && Number(p.mult) !== 1) out.push("×" + fmtMultValue(p.mult));
  if (p.duoMult != null && Number(p.duoMult) !== 1) out.push("×" + fmtMultValue(p.duoMult));
  if (p.crossAdd) out.push("+" + p.crossAdd);
  if (p.crossMult != null && Number(p.crossMult) !== 1) out.push("×" + fmtMultValue(p.crossMult));
  if (p.rowFillMult != null && Number(p.rowFillMult) !== 1) out.push("×" + fmtMultValue(p.rowFillMult));
  if (p.fullMult != null && Number(p.fullMult) !== 1) out.push("×" + fmtMultValue(p.fullMult));
  if (p.perCard) out.push("+" + p.perCard + "／張");
  if (p.colPer) out.push("+" + p.colPer + "／張");
  if (p.shieldRate) out.push("🛡" + Math.round(p.shieldRate * 100) + "%");
  if (p.healFlat) out.push("♥+" + p.healFlat);
  if (p.healRate) out.push("♥" + Math.round(p.healRate * 100) + "%");
  if (p.devour) out.push("🕳");
  if (p.chill) out.push("❄");
  if (p.setToMax) out.push("⬆");
  if (!out.length) {
    const note = String((m && m.note) || "").split(/[，,]/)[0];
    if (note) out.push(note.slice(0, 8));
  }
  return out.join(" ");
}

/* ============================================================
 * 【結算動畫時間控制】不再設總時長上限（v1.3.6）
 *   以前用 3.2 秒預算做等比壓縮＋硬截止，盤面一大就被快轉、尾段直接被砍掉。
 *   現在整段結算照原始節奏演完，盤面多大都不截斷；唯一的加速來源是玩家
 *   自己選的「選項 → 結算方式 → 快速」（見 settleSpeedFactor）。
 * ============================================================ */
function animSleep(ms) {
  const scaled = Math.max(0, Math.floor(ms * settleSpeedFactor()));
  if (scaled < 4) return Promise.resolve();   // 太短不值得排 timer（瀏覽器最小 4ms，反而更慢）
  return sleep(scaled);
}

// 「選項 → 結算方式」為快速時，所有等待時間再壓縮（不影響逐張／總結算）
function settleSpeedFactor() {
  const mode = (typeof OPTIONS !== "undefined" ? OPTIONS.settlement : "perCard");
  return mode === "quick" ? 0.25 : 1;
}

// v1.8.x 高潮回饋包安全閘門：自動化測試／快速結算／系統要求減少動態時，
//   所有「實停等待」一律跳過（CSS 端另有 prefers-reduced-motion 關閉動畫），
//   確保測試零阻塞、快速結算不被新拍點拖慢。
function feedbackMotionOff() {
  if (typeof __test !== "undefined") return true;
  if (settleSpeedFactor() < 1) return true;
  try {
    if (typeof window !== "undefined" && window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  } catch (e) { /* 沒有 matchMedia 的環境照常播 */ }
  return false;
}

// 「選項 → 結算方式」為一次總結算時，最後合成一擊
function settleMode() {
  return (typeof OPTIONS !== "undefined" ? OPTIONS.settlement : "perCard");
}

// 數字滾動：200ms 內從 from 跳到 to，並彈跳一下
// 顯示值一律取整，避免出現 120.00000000000001 這種浮點尾巴
async function rollNumber(el, from, to) {
  if (!el) return;
  const target = Math.round(to);
  if (settleMode() === "quick") {   // 快速結算：不滾動，直接跳到結果
    el.textContent = target;
    return;
  }
  if (Math.round(from) === target) { el.textContent = target; return; }
  const steps = 5;
  for (let i = 1; i <= steps; i++) {
    el.textContent = Math.round(from + (target - from) * i / steps);
    await animSleep(40);
  }
  el.textContent = target;
  if (el.classList) {
    el.classList.remove("num-pop");
    void el.offsetWidth;
    el.classList.add("num-pop");
  }
}

// 能量光球：從指定格子飛向怪物頭像
// opts: { duration, label（顯示傷害數字）, large }
// 單顆走 orbBarrage 的同一個管線，速度吃快速結算倍率
async function flyOrb(fromEl, toEl, opts) {
  const o = opts || {};
  const duration = o.duration || 130;   // v1.3.4：彈道飛行統一 ~120ms（打擊感節奏）
  await orbBarrage([{ el: fromEl, label: o.label, large: o.large }], toEl,
    { duration: duration, stagger: 0, speed: settleSpeedFactor() });
}

/* ============================================================
 * 【過載蓄力骰】保留滿 2 個回合還在手牌 → 結算時自動飛上棋盤引爆
 *   風險面：引爆前被怪物打中 → 蓄能層數 -1（最低 0），不再直接歸零
 * ============================================================ */
function autoDetonatePrimedCharges() {
  if (!battle.hand || !battle.hand.length) return;
  for (let i = battle.hand.length - 1; i >= 0; i--) {
    const card = battle.hand[i];
    if (!(card.type === "number" && card.dice === "charge" && card.primed)) continue;
    let spot = null;
    for (let r = 0; r < CONFIG.gridSize && !spot; r++) {
      for (let c = 0; c < CONFIG.gridSize && !spot; c++) {
        if (canPlaceAt(card, r, c).ok) spot = { r, c };
      }
    }
    if (!spot) continue;   // 沒有合法落點（含限牌）：留在手牌，下次結算再試
    battle.hand.splice(i, 1);
    if (placeCardAt(card, spot.r, spot.c) === false) {
      battle.hand.splice(i, 0, card);
      continue;
    }
    log(`過載蓄力骰自動引爆：飛到第 ${spot.r + 1} 列第 ${spot.c + 1} 行（×3 → ${card.value}）`);
  }
}

// 怪物打中玩家（護盾吸收後仍有傷害落地）：手牌蓄力骰蓄能層數 -1（最低 0）
function resetChargedDiceOnHurt() {
  let hit = 0;
  for (const card of battle.hand) {
    if (card.type === "number" && card.dice === "charge" &&
        ((card.chargeRounds || 0) > 0 || card.primed)) {
      const before = card.primed ? 2 : (card.chargeRounds || 0);
      card.chargeRounds = Math.max(0, before - 1);   // 過載中被震退一層（2→1），蓄能不歸零
      card.primed = card.chargeRounds >= 2;
      hit++;
    }
  }
  if (hit) log(`怪物的攻擊震掉了 ${hit} 張蓄力骰的 1 層蓄能（最低 0，數值保留）`);
}

// 不穩定骰補償的補抽：回合結束重抽後呼叫，讓補償牌真正進到下回合手牌
function consumeChaosDrawPending() {
  const n = battle.chaosDrawPending || 0;
  if (n > 0) {
    drawCards(n);
    log(`不穩定骰補償：本回合多抽 ${n} 張牌`);
    battle.chaosDrawPending = 0;
  }
}

/* ============================================================
 * 【戰地熔合】（v1.3.0 盤面即時合成）結算前：棋盤上十字相鄰的兩張卡
 *   若符合融合配方（含同名升級）→ 自動合成：產物放回原位參與本次結算，
 *   兩張材料從牌組永久移除。
 *   v1.4.6：不再限「每回合 1 次」——盤面上每一組相鄰可熔合都會依序合成，
 *   產物若又能跟鄰卡熔合就繼續合，直到盤面找不到配方為止（上限 16 次防呆）。
 * ============================================================ */

// 掃描盤面，回傳下一組要熔合的配對（配方優先，其次同名升級，再取掃描順序）
function findFieldMergePair() {
  if (!battle.board) return null;
  const N = CONFIG.gridSize;
  const pairs = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      for (const [dr, dc] of [[0, 1], [1, 0]]) {   // 十字相鄰：右鄰與下鄰
        const r2 = r + dr, c2 = c + dc;
        if (r2 >= N || c2 >= N) continue;
        const a = battle.board[r][c], b = battle.board[r2][c2];
        if (!a || !b || a === b) continue;   // a === b：多格卡的兩個佔格指向同一張
        const res = findMerge(a, b);
        if (!res.ok || (res.kind !== "recipe" && res.kind !== "upgrade")) continue;
        if (res.cost) {
          if (res.cost.gold && run.gold < res.cost.gold) continue;
          if (res.cost.act && run.act <= res.cost.act) continue;
        }
        pairs.push({ r, c, a, b, res });
      }
    }
  }
  if (!pairs.length) return null;
  return pairs.find(p => p.res.kind === "recipe") || pairs[0];
}

/* ============================================================
 * 【戰地熔合真傷成長】（v1.7.18）— 合體瞬發濺射＝基礎＋微幅加法 bonus
 *   定位不變：無視石像鬼減傷與格擋、不進普通傷害乘區（不乘 fusionMult／
 *   狙擊／破防）。bonus 只做加法，且上限固定，無盡模式不會指數膨脹。
 *   · 輪次：每 3 回合 +2（以 battle.round 起算）
 *   · 樓層：每 3 層 +1（run.layer 是 0 基底，深度＝layer+1）
 *   · 連熔：同回合第 2 組起每組 +2（mergeIndex 由 merged.length 提供）
 *   · 聖泉：祝福仍在（shrineFusionJump > 0）時 +2
 *   教學戰一律 0：教學第二戰靠固定 14 點濺射留 4 血，不能被成長改掉。
 * ============================================================ */
const FUSION_TRUE_ROUND_STEP = 3, FUSION_TRUE_ROUND_ADD = 2;
const FUSION_TRUE_DEPTH_STEP = 3, FUSION_TRUE_DEPTH_ADD = 1;
const FUSION_TRUE_COMBO_ADD = 2;
const FUSION_TRUE_SHRINE_ADD = 2;
const FUSION_TRUE_BONUS_CAP = 12;

function fusionTrueBonus(mergeIndex, opts) {
  if (typeof battle === "undefined" || !battle || battle.tutorial) return 0;
  const round = Math.max(1, battle.round || 1);
  const rawLayer = (typeof run !== "undefined" && run && typeof run.layer === "number") ? run.layer : -1;
  const depth = Math.max(1, rawLayer + 1);
  let bonus = FUSION_TRUE_ROUND_ADD * Math.floor((round - 1) / FUSION_TRUE_ROUND_STEP);
  bonus += FUSION_TRUE_DEPTH_ADD * Math.floor((depth - 1) / FUSION_TRUE_DEPTH_STEP);
  bonus += FUSION_TRUE_COMBO_ADD * Math.max(0, mergeIndex || 0);
  if (opts && opts.shrine) bonus += FUSION_TRUE_SHRINE_ADD;
  return Math.min(FUSION_TRUE_BONUS_CAP, Math.max(0, bonus));
}

// 真傷濺射值：base 為 0（機制／道具／詛咒材料）時回傳 0＝整段不濺射，bonus 不得把 0 變成傷害。
function fusionSplashDamage(a, b, mergeIndex, opts) {
  const base = Math.max(0, ((a && a.min) || 0) + ((b && b.min) || 0));
  if (base <= 0) return 0;
  return base + fusionTrueBonus(mergeIndex, opts);
}

/* ============================================================
 * 【出招前真傷預覽】（v1.7.25）
 *   與 tryFieldMerge 同一套配對掃描（fieldMergePreviewPairs）＋同一條真傷公式：
 *   只做「按下確認攻擊會發生什麼」的唯讀試算——不扣血、不扣代價、不動盤面。
 *   groups      ：本回合會自動熔合的組數（含不濺射的機制／道具組）
 *   base/bonus  ：濺射基礎合計 與 成長／連動加成合計（對應「基礎 X ＋ 成長/連動 +Y」）
 *   splashEach  ：每一顆存活敵棋總共會吃到的真傷（逐組加總，無視減傷與格擋）
 *   lethalPieces：真傷 >= 當前 HP 的敵棋（以物件身分比對，供格內斬殺角標）
 * ============================================================ */
function fusionTruePreview() {
  const idle = { groups: 0, splashEach: 0, total: 0, base: 0, bonus: 0, alive: 0, lethalPieces: [] };
  if (typeof battle === "undefined" || !battle || !battle.board) return idle;
  if (battle.animating || battle.gameOver || battle.phase === "SETTLING" || battle.fieldMergeUsed) return idle;
  const pairs = (typeof fieldMergePreviewPairs === "function") ? fieldMergePreviewPairs() : [];
  if (!pairs.length) return idle;
  const shrine = (battle.shrineFusionJump || 0) > 0;
  let base = 0, bonus = 0, splashEach = 0;
  pairs.forEach((p, i) => {
    const b = Math.max(0, ((p.a && p.a.min) || 0) + ((p.b && p.b.min) || 0));
    if (b <= 0) return;   // 材料沒有下限和 → 這組不濺射，但仍佔用連熔節奏
    const extra = fusionTrueBonus(i, { shrine: shrine });
    base += b;
    bonus += extra;
    splashEach += b + extra;
  });
  const alive = (typeof aliveEnemyPieces === "function") ? aliveEnemyPieces() : [];
  const lethalPieces = splashEach > 0
    ? alive.filter(p => p && p.hp != null && p.hp > 0 && splashEach >= p.hp)
    : [];
  return {
    groups: pairs.length,
    splashEach: splashEach,
    total: splashEach * alive.length,
    base: base,
    bonus: bonus,
    alive: alive.length,
    lethalPieces: lethalPieces,
  };
}

function tryFieldMerge() {
  if (!battle.board) return null;
  const merged = [];
  let product = null;
  for (let guard = 0; guard < 16; guard++) {
    const pick = findFieldMergePair();
    if (!pick) break;
    const { a, b, res } = pick;
    const N = CONFIG.gridSize;
    if (res.cost) {
      if (res.cost.gold) run.gold = Math.max(0, run.gold - res.cost.gold);
      if (res.cost.act) run.act = Math.max(1, run.act - res.cost.act);
    }
    if (battle.shrineRetainedFusions > 0) {
      battle.shrineRetainedFusions--;
      log("聖泉祝福：這次融合保留兩張材料牌。");
    } else {
      run.deck = run.deck.filter(cd => cd.uid !== a.uid && cd.uid !== b.uid);
    }
    run.deck.push(res.card);
    // 產物是數字卡：點數必須落在新的 min～max 內。
    //   findMerge 的同名升級／通用融合是「整張卡複製後再升級」，會把材料卡的舊點數
    //   一起帶過來 → 卡面明明變強了，格子上卻還寫著舊數字（例：兩張 4 合成 6 仍顯示 4）。
    //   這裡只要發現點數不在新區間就重擲，合成結果立刻反映新面板。
    if (res.card.type === "number") {
      const lo = res.card.min != null ? res.card.min : 0;
      const hi = res.card.max != null ? res.card.max : lo;
      if (res.card.value == null || res.card.value < lo || res.card.value > hi) {
        res.card.value = rollCardValue(res.card);
      }
      if (!battle.shrineFusionJumpUsed && battle.shrineFusionJump > 0) {
        const before = res.card.value;
        res.card.value = Math.min(hi, before + battle.shrineFusionJump);
        battle.shrineFusionJumpUsed = true;
        if (res.card.value > before) {
          log(`聖泉祝福：融合產物點數 ${before} → ${res.card.value}`);
        }
      }
    }
    // 盤面：先清掉兩張材料的佔格，產物放回 a 的錨點（放不下就找第一個可放格）
    // v1.4.3：記下受影響格（材料佔格＋產物佔格＋其八鄰域），結算途中只局部重建這些格子，
    //        不再整盤 innerHTML 重建——其他格子上正在播放的放置彈跳／發光動畫不會被中斷閃爍
    const touched = [];
    const footA = footprintOf(battle.board, a);
    const footB = footprintOf(battle.board, b);
    footA.forEach(p => { touched.push(p); battle.board[p.r][p.c] = null; });
    footB.forEach(p => { touched.push(p); battle.board[p.r][p.c] = null; });
    const anchor = a.anchor || { r: pick.r, c: pick.c };
    let placed = false;
    const trySpot = (r, c) => {
      if (placed) return;
      const cells = shapeCells(res.card, r, c);
      if (cells.some(p => p.r < 0 || p.c < 0 || p.r >= N || p.c >= N || battle.board[p.r][p.c])) return;
      cells.forEach(p => { battle.board[p.r][p.c] = res.card; });
      res.card.anchor = { r, c };
      placed = true;
    };
    trySpot(anchor.r, anchor.c);
    if (!placed) {
      for (let r = 0; r < N && !placed; r++) for (let c = 0; c < N && !placed; c++) trySpot(r, c);
    }
    if (!placed) battle.hand.push(res.card);   // 真的放不下（多格產物擠爆棋盤）：先進手牌
    if (res.card.anchor) {
      shapeCells(res.card, res.card.anchor.r, res.card.anchor.c).forEach(p => { touched.push(p); });
    }
    const costText = res.cost
      ? `（付出 ${res.cost.gold ? res.cost.gold + " 金幣" : ""}${res.cost.gold && res.cost.act ? "＋" : ""}${res.cost.act ? res.cost.act + " 行動值" : ""}）`
      : "";
    log(`戰地熔合：${cardName(a)}＋${cardName(b)} → ${cardName(res.card)}${costText}`);
    relicsOnFusionSuccess();   // 局內聖物：融合成功鉤子（煉金術士坩堝）
    // v1.7.10 合體瞬發：扣血照舊「當下立刻結算」，但死亡與飄字延後到演出階段
    //   （finalizeSplashFx）：否則結算還沒開始，怪物就先碎裂、DAMAGE 面板也對不上。
    // v1.7.18：濺射＝下限和＋成長/連動 bonus（merged.length＝本回合第幾組，聖泉看旗標），
    //   仍是直接扣血，不經 calculateDamage 的乘區與減傷管線。
    const splashBase = Math.max(0, (a.min || 0) + (b.min || 0));
    const splashBonus = splashBase > 0
      ? fusionTrueBonus(merged.length, { shrine: (battle.shrineFusionJump || 0) > 0 })
      : 0;
    // v1.8.x 起手聖物：餘燼火鉗（真傷濺射 +2）、萬花魔方（熔合真傷額外 +4）
    const effectiveSplashBase = Math.max(0, splashBase - abyssBattleAmount(4));
    const splash = effectiveSplashBase + splashBonus +
      (typeof hasRelic === "function" && hasRelic("tongs") ? 2 : 0) +
      (typeof hasRelic === "function" && hasRelic("cube") ? 4 : 0);
    if (splash > 0 && typeof aliveEnemyPieces === "function") {
      const hpBefore = battle.monsterHp;
      const targets = aliveEnemyPieces();
      targets.forEach(p => {
        p.hp = Math.max(0, (p.hp || 0) - splash);
        if (p.hp <= 0) p.pendingKill = true;   // 先標記，等 finalizeSplashFx 才播死亡
      });
      if (typeof syncMonsterHpFromPieces === "function") syncMonsterHpFromPieces();
      rememberLethalMonsterHud(hpBefore);
      if (targets.length) {
        battle.pendingSplashFx = (battle.pendingSplashFx || 0) + splash;
        battle.pendingSplashTrue = true;   // v1.7.12：entry.trueDamage 的落地旗標
        const detail = splashBonus > 0 ? `：基礎 ${effectiveSplashBase} ＋ 成長/連動 +${splashBonus}` : "";
        log(`合體瞬發：${cardName(a)}＋${cardName(b)} 對敵方全體濺射 ${splash} 傷害（真傷${detail}）`);
      }
    }
    // v1.4.6：演出延後——結算開場（playFieldMergeFx）才讓材料殘影飛向產物格、爆閃、產物彈出。
    //   這裡只記錄素材與佔格；資料已在上面合併，calculateDamage 用的是正確盤面。
    // v1.7.11 融合共鳴：只在地圖第 4 層（run.layer>=3）且非教學戰生效
    const fusionGate = !battle.tutorial && typeof run !== "undefined" && run && run.layer >= 3;
    if (fusionGate) {
      battle.fusionMult = Math.round((((battle.fusionMult == null) ? 1 : battle.fusionMult) + 0.2) * 100) / 100;
    }
    // 融合超載門檻：產物 (min+max) > 30（30 不觸發、31 觸發）
    if (fusionGate && (res.card.min || 0) + (res.card.max || 0) > 30) battle.pendingOverload = true;
    merged.push({
      label: `${cardName(a)}＋${cardName(b)} → ${cardName(res.card)}`,
      trueDamage: true,   // v1.7.11：合體瞬發＝真傷（繞過減傷／格擋）
      materials: footA.map(p => ({ r: p.r, c: p.c, card: a }))
        .concat(footB.map(p => ({ r: p.r, c: p.c, card: b }))),
      anchor: res.card.anchor ? { r: res.card.anchor.r, c: res.card.anchor.c } : null,
      product: res.card,
    });
    product = res.card;
    // v1.4.3：局部重繪受影響格（含八鄰域）——熔合發生在結算動畫途中，
    //        全盤 renderBattle() 會銷毀其他格正在播放的動畫節點造成閃爍
    const dirty = new Set();
    touched.forEach(p => {
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = p.r + dr, cc = p.c + dc;
        if (rr >= 0 && rr < N && cc >= 0 && cc < N) dirty.add(rr + "," + cc);
      }
    });
    // v1.5.6 修訂：v1.4.3 局部重繪契約保留——資料合併與受影響格重繪在確認
    //        當下同步完成（產物格變新卡、材料格清空）；重繪前先快照材料卡
    //        外觀，v1.7.17 起同一幀就把來源卡換成格內滑塊（.fuse-slider）留在原位，
    //        playOneFieldMergeFx 之後接手讓它朝產物格平滑滑過去。
    merged[merged.length - 1].cells = [...dirty].map(s => {
      const [r, c] = s.split(",").map(Number);
      return { r, c };
    });
    const lastMerge = merged[merged.length - 1];
    lastMerge.snaps = {};
    for (const m of lastMerge.materials) {
      const el = cellEl(m.r, m.c);
      if (el && el.innerHTML) lastMerge.snaps[m.r + "," + m.c] = el.innerHTML;
    }
    // v1.7.2 嚴格時序：重繪前先記住錨點格的「舊卡面」（含底色／描邊），
    //   滑動期間由 .fuse-hold 覆蓋層頂著舊外觀，新產物卡在底下等待；
    //   殘影到位才移除覆蓋層 → 全程只有一次卡面切換，不會原位閃爍。
    const anchorEl = lastMerge.anchor ? cellEl(lastMerge.anchor.r, lastMerge.anchor.c) : null;
    if (anchorEl) {
      const cs = (typeof window !== "undefined" && window.getComputedStyle)
        ? window.getComputedStyle(anchorEl) : null;
      const hold = {
        html: anchorEl.innerHTML || "",
        background: cs ? cs.backgroundColor : "",
        border: cs ? cs.borderTopColor : "",
        color: cs ? cs.color : "",
      };
      if (hold.html) lastMerge.hold = hold;
    }
    if (typeof renderBoardCellsAt === "function") renderBoardCellsAt(dirty);
    // v1.7.3：重繪的「同一個同步幀」立刻把舊卡面蓋回去——
    //   中間只要隔了 await／setTimeout（棋盤下沉 380ms），新卡面就會先露一幀。
    const anchorAfter = lastMerge.anchor ? cellEl(lastMerge.anchor.r, lastMerge.anchor.c) : null;
    if (anchorAfter && lastMerge.hold && anchorAfter.appendChild) {
      const holdEl = document.createElement("div");
      holdEl.className = "fuse-hold";
      holdEl.innerHTML = lastMerge.hold.html;
      if (holdEl.style) {
        if (lastMerge.hold.background) holdEl.style.background = lastMerge.hold.background;
        if (lastMerge.hold.border) holdEl.style.borderColor = lastMerge.hold.border;
        if (lastMerge.hold.color) holdEl.style.color = lastMerge.hold.color;
      }
      anchorAfter.appendChild(holdEl);
      lastMerge.holdEl = holdEl;   // 演出階段直接沿用這個引用（不重複建立）
    }
    // v1.7.17：來源卡在「確認攻擊」的同一同步幀就換成格內滑塊（.fuse-slider）留在原位——
    //   結算開場要等棋盤躺平（BOARD_DROP_MS＋100ms）才播熔合，若把殘影留到那時才建立，
    //   被打包／吸收的那張卡會先在原地消失、約半秒後才從別處冒出來（瞬移跳變）。
    //   滑塊此刻只停在原格（不掛 .fly），playOneFieldMergeFx 接手後才朝目標格滑過去。
    lastMerge.sliderEls = [];
    if (lastMerge.anchor) {
      for (const m of lastMerge.materials) {
        const dc = lastMerge.anchor.c - m.c;
        const dr = lastMerge.anchor.r - m.r;
        if (!dc && !dr) continue;   // 錨點材料本身不移動：由 .fuse-hold 頂著舊卡面
        const fromEl = cellEl(m.r, m.c);
        if (!fromEl || !fromEl.appendChild) continue;
        const key = m.r + "," + m.c;
        const ghost = document.createElement("div");
        ghost.className = "fuse-slider";
        // 快照為空時退回「重繪前」的卡面（snaps 就是重繪前抓的）——不會留下空格
        ghost.innerHTML = lastMerge.snaps[key] != null ? lastMerge.snaps[key] : "";
        if (ghost.style && typeof ghost.style.setProperty === "function") {
          ghost.style.setProperty("--fx-dx", String(dc));
          ghost.style.setProperty("--fx-dy", String(dr));
          ghost.style.setProperty("--fx-anticipation-x", dc === 0 ? "0px" : (dc > 0 ? "-2px" : "2px"));
          ghost.style.setProperty("--fx-anticipation-y", dr === 0 ? "0px" : (dr > 0 ? "-2px" : "2px"));
        }
        fromEl.appendChild(ghost);
        lastMerge.sliderEls.push({ key, el: ghost });
      }
    }
  }
  if (!merged.length) return null;
  if (typeof metaRecordFusion === "function") metaRecordFusion(merged.length);
  if (!battle.techFusionUsed && battleTechHas("draw-b", 6)) {
    battle.techFusionUsed = true;
    grantBattleTechShield(3, "餘溫微調", "Ember Buffer");
  }
  battle.fieldMergeUsed = true;
  battle.pendingMergeFx = merged.length === 1 ? merged[0] : merged;   // 單次＝舊格式，多次＝陣列
  updateHud();
  // v1.4.7 戰地熔合完成即時重算可用融合組合（只動提示面板 DOM，不碰 #board，
  //   不違反「熔合途中禁全量 renderBattle」契約；結算中面板本來就收起）
  if (typeof renderFusionHints === "function") renderFusionHints();
  return product;
}

/* ============================================================
 * 【熔合預告】（v1.4.x）放卡後即時掃描棋盤：出現「確認攻擊時會自動合成」的
 *   相鄰組合 → 立刻在日誌預告，玩家對「材料永久消失」有心理準備。
 *   戰地熔合是自動觸發的——起手就有連鎖＋增幅，第 1 場戰鬥就可能自動合出幸運草。
 *   每組配對只預告一次（battle 開場重置）；一次呼叫只播報一組，避免洗版。
 * ============================================================ */
let announcedFusionPairs = new Set();

/* ============================================================
 * 【可熔合高光】（v1.4.6）出牌階段掃描棋盤：只要這一對相鄰卡按「確認攻擊」
 *   會自動熔合，就把兩張卡的所有佔格都標成高光（CSS .cell.fuse-ready 脈動）。
 *   回傳 Set<"r,c">；battle-ui 的 buildBoardCell 直接查表加 class。
 *   條件與 tryFieldMerge 完全一致（配方／同名升級、買得起代價、每回合未用過）。
 * ============================================================ */
function fuseReadyCells() {
  const out = new Set();
  if (!battle.board || battle.fieldMergeUsed || battle.animating) return out;
  if (battle.phase === "SETTLING") return out;
  // v1.4.11：改用共用配對掃描（配方優先＋usedCells 鎖定）→ 高光＝真正會合的第一輪配對
  fieldMergePreviewPairs().forEach(p => {
    footprintOf(battle.board, p.a).forEach(cl => out.add(cl.r + "," + cl.c));
    footprintOf(battle.board, p.b).forEach(cl => out.add(cl.r + "," + cl.c));
  });
  return out;
}

function consumeResolvedBoardItems() {
  const spent = boardItemCards().filter(card => card.consumed);
  if (!spent.length) return 0;
  const spentUids = new Set(spent.filter(card => card.uid != null).map(card => card.uid));
  const isSpent = card => card && (spentUids.has(card.uid) || spent.indexOf(card) >= 0);
  const before = run.deck.length;
  run.deck = run.deck.filter(card => !isSpent(card));
  battle.hand = battle.hand.filter(card => !isSpent(card));
  const changedCells = new Set();
  for (let r = 0; r < battle.board.length; r++) {
    for (let c = 0; c < battle.board[r].length; c++) {
      if (!isSpent(battle.board[r][c])) continue;
      battle.board[r][c] = null;
      changedCells.add(r + "," + c);
    }
  }
  const removed = before - run.deck.length;
  if (removed > 0) {
    log(`${removed} 張物品卡已消耗並從牌組移除`);
    updateHud();
  }
  if (changedCells.size && typeof renderBoardCellsAt === "function") {
    renderBoardCellsAt(changedCells);
  }
  return removed;
}

function previewFieldMerge() {
  if (battle.animating || !battle.board || battle.fieldMergeUsed) return;
  // v1.4.11：改用共用配對掃描（配方優先＋usedCells 防一卡進兩組），一次報齊所有新組合
  for (const p of fieldMergePreviewPairs()) {
    const key = p.a.uid + "+" + p.b.uid;
    if (announcedFusionPairs.has(key)) continue;
    announcedFusionPairs.add(key);
    if (p.res.kind === "recipe") {
      log(`偵測到可熔合：${cardName(p.a)}＋${cardName(p.b)} → ${cardName(p.res.card)}（確認攻擊時自動合成，兩張材料會永久消失）`);
    } else {
      log(`偵測到同名融合：${cardName(p.a)}＋${cardName(p.b)}（確認攻擊時自動合成升級，兩張材料會永久消失）`);
    }
  }
}

/* ============================================================
 * 【戰地熔合預覽配對】（v1.4.11）與結算同一套規則的「第一輪」掃描結果：
 *   十字相鄰（上到下、左到右）＋配方優先＋代價買得起＋usedCells 防重複佔用
 *   ——一張卡單輪只會被鎖進第一組配對（與結算行為一致，避免預覽畫大餅：
 *   X 同時鄰 Y／Z 時只提示掃描序先配上的那一組）。
 *   高光（fuseReadyCells）、日誌預告（previewFieldMerge）、方向箭頭
 *   （battle-ui 的 refreshFuseArrows）三方共用，確保提示永不超賣。
 * ============================================================ */
function fieldMergePreviewPairs() {
  if (!battle.board || battle.fieldMergeUsed) return [];
  const N = CONFIG.gridSize;
  const raw = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      for (const [dr, dc] of [[0, 1], [1, 0]]) {   // 十字相鄰：右鄰與下鄰
        const r2 = r + dr, c2 = c + dc;
        if (r2 >= N || c2 >= N) continue;
        const a = battle.board[r][c], b = battle.board[r2][c2];
        if (!a || !b || a === b) continue;   // a === b：多格卡的兩個佔格指向同一張
        const res = findMerge(a, b);
        if (!res.ok || (res.kind !== "recipe" && res.kind !== "upgrade")) continue;
        if (res.cost) {   // 買不起的代價配方不會自動合成，也不預覽
          if (res.cost.gold && run.gold < res.cost.gold) continue;
          if (res.cost.act && run.act <= res.cost.act) continue;
        }
        raw.push({ r, c, r2, c2, dr, dc, a, b, res });
      }
    }
  }
  // 配方優先（與 findFieldMergePair 同偏好），sort 穩定 → 同級內保持掃描順序
  raw.sort((p, q) => (p.res.kind === "recipe" ? 0 : 1) - (q.res.kind === "recipe" ? 0 : 1));
  const used = new Set();   // 防重複佔用鎖定：本輪已參與融合的格子座標
  const out = [];
  for (const p of raw) {
    const cells = footprintOf(battle.board, p.a).concat(footprintOf(battle.board, p.b));
    if (cells.some(cl => used.has(cl.r + "," + cl.c))) continue;
    cells.forEach(cl => used.add(cl.r + "," + cl.c));
    out.push(p);
  }
  return out;
}

/* ============================================================
 * 【放置熔合預覽】（v1.4.5）從手牌拖曳／點選放置前，滑鼠掃過格子：
 *   「這格放這張卡」會在確認攻擊時觸發戰地熔合 → 即時回傳會被合成的
 *   那一組（材料、產物、對象卡佔格），供懸浮面板與格子高亮使用。
 *   掃描與 tryFieldMerge 完全同構（虛擬放置後跑同一套十字配對＋代價檢查），
 *   且只在「選中的那一組包含候選卡」時回報——盤上既有配對（previewFieldMerge
 *   已預告過）、買不起的代價、本回合已熔合過，都誠實回 null，不畫大餅。
 * ============================================================ */
function previewFieldFusionAt(card, r, c) {
  if (!card || battle.animating || battle.gameOver || !battle.board) return null;
  if (battle.phase === "SETTLING" || battle.fieldMergeUsed) return null;
  const chk = canPlaceAt(card, r, c);
  if (!chk.ok) return null;
  const N = CONFIG.gridSize;
  // 虛擬盤面：不動真棋盤，把候選卡放進它的形狀格
  const vb = [];
  for (let rr = 0; rr < N; rr++) {
    vb.push([]);
    for (let cc = 0; cc < N; cc++) vb[rr].push(battle.board[rr][cc]);
  }
  shapeCells(card, r, c).forEach(p => { vb[p.r][p.c] = card; });
  const pairs = [];
  for (let rr = 0; rr < N; rr++) {
    for (let cc = 0; cc < N; cc++) {
      for (const [dr, dc] of [[0, 1], [1, 0]]) {   // 十字相鄰：右鄰與下鄰
        const r2 = rr + dr, c2 = cc + dc;
        if (r2 >= N || c2 >= N) continue;
        const a = vb[rr][cc], b = vb[r2][c2];
        if (!a || !b) continue;
        // v1.5.1 敵方棋子不是融合材料（type 未定義，findMerge 會誤判成同名升級）
        if (a.owner === "enemy" || b.owner === "enemy") continue;
        const res = findMerge(a, b);
        if (!res.ok || (res.kind !== "recipe" && res.kind !== "upgrade")) continue;
        if (res.cost) {   // 買不起的代價配方不會自動合成，也不預覽
          if (res.cost.gold && run.gold < res.cost.gold) continue;
          if (res.cost.act && run.act <= res.cost.act) continue;
        }
        pairs.push({ r: rr, c: cc, a, b, res });
      }
    }
  }
  if (!pairs.length) return null;
  // 選組規則與 tryFieldMerge 一致：配方優先於同名升級，再取掃描順序第一組
  const pick = pairs.find(p => p.res.kind === "recipe") || pairs[0];
  // 只預報「包含這張候選卡」的合成；不含候選卡＝盤上既有配對會先吃掉本回合額度，
  // 候選卡本回合不會熔合，預覽它反而是誤導
  if (pick.a !== card && pick.b !== card) return null;
  const partner = pick.a === card ? pick.b : pick.a;
  const partnerCells = footprintOf(battle.board, partner);   // 對象卡的實際佔格（畫高亮用）
  return { a: pick.a, b: pick.b, res: pick.res, partner, partnerCells };
}

/* ============================================================
 * 【精英／Boss 三選一獎勵池】（v1.4.x 綠卡前期管道）
 *   純函式（讀 battle.nodeType / run.layer）：第 2 層起的精英戰利品，
 *   整組 35% 機率把其中 1 張換成隨機綠色特殊卡（基礎池無綠卡 →
 *   「整組含綠」＝35%）；Boss 與第 1 層精英維持純卡池。
 * ============================================================ */
function buildRewardPool() {
  const pool = shuffle(CARD_POOL).slice(0, 3);
  if (battle.nodeType === "elite" &&
      run.layer >= (CONFIG.greenPackFromLayer || 1) &&
      rand(100) < (CONFIG.eliteGreenChance || 35)) {
    pool[rand(pool.length)] = { type: "mech", mech: GREEN_MECHS[rand(GREEN_MECHS.length)] };
  }
  return pool;
}

/* ============================================================
 * 【棋盤物品卡結算】（v1.4.6）白色 func 卡不再走道具欄即時使用：
 *   它們現在跟其他卡一樣抽到手牌、放到棋盤上，按「確認攻擊」時分兩段套用。
 *     pre  ：會影響本次傷害計算輸入的（重擲、空間摺疊、軌道信標、點金、疾風、狙擊、破防）
 *     post ：只看結果的（治療、生命汲取、格擋、絕對反擊、吸血）
 *   疾風（battle.roundItemDouble）→ 數值型效果結算兩次。
 *   每張卡結算一次；完成本回合結算後，已打出的物品卡從牌組永久移除。
 * ============================================================ */
const ITEM_PRE_FUNCS = ["pierce", "expose", "haste", "reroll", "warp",
  "orbital_beacon", "alchemy", "alchemy_compass", "midas_touch", "time_rewind"];
const ITEM_POST_FUNCS = ["heal", "life_drain", "block", "absolute_counter", "lifesteal"];

function boardItemCards() {
  const out = [];
  if (!battle.board) return out;
  for (const row of battle.board) {
    for (const card of row) {
      if (card && card.type === "func" && out.indexOf(card) < 0) out.push(card);
    }
  }
  return out;
}

// 出牌預覽用：物品卡還躺在棋盤上、尚未按「確認攻擊」時，預覽也要看得到效果。
// 狙擊倍率取棋盤上最高的一張（與 applyBoardItems 同一條算式）。
function boardItemPierceMult() {
  let mult = 1;
  for (const it of boardItemCards()) {
    if (it.func !== "pierce") continue;
    mult = Math.max(mult, Math.round((1.5 + 0.2 * (it.level || 0)) * 10) / 10);
  }
  return mult;
}

function boardItemHas(func) {
  return boardItemCards().some(it => it.func === func);
}

function applyBoardItems(stage) {
  const items = boardItemCards();
  if (!items.length) return;
  const pass = stage === "pre" ? ITEM_PRE_FUNCS : ITEM_POST_FUNCS;
  // 疾風：先點亮雙倍旗標，讓同一波結算的其他物品卡（含疾風自己）都吃到兩倍
  if (stage === "pre" && items.some(it => it.func === "haste")) battle.roundItemDouble = true;
  const twice = !!battle.roundItemDouble;
  for (const item of items) {
    if (pass.indexOf(item.func) < 0) continue;
    // 已生效的物品卡會在完整結算結束後永久移除。
    item.consumed = true;
    const lvl = item.level || 0;
    const badge = (text, kind) => {
      if (item.anchor && typeof floatBoardBadge === "function") {
        floatBoardBadge(item.anchor.r, item.anchor.c, text, kind || "special");
      }
    };
    switch (item.func) {
      case "heal": {
        const desper = run.act <= (CONFIG.desperActLow || 15);
        let amt = (15 + 8 * lvl) * (desper ? 2 : 1) * (twice ? 2 : 1);
        run.act += amt;
        if (desper) { battle.shield += 10; addShieldAura(); }
        updateBattleBars(); updateHud(); flashHpGreen();
        floatNumber("player-avatar", "+" + amt, "heal");
        badge("💊+" + amt, "special");
        log(`治療：回復 ${amt} 行動值${desper ? "（殘血急救 ×2，並獲得 10 護盾）" : ""}`);
        break;
      }
      case "pierce":
        battle.roundPierceMult = Math.round((1.5 + 0.2 * lvl) * 10) / 10;
        badge("×" + battle.roundPierceMult, "mult");
        log(`狙擊：本回合總傷害 ×${battle.roundPierceMult}，並無視怪物減傷！`);
        break;
      case "block":
        battle.roundBlock = true;
        addShieldAura();
        badge("🛡", "special");
        log("格擋：本回合怪物攻擊將被抵擋！");
        break;
      case "haste":
        battle.roundItemDouble = true;
        drawCards(2 * (twice ? 2 : 1));
        badge("🌬️×2", "special");
        log(`疾風：抽 ${2 * (twice ? 2 : 1)} 張牌，本回合物品卡效果結算兩次！`);
        break;
      case "lifesteal":
        battle.roundLifesteal = true;
        flashHpGreen();
        badge("🩸", "special");
        log("吸血：本回合傷害的 50% 將轉為回復");
        break;
      case "expose":
        battle.roundExpose = true;
        addExposeMark();
        badge("🔻+30%", "special");
        log("破防：怪物本回合攻擊 -50%，且受到傷害 +30%");
        break;
      case "reroll": {
        const roll = (c) => {
          if (c && c.type === "number" && !["mirror", "omni_mirror", "dimension_mirror"].includes(c.dice)) {
            c.value = rollCardValue(c);
          }
        };
        battle.hand.forEach(roll);
        battle.board.forEach(row => row.forEach(roll));
        const extra = Math.min(3, 1 + lvl);
        drawCards(extra);
        badge("🎲", "special");
        log(`命運重擲：全部數字卡重新擲骰，並抽 ${extra} 張牌`);
        break;
      }
      case "warp":
        battle.warpActive = true;
        battle.warpAdd = 2 * lvl;
        badge("🌀", "special");
        log(`空間摺疊：本回合所有機制卡判定擴為全棋盤${lvl ? `（全場數字 +${2 * lvl}）` : ""}`);
        break;
      case "alchemy": {
        let idx = -1, low = Infinity;
        battle.hand.forEach((c, k) => {
          if (c.type === "number" && c.value < low) { low = c.value; idx = k; }
        });
        if (idx < 0) { log("點金術：手牌沒有數字卡可以轉化"); break; }
        const victim = battle.hand.splice(idx, 1)[0];
        run.deck = run.deck.filter(c => c.uid !== victim.uid);
        const gains = Math.round(victim.value * (4 + lvl)) * (twice ? 2 : 1);
        run.gold += gains;
        updateHud();
        badge("🪙+" + gains, "special");
        log(`點金術：移除 ${victim.value} 點數字卡，獲得 ${gains} 金幣`);
        break;
      }
      case "absolute_counter":
        battle.roundBlock = true;
        battle.roundReflect = true;
        addShieldAura();
        badge("🛡⚔", "special");
        log("絕對反擊：本回合怪物攻擊將被完全抵擋並反彈給怪物！");
        break;
      case "life_drain":
        run.act += 15 * (twice ? 2 : 1);
        updateBattleBars(); updateHud(); flashHpGreen();
        floatNumber("player-avatar", "+" + 15 * (twice ? 2 : 1), "heal");
        battle.roundLifesteal = true;
        battle.roundShieldOverflow = true;
        badge("🩸+15", "special");
        log("生命汲取：回復行動值，本回合傷害的 50% 轉為回復（溢出轉護盾）");
        break;
      case "orbital_beacon": {
        const gain = 8 * (twice ? 2 : 1);
        battle.board.forEach(row => row.forEach(c => {
          if (c && c.type === "number") c.value = Math.round((c.value || 0) + gain);
        }));
        battle.warpActive = true;
        badge("📡+" + gain, "special");
        log(`軌道打擊信標：全場數字卡 +${gain}，本回合機制卡判定全棋盤`);
        break;
      }
      case "time_rewind":
        battle.hand.forEach(c => battle.discardPile.push(c));
        battle.hand = [];
        drawCards(currentHandSize());
        badge("⏳", "special");
        log("時間回溯：重抽全部手牌並抽滿");
        break;
      case "alchemy_compass": {
        let sum = 0;
        battle.hand.forEach(c => {
          if (c.type === "number" && c.max != null) { c.value = c.max; sum += c.max; }
        });
        run.gold += sum * 2;
        updateHud();
        badge("🧭+" + sum * 2, "special");
        log(`煉金羅盤：手牌數字卡全部重擲為最大值，獲得 ${sum * 2} 金幣`);
        break;
      }
      case "midas_touch": {
        let removed = null;
        let idx = -1, low = Infinity;
        battle.hand.forEach((c, k) => {
          if (c.type === "number" && c.value < low) { low = c.value; idx = k; }
        });
        if (idx >= 0) removed = battle.hand.splice(idx, 1)[0];
        if (removed) run.deck = run.deck.filter(c => c.uid !== removed.uid);
        run.gold += 40;
        run.act += 10;
        updateHud(); updateBattleBars();
        badge("🪙+40", "special");
        log(`點石成金：${removed ? "移除「" + cardName(removed) + "」" : "手牌沒有數字卡"}，獲得 40 金幣並回復 10 行動值`);
        break;
      }
      default:
        break;
    }
    const fdef = FUNC_CARDS[item.func];
    log(`${fdef ? fdef.name : "物品卡"} 已使用，完成結算後永久移除`);
  }
}

/* ============================================================
 * 【確認攻擊的站定節拍】（v1.5.4）
 *   按下確認攻擊後的第一拍不是熔合、也不是光球，而是「放下棋盤站定」：
 *   棋盤整塊往下沉、手牌收折、敵棋依原欄位跳出並排站到棋盤後方。
 *   等 BOARD_DROP_MS（250ms）走完，才播戰地熔合與齊射光球——光球飛向的
 *   是「已經站好」的怪物立繪，而不是還在跳出的盤內位置。
 *   節拍放在結算管線（runAttackSettlement）開頭，動畫世代與結算鎖都已在
 *   同步段成立，所以連點防呆與既有時序契約完全不變。
 * ============================================================ */
const BOARD_DROP_MS = 280;

async function confirmAttack() {
  if (!battle.active || battle.animating || battle.gameOver) return;
  if (settlementBusy()) return;   // 上一條結算管線還沒收尾：連點直接忽略（不排隊）
  const placed = battle.board.flat().filter(Boolean).length;
  if (placed === 0) { log("請先放至少一張卡！"); return; }
  if (typeof playLiftPulse === "function") playLiftPulse(battle.nodeType === "boss" ? "boss" : "attack");
  tutorialEvent("confirm");
  // v1.4.5 放置預覽面板固定在 body 上：進結算前先收
  if (typeof hideFieldFusePreview === "function") hideFieldFusePreview();
  // v1.5.4：先「放下站定」再熔合轟擊——還沒放下棋盤就先切成交鋒舞台。
  //   狀態切換本身同步完成（手牌／棋盤資料不受影響），站定節拍（250ms）放在
  //   結算管線開頭，等棋盤下沉、手牌收折、敵棋跳出並排站到棋盤後方，
  //   之後才播戰地熔合與齊射光球（飛向已站好的怪物立繪）。
  if (typeof setBoardLift === "function" && (typeof isBoardDown !== "function" || !isBoardDown())) {
    setBoardLift(false);
  }
  // v1.5.0 一鏡到底：沒有觀戰鏡頭可切，結算直接在正面 5×5 主戰場演出
  resetDamageShown("結算中…");
  battle.fusionMult = 1;   // v1.7.11：每回合從 1.0 起算，熔合成功才累加

  battle.round++;
  log(`—— 第 ${battle.round} 回合 ——`);
  // 過載蓄力骰：自動引爆（保留滿 2 回合還在手牌 → 自己飛上棋盤 ×3）
  autoDetonatePrimedCharges();
  // 戰地熔合：相鄰兩卡符合配方 → 自動合成進階卡（產物參與本次結算）
  tryFieldMerge();
  if (battle.pendingMergeFx && typeof playLiftPulse === "function") playLiftPulse("merge");
  // v1.4.6：棋盤上的白色物品卡——先套用會改變傷害計算輸入的效果（重擲／摺疊／信標／狙擊／破防…）
  applyBoardItems("pre");
  const result = calculateDamage(battle.board, {
    warp: battle.warpActive,
    warpAdd: battle.warpAdd || 0,
  });

  // v1.8.x 起手聖物：精密準星——當回合只打 1 張數字卡 → 直接點亮狙擊 ×1.5
  {
    const numOnBoard = battle.board.flat().filter(c => c && c.type === "number").length;
    if (hasRelic("scope") && numOnBoard === 1 && !(battle.roundPierceMult > 1) && result.total > 0) {
      battle.roundPierceMult = 1.5;
      log("精密準星：本回合只打 1 張數字牌，觸發狙擊 ×1.5");
    }
  }
  // 道具（狙擊）：本回合總傷害乘算，差額以「額外一擊」送出（逐張數字不受影響）
  if (battle.roundPierceMult > 1 && result.total > 0) {
    const before = result.total;
    result.pierceBonus = Math.max(1, Math.round(before * (battle.roundPierceMult - 1)));
    result.total += result.pierceBonus;
    log(`狙擊：總傷害 ×${battle.roundPierceMult}（${before} → ${result.total}）`);
  }
  // 不屈共鳴（v1.4.6 行動值無上限 → 改固定門檻）：行動值 ≤15 全體 ×1.5、≤8 ×2
  //   乘出的差額以「追加一擊」送出（面板看得到來源，逐張數字不受影響）
  {
    const desperMult = run.act <= (CONFIG.desperActCritical || 8) ? 2
      : (run.act <= (CONFIG.desperActLow || 15) ? 1.5 : 1);
    result.desperation = desperMult > 1 ? Math.max(1, Math.round(result.total * (desperMult - 1))) : 0;
    if (result.desperation > 0) {
      result.total += result.desperation;
      log(`不屈共鳴 ×${desperMult}：行動值見底，追加 ${result.desperation} 傷害！`);
    }
  }
  // 破防（易傷）：怪物本回合受到的傷害 +30%，同樣以「額外一擊」送出
  if (battle.roundExpose && result.total > 0) {
    result.vulnerable = Math.max(1, Math.round(result.total * 0.3));
    result.total += result.vulnerable;
    log(`破防：怪物本回合受到傷害 +30%，追加 ${result.vulnerable} 傷害！`);
  }
  // v1.8.x 起手聖物：貪婪天平（每 50G 每擊 +1，上限 +6）
  if (hasRelic("scale") && result.total > 0) {
    const perHit = Math.min(6, Math.floor((run.gold || 0) / 50));
    const hits = battle.board.flat().filter(c => c && c.type === "number").length;
    const add = perHit * hits;
    if (add > 0) {
      result.goldBonus = add;
      result.total += add;
      log(`貪婪天平：${run.gold}G → 每擊 +${perHit}，追加 ${add} 傷害`);
    }
  }
  // v1.8.x 起手聖物：空明念珠（牌庫 ≤ 10 張 → 傷害 ×1.25）
  if (hasRelic("beads") && result.total > 0 && (run.deck || []).length <= 10) {
    const before = result.total;
    result.total = Math.round(before * 1.25);
    result.beadsBonus = result.total - before;
    log(`空明念珠：牌庫 ${run.deck.length} 張 ≤ 10，傷害 ×1.25（${before} → ${result.total}）`);
  }
  // v1.8.x 起手聖物：碎裂戰徽（HP ≤ 50% → 常駐不屈 ×1.5）
  if (hasRelic("shard") && result.total > 0) {
    const maxAct = run.maxAct || CONFIG.playerMaxAct || 50;
    if (run.act <= maxAct * 0.5) {
      const before = result.total;
      result.total = Math.round(before * 1.5);
      result.shardBonus = result.total - before;
      log(`碎裂戰徽：HP ≤ 50%，不屈 ×1.5（${before} → ${result.total}）`);
    }
  }
  // 局內聖物：結算階段鉤子（超導線圈追加傷害、吸血鬼懷錶回復行動值）——
  // 在動畫播放前定案，面板與逐擊演出才看得到聖物的貢獻
  // v1.7.11 融合共鳴：只在地圖第 4 層（run.layer>=3）且非教學戰生效
  {
    const resonance = battle.fusionMult || 1;
    if (resonance > 1 && !battle.tutorial && typeof run !== "undefined" && run && run.layer >= 3 && result.total > 0) {
      const beforeTotal = result.total;
      const delta = Math.round(result.total * resonance) - result.total;
      result.total += delta;
      result.resonance = delta;   // v1.7.12：不只是面板數字——差額會併入 extra 真的打出去
      log(`融合共鳴 ×${resonance.toFixed(1)}（${beforeTotal} → ${result.total}）`);
    }
  }
  relicsOnDamagePhase(result);
  // v1.4.6：物品卡的第二段效果（治療／吸血／格擋／絕對反擊…）——放在傷害數字定案之後，
  // 避免治療把「不屈共鳴」的殘血加成吃掉
  applyBoardItems("post");
  // 狂暴重疊：同一張數字卡有多個狂暴來源才反噬。
  if (result.berserkStacked) {
    battle.roundBerserkStack = true;
    log("狂暴重疊：這回合怪物攻擊 +50%！");
  }
  for (const n of result.numbers) {
    if (n.value !== n.raw) log(`　數字卡 ${n.raw} → ${n.value}`);
  }

  await playAttackAnimation(result);
}

/* ============================================================
 * 【怪物回合開始機制】毒／冰凍／詛咒／虛空
 *   每回合開始（含第一回合）呼叫一次；回傳 true 表示玩家倒下
 *   （行動值歸零不再直接倒下：仍可打完該回合，目前一律回傳 false）
 * ============================================================ */
function abyssBattleAmount(index) {
  return typeof metaBattleEdictAmount === "function" ? metaBattleEdictAmount(index) : 0;
}

// 凍格已有落子、破冰與存檔支援；從空格輪轉挑選，不消耗 RNG。
function grantBattleTechShield(amount, zh, en) {
  if (amount <= 0) return;
  battle.shield = (battle.shield || 0) + amount;
  log(battleTechText(`${zh}：+${amount} 護盾。`, `${en}: +${amount} shield.`));
}

function applyBattleTechCounterDefense(incoming) {
  if (battle.nodeType === "boss" && incoming >= 8 && battleTechHas("def-apex-a", 25)) {
    incoming = Math.max(1, Math.round(incoming * 0.85));
  }
  const net = incoming - (battle.shield || 0);
  const threshold = (run.maxAct || CONFIG.playerMaxAct) / 4;
  if (!battle.techBulwarkUsed && run.act > 0 && net > 0 && run.act - net <= threshold && battleTechHas("def-core")) {
    battle.techBulwarkUsed = true;
    grantBattleTechShield(6, "終焉急救壁壘", "Abyssal Bulwark");
  }
  return incoming;
}

function tryTechLastEmber() {
  if (run.techLastEmberUsed || battle.techLastEmberActive || !battleTechHas("def-apex-b", 25)) return false;
  run.techLastEmberUsed = true;
  run.act = 0;
  battle.techLastEmberActive = true;
  battle.lastStandUsed = true;
  battle.lastStand = true;
  updateBattleBars();
  log(battleTechText("餘燼燈火守護：保留最後一回合；若未擊殺，冒險將結束。",
    "Last Ember Save: one final round. Defeat the enemy now or the run will end."));
  return true;
}

function applyAbyssBlockedCells() {
  const count = Math.min(4, abyssBattleAmount(3));
  if (!count || !battle.board) return;
  const free = [];
  for (let r = 0; r < battle.board.length; r++) {
    for (let c = 0; c < battle.board[r].length; c++) {
      const key = r + "," + c;
      if (!battle.board[r][c] && !enemyAt(r, c) && !battle.frozenCells.has(key)) free.push(key);
    }
  }
  const sealCount = Math.min(count, Math.max(0, free.length - 1));
  if (!sealCount) return;
  const offset = (battle.round + Math.max(0, run.layer || 0)) % free.length;
  const sealed = new Set(Array.from({ length: sealCount }, (_, i) => free[(offset + i) % free.length]));
  if (!battle.techGridReliefUsed && sealed.size && battleTechHas("draw-apex-b", 25)) {
    const isolated = [...sealed].find(key => {
      const [r, c] = key.split(",").map(Number);
      const neighbors = [`${r - 1},${c}`, `${r + 1},${c}`, `${r},${c - 1}`, `${r},${c + 1}`];
      return neighbors.every(neighbor => !sealed.has(neighbor) && !battle.frozenCells.has(neighbor));
    });
    sealed.delete(isolated ?? sealed.values().next().value);
    battle.techGridReliefUsed = true;
    log(battleTechText("清格共鳴：免除一格戒律封格。", "Grid Relief: spared one cell from the edict seal."));
  }
  for (const key of sealed) battle.frozenCells.add(key);
}

function abyssNormalDamage(damage) {
  if (damage <= 0 || battle.tutorial || battle.roundPierceMult > 1 || battle.monsterConfig?.abyssRules !== 1) return damage;
  const relicPenalty = run.relics?.length ? abyssBattleAmount(9) / 100 : 0;
  return Math.max(1, Math.round(damage * (1 - relicPenalty) / (battle.monsterConfig.abyssArmor || 1)));
}

function abyssDrawPenalty() {
  return battle.round >= 1 && (battle.round - 1) % 4 < Math.min(3, abyssBattleAmount(5)) ? 1 : 0;
}

function abyssReducedReward(value, index) {
  if (value <= 0) return 0;
  const penalty = Math.min(100, Math.max(0, abyssBattleAmount(index)));
  return penalty ? Math.max(1, Math.round(value * (1 - penalty / 100))) : value;
}

function applyMonsterRoundStart() {
  battle.placedThisRound = 0;
  battle.hourglassUsed = false;
  if (battle.round === 0) {
    if (battleTechHas("draw-base")) drawCards(1);
    if (battleTechHas("def-base")) battle.shield = (battle.shield || 0) + 8;
    if (battle.nodeType === "boss" && battleTechHas("def-a")) grantBattleTechShield(6, "迎戰姿態", "Boss Stance");
  } else if (battle.shield > 0 && battleTechHas("def-b")) {
    grantBattleTechShield(Math.min(3, battle.shield, Math.max(0, 12 - battle.shield)), "晶壁餘盾", "Residual Aegis");
  }
  if (!battle.frozenCells) battle.frozenCells = new Set();
  battle.frozenCells.clear();
  // 雙特性：逐一套用每個特性的回合開始效果（主特性＋第 3 輪起的附加特性）
  const traits = [monsterTrait(), battle.monsterExtraTrait]
    .filter((t, i, arr) => t && t !== "none" && arr.indexOf(t) === i);
  const def = MONSTER_TYPES[battle.monsterType];

  for (const t of traits) {
    if (t === "none") continue;

    if (t === "frost") {
      // v1.5.0 敵棋站上棋盤：凍結格避开敵棋佔格（凍敵棋格是浪費一回合）
      let r = 0, c = 0;
      for (let tries = 0; tries < 25; tries++) {
        r = rand(CONFIG.gridSize); c = rand(CONFIG.gridSize);
        if (!(typeof enemyAt === "function" && enemyAt(r, c))) break;
      }
      battle.frozenCells.add(r + "," + c);
      log(`${def.name}：凍結第 ${r + 1} 列、第 ${c + 1} 行，本回合不能放卡`);
    } else if (t === "curse") {
      // 詛咒卡最多 3 張（手牌＋棄牌＋抽牌堆合計），避免無限累積
      const curseCount = battle.hand.filter(c => c.type === "curse").length +
        battle.discardPile.filter(c => c.type === "curse").length +
        battle.drawPile.filter(c => c.type === "curse").length;
      if (curseCount < 3 && battle.hand.length < currentHandSize() + 2) {
        battle.hand.push({ uid: uidSeq++, type: "curse", value: 0, level: 0, temp: true });
        log(`${def.name}：1 張詛咒卡塞入手牌（佔位、無傷害）`);
      }
    } else if (t === "poison") {
      const dmg = 3;
      const wasAct = run.act;
      run.act = Math.max(0, run.act - dmg);
      updateBattleBars(); updateHud();
      floatNumber("player-avatar", "-" + dmg, "hurt");
      log(`${def.name}：毒侵蝕 ${dmg} 行動值（無視格擋與護盾）`);
      if (run.act <= 0 && wasAct > 0) {
        // 不屈（每場限 1 次）：第一次歸零 → 最後一搏；第二次歸零 → 直接倒下
        if (battle.lastStandUsed) {
          if (!tryTechLastEmber()) {
            releaseSettlementLock();
            endRun(false);
            return true;
          }
        } else {
          battle.lastStandUsed = true;
          battle.lastStand = true;
          updateBattleBars();
          log("不屈！行動值見底——把握最後一擊，這回合打不死怪物就會失敗");
        }
      }
    } else if (t === "void") {
      const nums = battle.hand.filter(c => c.type === "number");
      if (nums.length) {
        const victim = nums[rand(nums.length)];
        victim.value = Math.max(1, Math.ceil((victim.value || 1) / 2));
        log(`${def.name}：手牌「${cardName(victim)}」數值減半 → ${victim.value}`);
      }
    }
  }
  applyAbyssBlockedCells();
  return false;
}

// 對外入口：直接播放結算（v1.3.6 起沒有總時長上限，不再壓縮、不再截斷）
/* ============================================================
 * 【結算狀態鎖】（v1.4.x）battle.phase 是唯一權威來源：
 *   PLANNING（出牌）→ SETTLING（結算管線獨佔棋盤）→ 結束時釋放。
 *   連點「確認攻擊」或結算途中切換鏡頭，都不會讓第二條管線同時改棋盤。
 *   自我修復：若外部已把動畫鎖清掉（battle.animating=false）但狀態還停在
 *   SETTLING（例如除錯主控台或測試直接解鎖），視為上一條管線已收尾。
 * ============================================================ */
function settlementBusy() {
  if (battle.phase !== "SETTLING") return false;
  if (battle.animating) return true;
  battle.phase = "PLANNING";
  return false;
}

// v1.7.3：覆蓋層殘留清理（異常中斷、開新戰鬥、回到佈陣都會走到 setResolving(false)）
function clearFuseHolds() {
  const boardEl = (typeof document !== "undefined" && document) ? document.getElementById("board") : null;
  if (!boardEl || !boardEl.querySelectorAll) return;
  const els = boardEl.querySelectorAll(".fuse-hold");
  for (let i = 0; i < els.length; i++) if (els[i] && els[i].remove) els[i].remove();
}

// v1.4.3：結算鎖的 UI 面——#battle-view 加上 .is-resolving（pointer-events:none）。
//   結算演出途中玩家不能拖棋盤卡／點手牌／按確認（防誤觸與狀態錯亂）；
//   「可看不可動」：棋盤偷看層（#board-catcher）與眼睛鈕（#eye-btn）保留 auto，
//   想看怪物陣型隨時可切鏡頭，但所有會動到盤面的操作全部鎖死（CSS 層契約）
function setResolving(on) {
  if (!on) {
    clearFuseHolds();          // v1.7.3：解鎖／開新戰鬥時掃掉殘留覆蓋層
    bumpFuseFxGen();           // v1.7.15：解除結算鎖＝本輪演出結束／中斷，舊演出的 await 續行與計時器立即失效
  }
  const host = document.getElementById("battle-view");
  if (host && host.classList) host.classList.toggle("is-resolving", !!on);
}

function releaseSettlementLock() {
  clearFuseHolds();   // v1.7.3：保險，結算收尾不留舊卡面覆蓋層
  battle.animating = false;
  battle.phase = "PLANNING";
  setResolving(false);
  clearBattleFx();   // 回到佈陣鏡頭前清掉殘留光球／跳字／高亮
}

/* ============================================================
 * 【融合演出世代鎖】（v1.7.15）快速連續融合／中途清場時，舊演出的資料
 *   不得再改到新一輪的棋盤：
 *   battle.fuseFxGen 在每次融合演出開演、以及 clearBattleFx／setResolving(false)
 *   時遞增。await 之後與收尾計時器都先比對世代，過期就停手並自我清理，
 *   不會把新一輪的 .fuse-impact／光暈環提前收掉，也不會把焦點收斂留在畫面上。
 * ============================================================ */
function bumpFuseFxGen() {
  battle.fuseFxGen = (battle.fuseFxGen || 0) + 1;
  return battle.fuseFxGen;
}
function fuseFxStale(gen) {
  return !battle || battle.fuseFxGen !== gen;
}
// v1.7.17：節點是否還掛在棋盤上（測試沙盒用 parent 記錄父節點，瀏覽器用 parentNode／isConnected）。
//   滑塊是「確認當下預掛、演出時沿用」的長命節點，中途被重繪／清場後必須補掛而不是用壞引用。
function fuseNodeAttached(el) {
  if (!el) return false;
  if (el.isConnected != null) return !!el.isConnected;
  if (el.parentNode) return true;
  if (el.parent && el.parent.children) return el.parent.children.indexOf(el) >= 0;
  return false;
}

/* ============================================================
 * 【戰地熔合演出】（v1.4.6／v1.7.15 節奏優化）結算開場、棋盤躺平之後才播：
 *   ⓪ 材料格蓄力亮點（.fuse-charge）＋收束軌跡（.fuse-track）顯影——
 *      先看清楚「哪幾格要合、往哪一格收」，卡片不會原位直接消失或瞬移跳變
 *   ① 材料殘影沿軌跡滑向產物格收束（.fuse-slider.fly，純平移不變形）
 *   ② 熔合光環爆閃（fxMergeBurst）＋材料格閃金（.fuse-flash）
 *   ③ 產物格撞擊彈起（.fuse-impact：微幅放大＋輕量震動後回彈）
 *      ＋光暈收尾（.fuse-settle-ring）＋「融合！」跳字（.fuse-float-txt）
 *   演出期間不對周邊 UI 壓暗或加暗角（v1.7.16：灰屏特效整組移除）。
 *   資料在 confirmAttack 就已合併（calculateDamage 要用），這裡純演出。
 * ============================================================ */
async function playFieldMergeFx() {
  // v1.4.6：一次結算可能同時合出多組（盤面上每組相鄰配方都會合成）
  // v1.5.6：改為「依序逐組」播放滑動合併（每組間隔 80ms），玩家看得清每張牌怎麼滑過去合體
  // v1.7.15：整段演出共用同一個融合世代，中途清場／新結算接手時舊演出自動停手。
  const raw = battle.pendingMergeFx;
  if (!raw) return;
  battle.pendingMergeFx = null;
  const list = Array.isArray(raw) ? raw : [raw];
  const gen = bumpFuseFxGen();
  clearFuseImpactCells();   // 上一輪殘留的彈起 scale 先收乾淨，重播與量測都從頭開始
  for (let i = 0; i < list.length; i++) {
    await playOneFieldMergeFx(list[i], i, list.length, gen);
    if (fuseFxStale(gen)) break;   // 中途清場／換場：不再播下一組
    if (i < list.length - 1) await animSleep(80);
  }
}

// v1.5.6 滑動合併：材料殘影（fuse-slider）掛在材料格「格內」、滿格鎖定尺寸，
// translate3d 純直線平移（零 scale、零擠壓）滑向產物格；tryFieldMerge 已在確認
// 當下完成局部重繪（v1.4.3 契約），殘影是滑入產物格的收束演出。位移以
// 格數差 × 單格步進 54px（48px 格＋6px gap）表示，不依賴 rect 量測。
const FUSE_SLIDE_MS = 150;
const FUSE_MAGNET_MS = 180;
// v1.7.15：起飛前的蓄力定格——材料格亮起、收束軌跡顯影，讓「往哪一格收」看得清楚；
//   快速結算時依 settleSpeedFactor 等比縮短，不拖住整體節奏。
const FUSE_CHARGE_MS = 90;
// v1.7.15：收束軌跡長度換算用的單格步進（48px 格＋6px gap），與 fuse-slider 位移一致
const FUSE_STEP_PX = 54;
// v1.7.13（D1）：撞擊彈起時長——與 css 的 mergeImpactPop .34s 對齊，
//   避免快速結算時計時器比動畫晚收，getBoundingClientRect() 量到縮放中的格子。
const FUSE_IMPACT_MS = 340;
const FUSE_MERGE_SURGE_MS = 480;
// v1.7.15：光暈收尾（fuse-settle-ring）——與 CSS fuseSettleRing .56s 對齊；
//   時間到由 JS 收掉節點，clearBattleFx 亦會掃掉，不殘留到下一回合。
const FUSE_SETTLE_MS = 560;
// v1.7.17：抵達目標卡牌後的收束消隱時長——與 CSS .fuse-slider.land 的 .12s 對齊
const FUSE_LAND_MS = 120;
// v1.8.x 高潮回饋包：撞擊瞬間的微頓幀，以及延後真傷結算的拍點間隔
const FUSE_HITSTOP_MS = 90;
const SPLASH_BEAT_MS = 140;

async function playOneFieldMergeFx(info, index, total, gen) {
  const anchor = info.anchor;
  // v1.7.14：覆蓋層引用先取——即使錨點缺失（產物被擠到手牌／多格產物放不下）也要收掉，
  //   否則舊卡面會永遠蓋住格子，玩家看到的就是「合成後還停在舊點數」。
  const holdEl = info.holdEl || null;
  // v1.5.6：動畫一啟動立刻移除所有融合提示箭頭（半透明箭頭不得壓在演出上）
  if (typeof clearFuseArrows === "function") clearFuseArrows();
  if (!anchor) {
    if (holdEl && holdEl.remove) holdEl.remove();
    return;
  }

  // 每個材料佔格各掛三樣東西（同一個同步幀、共用同一組格差）：
  //   ① .fuse-charge 蓄力亮點  ② .fuse-track 收束軌跡  ③ .fuse-slider 殘影滑塊
  // v1.7.17：滑塊多半已在 tryFieldMerge 的同一同步幀預掛在來源格（等待棋盤躺平時就在原位），
  //   這裡優先沿用；只有被中途重繪／清掉或外部直接呼叫時才在現場補一份。
  const boardEl = document.getElementById("board");
  const preSlides = new Map();
  ((info.sliderEls) || []).forEach(s => {
    if (s && s.el && fuseNodeAttached(s.el)) preSlides.set(s.key, s.el);
  });
  const slides = [];
  const extras = [];      // v1.7.15：軌跡節點，抵達／中斷時一起收掉
  const chargeEls = [];   // v1.7.15：掛了蓄力 class 的材料格
  const liftHosts = [];   // v1.7.17：滑行期間要抬高層級的來源格
  const cleanupLocal = () => {
    slides.forEach(s => { if (s && s.remove) s.remove(); });
    extras.forEach(t => { if (t && t.remove) t.remove(); });
    chargeEls.forEach(el => { if (el && el.classList) el.classList.remove("fuse-charge"); });
    liftHosts.forEach(el => { if (el && el.classList) el.classList.remove("fuse-lifting"); });
    if (holdEl && holdEl.remove) holdEl.remove();
  };
  for (const m of (info.materials || [])) {
    if (!boardEl || !boardEl.children) break;
    const fromEl = boardEl.children[m.r * CONFIG.gridSize + m.c];
    if (!fromEl || !fromEl.appendChild) continue;
    const key = m.r + "," + m.c;
    // 先取卡面快照再掛軌跡，innerHTML 才不會把軌跡節點一起克隆進殘影
    const snapHtml = (info.snaps && info.snaps[key] != null) ? info.snaps[key] : (fromEl.innerHTML || "");
    const dc = anchor.c - m.c;
    const dr = anchor.r - m.r;
    // ① 蓄力亮點：材料格先亮起（格心迸出小金點），卡片不會「原位直接消失」
    if (fromEl.classList) {
      fromEl.classList.add("fuse-charge");
      chargeEls.push(fromEl);
    }
    // ② 收束軌跡：材料格中心 → 產物格中心的亮線；方向／長度由格差換算，不量 rect
    //   （錨點本身也是材料佔格之一：位移 0 的那張卡不畫零長度軌跡）
    if (dc !== 0 || dr !== 0) {
      const track = document.createElement("div");
      track.className = "fuse-track";
      if (track.style && typeof track.style.setProperty === "function") {
        track.style.setProperty("--fx-rot", Math.round(Math.atan2(dr, dc) * 180 / Math.PI) + "deg");
        track.style.setProperty("--fx-len", Math.round(Math.sqrt(dc * dc + dr * dr) * FUSE_STEP_PX) + "px");
      }
      fromEl.appendChild(track);
      extras.push(track);
      // ③ 殘影滑塊：整組同 delta 平移，朝同一錨點收束，保持原本隊形
      let ghost = preSlides.get(key) || null;
      if (!ghost) {
        ghost = document.createElement("div");
        ghost.className = "fuse-slider";
        ghost.innerHTML = snapHtml;
        if (ghost.style && typeof ghost.style.setProperty === "function") {
          ghost.style.setProperty("--fx-dx", String(dc));
          ghost.style.setProperty("--fx-dy", String(dr));
          ghost.style.setProperty("--fx-anticipation-x", dc === 0 ? "0px" : (dc > 0 ? "-2px" : "2px"));
          ghost.style.setProperty("--fx-anticipation-y", dr === 0 ? "0px" : (dr > 0 ? "-2px" : "2px"));
        }
        fromEl.appendChild(ghost);
      }
      slides.push(ghost);
      // v1.7.17：飛越相鄰格時把來源格層級抬高（.fuse-lifting），避免被鄰格卡面／邊框蓋住
      if (fromEl.classList) liftHosts.push(fromEl);
    }
  }
  // v1.7.3：覆蓋層已在 tryFieldMerge 的同一同步幀掛好，這裡只取引用（不重建、不重掛）
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("pickup");
  // 強制重繪後過渡才啟動（測試沙盒沒有 rAF → setTimeout 退場）
  await new Promise(res => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => requestAnimationFrame(() => res()));
    } else setTimeout(res, 32);
  });
  chargeEls.forEach(el => { if (el.classList) el.classList.add("fuse-drop-settle"); });
  await animSleep(90);
  chargeEls.forEach(el => { if (el.classList) el.classList.remove("fuse-drop-settle"); });
  if (fuseFxStale(gen)) { cleanupLocal(); return; }
  // v1.7.15：蓄力定格——亮點綻開、軌跡顯影後才起飛
  await animSleep(FUSE_CHARGE_MS);
  if (fuseFxStale(gen)) { cleanupLocal(); return; }   // 中途清場／新結算接手：自我清理後停手
  liftHosts.forEach(el => { if (el.classList) el.classList.add("fuse-lifting"); });
  slides.forEach(s => { if (s.classList) s.classList.add("fly"); });
  await animSleep(FUSE_SLIDE_MS);
  await animSleep(FUSE_MAGNET_MS - FUSE_SLIDE_MS);
  if (fuseFxStale(gen)) { cleanupLocal(); return; }
  // v1.7.17：抵達目標卡牌後先「微縮＋淡出」收束消隱，再切換目標卡數值——
  //   不讓滑塊在到位瞬間硬切消失，也不讓目標卡的回彈早於移動結束。
  slides.forEach(s => { if (s && s.classList) s.classList.add("land"); });
  await animSleep(FUSE_LAND_MS);
  if (fuseFxStale(gen)) { cleanupLocal(); return; }
  // v1.7.2：到位瞬間一次收乾淨——殘影、舊卡面覆蓋層、預覽箭頭、軌跡全部 remove()，
  //   底下就是唯一一份產物卡（重繪已在確認當下完成），不再二次重建造成卡面閃爍，
  //   也不會出現舊圖示與「+6」徽章疊在同一格。
  cleanupLocal();
  if (typeof clearFuseArrows === "function") clearFuseArrows();
  fxMergeBurst();
  // v1.8.x 高潮回饋包：撞擊瞬間 90ms 微頓幀，讓「合體」有重量感（不 await，不阻斷操作）
  if (typeof hitstop === "function") hitstop(FUSE_HITSTOP_MS);
  // v1.4.13：融合爆閃配上音頻——v1.5.6 起用專屬上行琶音 fuse（原為 crit）
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("fuse");
  if (anchor) {
    // v1.8.x 流暢度：先「全部摘 class」再一次強制 reflow，最後「全部掛 class」——
    //   原本每個佔格各自 remove→offsetWidth→add，一格一次強制重排（多格產物最多 5 次）。
    const targets = [{ r: anchor.r, c: anchor.c }];
    if (info.product) shapeCells(info.product, anchor.r, anchor.c).forEach(p => targets.push(p));
    targets.forEach(p => {
      const el = cellEl(p.r, p.c);
      if (el && el.classList) el.classList.remove("fuse-impact");
    });
    const boardRef = (typeof document !== "undefined" && document) ? document.getElementById("board") : null;
    if (boardRef && typeof boardRef.offsetWidth === "number") void boardRef.offsetWidth;
    targets.forEach(p => {
      const el = cellEl(p.r, p.c);
      if (!el || !el.classList) return;
      el.classList.remove("fuse-ready", "fuse-charge");
      // v1.6.x 撞擊融合（Impact Pop）：滑塊抵達瞬間目標格微幅放大＋輕量震動＋高光閃爍，
      // 彈性回彈至 scale(1)（取代 v1.5.6 的純微光 fuse-pop——實機回饋太過平淡）
      // v1.7.15：同一格在 340ms 內連續融合時，重複 add 同一個 class 不會重播動畫 →
      //   先摘掉、強制重排、再掛回，撞擊回彈一定從頭播，不會停在上一次放大到一半的幀。
      armFuseImpact(el);
      el.classList.add("fuse-impact-m1");
      // 同格連續融合時，舊計時器不得把新一輪的彈起收掉：每次掛上就領一個流水號，
      //   計時器只收「自己這一代」的 class（流水號不符＝同格已經重播）。
      const impactSeq = (el.__fuseImpactSeq || 0) + 1;
      el.__fuseImpactSeq = impactSeq;
      // v1.4.8 產物落點標記：金框持續亮到結算結束（clearBattleFx 收掉），
      // 讓玩家看得出「合成後的最終卡落在這一格」——多格產物每個佔格都標
      el.classList.add("fuse-land");
      setTimeout(() => {
        if (fuseFxStale(gen)) return;                   // 世代過期：交給清場處理，不誤收新演出
        if (el.__fuseImpactSeq !== impactSeq) return;   // 同格已重播新的撞擊：讓新計時器收
        if (el.classList) el.classList.remove("fuse-impact");
      }, FUSE_IMPACT_MS);
      setTimeout(() => {
        if (el.__fuseImpactSeq === impactSeq && el.classList) el.classList.remove("fuse-impact-m1");
      }, FUSE_MERGE_SURGE_MS);
    });
    // 錨點格右上角補一個「新」徽章，即使棋盤上卡很多也能一眼認出產物
    const anchorEl = cellEl(anchor.r, anchor.c);
    // v1.8.x：撞擊當下在產物格原位爆出紅金方形像素衝擊波
    if (typeof fuseShockwave === "function") fuseShockwave(anchorEl);
    if (anchorEl && anchorEl.appendChild) {
      // v1.7.15 光暈收尾：撞擊後在產物格綻開一圈金環，替「新數值／新狀態」補上確認感
      const ring = document.createElement("div");
      ring.className = "fuse-settle-ring";
      anchorEl.appendChild(ring);
      setTimeout(() => {
        if (fuseFxStale(gen)) return;
        if (ring && ring.remove) ring.remove();
      }, FUSE_SETTLE_MS);
      const tag = document.createElement("span");
      tag.className = "fuse-land-tag";
      tag.textContent = "新";
      anchorEl.appendChild(tag);
      // v1.6.x 融合跳字：撞擊瞬間錨點格上方浮出「融合！」，上浮淡出
      const pop = document.createElement("span");
      // v1.7.13（D4）：列 0 的錨點格改用「格內短浮」，跳字不竄出棋盤上緣、不疊橫幅
      pop.className = "fuse-float-txt" + (anchor.r === 0 ? " float-row0" : "");
      pop.textContent = typeof I18N !== "undefined" && I18N ? I18N.t("融合！") : "融合！";
      anchorEl.appendChild(pop);
      setTimeout(() => { if (pop && pop.remove) pop.remove(); }, 760);
    }
  }
  log(`戰地熔合完成${total > 1 ? `（${index + 1}/${total}）` : ""}：${info.label}`);
  await animSleep(total > 2 ? 140 : 220);
}

/* ============================================================
 * 【撞擊回彈掛點】v1.8.x：remove → 單格強制重排 → add 三步固定成一個函式，
 *   呼叫端把「全部摘 class＋一次棋盤重排」先做完，這裡只負責各格自己重播。
 * ============================================================ */
function armFuseImpact(el) {
  if (!el || !el.classList) return;
  el.classList.remove("fuse-impact");
  el.classList.remove("fuse-impact-m1");
  void el.offsetWidth;
  el.classList.add("fuse-impact");
}

/* ============================================================
 * 【融合超載】（v1.7.11）— 產物 (min+max) > 30 的毀滅性合體才播
 *   螢幕紅閃＋定向震動＋微頓幀；.overload-flash 由 animSleep 收掉，
 *   不留在動畫世代換代後才過期。
 * ============================================================ */
async function playOverloadFx() {
  if (!battle.pendingOverload) return;
  battle.pendingOverload = false;
  log("融合超載！毀滅性打擊！");
  if (typeof screenFlash === "function") screenFlash();
  if (typeof directionalShake === "function") directionalShake(12);
  if (typeof hitstop === "function") hitstop(70);
  let flash = null;
  if (typeof document !== "undefined" && document && document.body && document.body.appendChild) {
    flash = document.createElement("div");
    flash.className = "overload-flash";
    document.body.appendChild(flash);
  }
  await animSleep(240);
  if (flash && flash.remove) flash.remove();
}

/* ============================================================
 * 【合體瞬發收尾】（v1.7.10）— 等滑動合體演出播完才播死亡與數字
 *   ① 對 pendingKill 的棋子補上 killEnemyPiece()（碎裂＋聚合血量同步）
 *   ② 怪物頭像飄出濺射數字
 *   ③ DAMAGE 面板計入這次濺射
 *   兩個暫存清空，避免下一組熔合重複播放。
 * ============================================================ */
async function finalizeSplashFx() {
  const splash = battle.pendingSplashFx || 0;
  const doomed = (battle.enemyPieces || []).filter(p => p && p.pendingKill);
  // v1.8.x 高潮回饋包：濺射改成「受擊閃 → 140ms → 金底紅框 -N 真傷 → 碎裂」四拍，
  //   實際跑過的節拍記在 battle.splashFxOrder（測試據此驗證時序，不靠計時誤差）。
  battle.splashFxOrder = [];
  if (splash > 0) {
    // v1.7.12：濺射是真傷——tryFieldMerge 已直接 p.hp -= splash，不經 gargoyle reduction 與格擋，
    //   所以這裡只把「（真傷）」寫進戰報，不再跑任何減傷管線。
    const isTrueDamage = battle.pendingSplashTrue === true;
    const tier = (typeof forceTier === "function")
      ? forceTier(splash, { trueDamage: isTrueDamage, lethal: doomed.length > 0, maxHp: battle.monsterMaxHp })
      : "light";
    // ① 全體存活／待退場敵棋先閃一輪（打擊感先落地，數字後到）
    (battle.enemyPieces || []).forEach(p => {
      if (!p || p.cleared) return;
      const pel = (typeof cellEl === "function") ? cellEl(p.r, p.c) : null;
      if (pel && pel.classList) pel.classList.add("hit-react");
    });
    battle.splashFxOrder.push("flash");
    // ② 延後 140ms 的結算拍點：測試／快速結算／減少動態時直接跳過（零阻塞、不拖節奏）
    if (!feedbackMotionOff()) await animSleep(SPLASH_BEAT_MS);
    // ③ 金底紅框「-N 真傷」跳字＋三段受擊力道掛在怪物血條容器上
    if (typeof floatNumber === "function") {
      floatNumber("monster-avatar", "-" + splash + (isTrueDamage ? " 真傷" : ""), "splash");
    }
    if (typeof applyHitForce === "function") {
      applyHitForce(tier, document.getElementById("monster-hp-wrap"));
    }
    battle.splashFxOrder.push("number");
    if (isTrueDamage) log(`合體瞬發：真傷 ${splash} 點（無視減傷與格擋）`);
    if (typeof addDamageShown === "function") addDamageShown(splash, isTrueDamage ? "合體瞬發（真傷）" : "合體瞬發");
  }
  battle.pendingSplashTrue = false;
  // ④ 歸零敵棋硬邊碎裂退場（等數字播完才收，順序與視覺一致）
  doomed.forEach(p => {
    delete p.pendingKill;
    if (typeof killEnemyPiece === "function") killEnemyPiece(p);
  });
  if (splash > 0) battle.splashFxOrder.push("shatter");
  battle.pendingSplashFx = 0;
  if (doomed.length && !feedbackMotionOff()) await animSleep(SPLASH_BEAT_MS);
}

async function playAttackAnimation(result) {
  await runAttackSettlement(result);
}

/* ============================================================
 * 【D1 防禦性清場】齊射／出招量測前，把棋盤上殘留的 .fuse-impact 全部摘掉。
 *   撞擊彈起是 scale(1.18) 的 transform；若快速結算模式下計時器還沒跑完，
 *   planPieceHits / 光球起點用 getBoundingClientRect() 會量到放大後的格子，
 *   造成彈道原點與位移偏移。這裡不依賴計時器，進齊射前一律清乾淨。
 * ============================================================ */
function clearFuseImpactCells() {
  const boardEl = (typeof document !== "undefined" && document) ? document.getElementById("board") : null;
  if (!boardEl || !boardEl.children) return 0;
  let cleared = 0;
  for (let i = 0; i < boardEl.children.length; i++) {
    const el = boardEl.children[i];
    if (el && el.classList && (el.classList.contains("fuse-impact") || el.classList.contains("fuse-impact-m1"))) {
      el.classList.remove("fuse-impact", "fuse-impact-m1");
      cleared++;
    }
  }
  return cleared;
}

async function runAttackSettlement(result) {
  if (settlementBusy()) return;   // 併發防呆：同一時間只允許一條結算管線動棋盤
  battle.techOpeningClosed = true;
  battle.phase = "SETTLING";
  battle.animating = true;
  setResolving(true);   // v1.4.3：整個戰鬥畫面進入「可看不可動」鎖定
  // v1.5.4：站定節拍——棋盤下沉（top 轉場 450ms）＋敵棋跳出站到棋盤後方後，
  //   才開始熔合演出與齊射，光球才不會飛向還在跳出的盤內位置。
  await sleep(BOARD_DROP_MS);   // v1.5.6：280ms 棋盤下沉＋怪物跳出並排——先完整等棋盤放平
  await sleep(100);             // v1.6.x：額外實停 100ms（不受快速結算縮短），視線聚焦後才開始熔合
  await playFieldMergeFx();   // v1.4.6：戰地熔合演出（有熔合才播，約 0.5 秒）
  await finalizeSplashFx();   // v1.7.10：合體瞬發的死亡／飄字／DAMAGE 計數延到這裡才播
  // 動畫世代（v1.4.2 時序硬化）：本次結算的落地回呼都帶著這個世代編號；
  // 若中途提前擊殺、玩家飛快開了下一場，舊世代的計時器發現自己過期就直接停手，
  // 不會回頭改已重建的棋盤 DOM 或新怪物的血條
  battle.animGen = (battle.animGen || 0) + 1;
  const settleGen = battle.animGen;
  await playOverloadFx();     // v1.7.12：融合超載改用本世代守衛，換代後不再殘留計時器
  document.getElementById("confirm-btn").disabled = true;
  const mAvatar = document.getElementById("monster-avatar");
  const pAvatar = document.getElementById("player-avatar");
  let chainCount = 0;   // 連鎖計數：齊射＋引爆波每顆落地 +1（音調隨之遞升）
  let lastChainSource = null;
  chainReset();

  // 1. 機制卡動畫：依「①加 → ②乘 → ③特殊」順序，數值從目前顯示值累積上去
  const display = new Map();   // 每張數字卡目前顯示的數值
  result.numbers.forEach(n => display.set(n.r * 100 + n.c, n.raw));

  // 0. 特殊骰被動：不穩定／混沌巨／幸運雙數 → 先滾到基礎值
  for (const n of result.numbers) {
    if (n.base === n.raw) continue;
    const nEl = cellEl(n.r, n.c);
    if (!nEl) continue;
    nEl.classList.add("num-affected");
    await rollNumber(nEl, n.raw, n.base);   // base＝特殊骰效果後、機制結算前的中間值
    display.set(n.r * 100 + n.c, n.base);   // 同步顯示值，避免機制階段用回舊 raw 值
    nEl.classList.remove("num-affected");
    const tn = (typeof DICE_TRAITS !== "undefined" && n.dice) ? DICE_TRAITS[n.dice] : null;
    log(`${tn ? tn.name : "特殊骰"} ${n.raw} → ${n.base}${n.base === 0 ? "（奇數歸零）" : ""}`);
    await animSleep(120);
  }

  // 0.5 超新星骰：對周圍 8 格數字卡濺射自身點數
  for (const n of result.numbers) {
    if (n.dice !== "supernova") continue;
    await Promise.all(result.numbers.map(t => {
      if (t === n) return null;
      if (Math.abs(t.r - n.r) > 1 || Math.abs(t.c - n.c) > 1) return null;
      const k = t.r * 100 + t.c;
      const tEl = cellEl(t.r, t.c);
      if (!tEl || !tEl.classList) return null;
      const from = display.get(k);
      const to = Math.round(from + n.base);
      display.set(k, to);
      floatBoardBadge(t.r, t.c, "+" + n.base, "special");   // 超新星濺射：被波及的格子也飄出加值
      if (typeof sfx !== "undefined" && sfx.play) sfx.play("place");   // v1.4.13：加值音（同 key 30ms 去重，不洗版）
      tEl.classList.add("num-affected");
      return rollNumber(tEl, from, to).then(() => {
        if (tEl.classList) tEl.classList.remove("num-affected");
      });
    }).filter(Boolean));
    log(`超新星骰：對周圍濺射 ${n.base} 點`);
  }

  for (const phase of ["add", "mult", "special"]) {
    for (const m of result.mechs) {
      if (m.phase !== phase) continue;
      const mEl = cellEl(m.r, m.c);
      if (!mEl) continue;   // 防護：格子 DOM 已不在（極端時序下不該發生，寧可跳過不要炸）
      const def = MECHANISMS[m.key];
      mEl.classList.add("mech-active");
      // 漂浮提示：這一格剛剛做了什麼（＋5／×2／🛡60%…），半透明上浮淡出
      floatBoardBadge(m.r, m.c, mechFloatLabel(m),
        phase === "add" ? "add" : (phase === "mult" ? "mult" : "special"));
      // v1.4.13：機制卡結算音——加法階段籌碼輕響（place）、乘法／特殊金屬鏗鏘（block）
      if (typeof sfx !== "undefined" && sfx.play) sfx.play(phase === "add" ? "place" : "block");

      // 階段顏色：①加=青綠、②乘=金橘、③特殊=紫白
      const stageClass = phase === "add" ? "stage-add" : phase === "mult" ? "stage-mult" : "stage-special";
      m.affected.forEach(n => {
        const el = cellEl(n.r, n.c);
        if (el && el.classList) el.classList.add(stageClass);
      });

      // 特效：幾何光束／衝擊波／閃電
      const scope = m.params.scope || "around";
      if (scope === "row") beam(m.r, m.c, "row", m.key);
      else if (scope === "col") beam(m.r, m.c, "col", m.key);
      else shockwave(mEl, m.key, scope === "all" ? 250 : 170);
      if (m.key === "bolt") lightningStrike(mEl, mAvatar, m.key);

      if (m.params.setToMax) {
        // 頂尖：以當前值取最大，再逐張改寫
        let top = 0;
        for (const n of m.affected) top = Math.max(top, display.get(n.r * 100 + n.c));
        top = Math.round(top + (m.params.plus || 0));
        await Promise.all(m.affected.map(n => {
          const k = n.r * 100 + n.c;
          const nEl = cellEl(n.r, n.c);
          const from = display.get(k);
          display.set(k, top);
          if (!nEl) return null;
          nEl.classList.add("num-affected");
          return rollNumber(nEl, from, top);
        }).filter(Boolean));
        log(`${def.name}：周圍數字全部變為 ${top}`);
      } else if (m.params.combineLR) {
        // 雙生連結：左右兩張數字卡都變成兩者之和（只套用此步的合成值，後續摺疊／乘法另有階段）
        const cols = m.cells.map(p => p.c).sort((a, b) => a - b);
        const pair = m.affected.filter(n => n.r === m.r &&
          (n.c === cols[0] - 1 || n.c === cols[cols.length - 1] + 1));
        if (pair.length === 2) {
          const sum = Math.round(
            display.get(pair[0].r * 100 + pair[0].c) +
            display.get(pair[1].r * 100 + pair[1].c)) + (m.params.plus || 0);
          await Promise.all(pair.map(n => {
            const k = n.r * 100 + n.c;
            const nEl = cellEl(n.r, n.c);
            const from = display.get(k);
            display.set(k, sum);
            if (!nEl) return null;
            nEl.classList.add("num-affected");
            return rollNumber(nEl, from, sum);
          }).filter(Boolean));
        }
        log(`${def.name}：${m.note}`);
      } else if (m.params.syncSides) {
        // 完美同步：左右先相加，周圍全部同步為該總和
        const cols = m.cells.map(p => p.c).sort((a, b) => a - b);
        const pair = m.affected.filter(n => n.r === m.r &&
          (n.c === cols[0] - 1 || n.c === cols[cols.length - 1] + 1));
        if (pair.length === 2) {
          const sum = Math.round(
            display.get(pair[0].r * 100 + pair[0].c) +
            display.get(pair[1].r * 100 + pair[1].c)) + (m.params.plus || 0);
          await Promise.all(m.affected.map(n => {
            const k = n.r * 100 + n.c;
            const nEl = cellEl(n.r, n.c);
            const from = display.get(k);
            display.set(k, sum);
            if (!nEl) return null;
            nEl.classList.add("num-affected");
            return rollNumber(nEl, from, sum);
          }).filter(Boolean));
        }
        log(`${def.name}：${m.note}`);
      } else if (m.params.singleAdd) {
        // 暗殺星：單核先加成再乘
        if (m.affected.length === 1) {
          const n = m.affected[0];
          const k = n.r * 100 + n.c;
          const from = display.get(k);
          const to = Math.round((from + m.params.singleAdd) * m.params.singleMult);
          const nEl = cellEl(n.r, n.c);
          nEl.classList.add("num-affected");
          await rollNumber(nEl, from, to);
          display.set(k, to);
        }
        log(`${def.name}：${m.note}`);
      } else if (m.params.flat || m.params.perCard || m.params.colPer ||
                 m.params.shieldRate || m.params.devour) {
        // 這幾種只追加傷害／護盾／副作用，不改棋盤上的數字
        log(`${def.name}：${m.note || `額外 +${m.bonus}`}`);
      } else {
        const isCross = (n) => m.cells.some(p => Math.abs(p.r - n.r) + Math.abs(p.c - n.c) === 1);
        // 同一步的受影響數字一起滾，不再一張一張等（節奏從「排隊」變成「一波」）
        const jobs = m.affected.map(n => {
          const k = n.r * 100 + n.c;
          const from = display.get(k);
          // 每步取整，數值顯示與結算結果一致（不留浮點尾巴）
          let to;
          if (m.params.add) {
            let add = m.params.add;
            if (m.params.crossAdd && isCross(n)) add += m.params.crossAdd;
            to = Math.round(from + add);
            if (m.params.crossMult && isCross(n)) to = Math.round(to * m.params.crossMult);
          } else {
            let base = from;
            if (m.params.evenize && base % 2 === 1) base += 1;
            to = Math.round(base * m.mult);
          }
          display.set(k, to);
          const nEl = cellEl(n.r, n.c);
          if (!nEl) return null;
          nEl.classList.add("num-affected");
          // v1.4.13 數值上升特效：這格被加成 → 綠色跳字（實際增量）＋彈跳綠光脈動
          if (to > from) {
            nEl.classList.add("value-up");
            floatBoardBadge(n.r, n.c, m.params.add ? "+" + (to - from) : `×${m.mult}`, phase);
            // v1.4.13：數字卡數值增加音——籌碼輕響（＋加值／×倍率同用；30ms 去重防機關槍）
            if (typeof sfx !== "undefined" && sfx.play) sfx.play("place");
          }
          return rollNumber(nEl, from, to);   // 從當前值往上滾，不會重播
        }).filter(Boolean);
        await Promise.all(jobs);
        const label = m.params.add ? "+" + m.params.add : `×${m.mult}`;
        log(`${def.name}：${label}${m.note && m.note !== `×${m.mult}` ? `（${m.note}）` : ""}`);
      }

      await animSleep(CONFIG.animStepMs);
      mEl.classList.remove("mech-active");
      for (const n of m.affected) {
        const el = cellEl(n.r, n.c);
        if (el && el.classList) el.classList.remove("num-affected", "value-up", "stage-add", "stage-mult", "stage-special");
      }
    }

    // 1.5 空間摺疊：加法階段後、乘法前，全場數字 +warpAdd（與結算順序一致）
    if (phase === "add" && battle.warpActive && battle.warpAdd > 0) {
      await Promise.all(result.numbers.map(n => {
        const k = n.r * 100 + n.c;
        const nEl = cellEl(n.r, n.c);
        if (!nEl) return null;
        const from = display.get(k);
        const to = Math.round(from + battle.warpAdd);
        display.set(k, to);
        nEl.classList.add("num-affected");
        if (to > from) nEl.classList.add("value-up");   // v1.4.13：空間摺疊加值同樣彈跳
        return rollNumber(nEl, from, to).then(() => {
          if (nEl.classList) nEl.classList.remove("num-affected", "value-up");
        });
      }).filter(Boolean));
      floatBoardBadge(1, 1, "🌀+" + battle.warpAdd, "special");   // 全場加值：棋盤中央飄一次即可
      log(`空間摺疊：全場數字 +${battle.warpAdd}`);
    }
  }

  // 3.5 結算後副作用：護盾、吞噬刪牌、過載冷卻
  if (result.shield > 0) {
    battle.shield += result.shield;
    addShieldAura();
    updateBattleBars();
    floatNumber("player-avatar", "🛡️+" + result.shield, "heal");
    log(`聖光祭壇：獲得 ${result.shield} 護盾（目前 ${battle.shield}）`);
  }
  for (const d of result.devour) {
    const gone = run.deck.find(c => c.uid === d.card.uid);
    const gain = d.value * (d.double ? 2 : 1);
    if (gone) run.deck = run.deck.filter(c => c.uid !== d.card.uid);
    // 被吞噬的卡已從牌組永久移除：只做標記，不從棋盤上抽格（結算週期內棋盤索引必須穩定），
    // 回合結束時也不會被推回棄牌堆（見回合清空區塊的 devoured 判斷）
    d.card.devoured = true;
    // 基礎傷害加在「吞噬者」本體：結算中的棋盤副本（本次傷害）＋牌組正本（永久成長）
    const owner = result.mechs.find(m => m.params.devour &&
      Math.abs(m.r - d.r) + Math.abs(m.c - d.c) === 1);
    if (owner && owner.card) {
      owner.card.bonusBase = (owner.card.bonusBase || 0) + gain;
      const deckOwner = owner.card.uid != null
        ? run.deck.find(c => c.uid === owner.card.uid)
        : null;
      if (deckOwner) deckOwner.bonusBase = (deckOwner.bonusBase || 0) + gain;
    }
    log(`吞噬者：永久移除數字卡 ${d.value}${d.double ? "（雙倍 → " + gain + "）" : ""}，自身基礎傷害 +${gain}`);
    updateHud();
  }
  if (result.heal > 0) {
    run.act += result.heal;   // v1.4.6：行動值無上限，治療不再封頂
    flashHpGreen();
    floatNumber("player-avatar", "+" + result.heal, "heal");
    log(`行動值回復 ${result.heal}（血魔祭壇／生命之泉）`);
    updateBattleBars(); updateHud();
  }
  if (result.tempCards && result.tempCards.length) {
    for (const tpl of result.tempCards) {
      if (battle.hand.length >= currentHandSize()) break;
      battle.hand.push({ ...tpl, uid: uidSeq++ });
      log(`臨時複製卡加入手牌（${tpl.value} 點）`);
    }
  }
  // 不穩定骰補償：奇數結算為 1，落空的每張記入 pending——
  // 回合結束重抽時補抽（在結算當下抽會立刻被回合結束丟棄，等於白抽）
  if (result.chaosLucky > 0) {
    battle.chaosDrawPending = (battle.chaosDrawPending || 0) + result.chaosLucky;
    log(`不穩定骰：${result.chaosLucky} 張奇數落空變 1，下回合多抽 ${result.chaosLucky} 張牌`);
  }
  if (result.soulStealMax) {
    const gain = Math.round(result.total * result.soulStealMax);
    if (gain > 0) {
      run.act += gain;   // v1.4.6：行動值無上限，噬魂死神直接補行動值
      log(`噬魂死神：總傷害的 ${Math.round(result.soulStealMax * 100)}% → 永久最大行動值 +${gain}`);
      updateBattleBars(); updateHud();
    }
  }
  if (result.chill.length) {
    // 過載：斬殺成功（本回合總傷 ≥ 剩血）免冷卻——貸款打牌只貸給打贏的人
    if (battle.monsterHp > result.total) {
      result.chill.forEach(uid => battle.chilledUids.add(uid));
      log(`過載冷卻：${result.chill.length} 張數字卡下次抽到時數值減半`);
    } else {
      log("過載：斬殺成功，這次不冷卻！");
    }
  }

  // 2. 物品卡效果（棋盤上的 func 卡，由 applyBoardItems 依序結算）
  const blocked = battle.roundBlock;

  // 3. 把傷害送到敵方棋子：v1.5.0 逐卡指向——每個傷害源打「最近的存活敵棋」，
  //    單顆吃不下就溢出流到下一顆（規劃在 enemy-board.js 的 planPieceHits，
  //    先靜態規劃再播動畫，扣血與彈道永遠同一份劇本）
  const boardEl = document.getElementById("board");
  const hitNumbers = result.numbers.filter(n => n.value > 0);
  // 石像鬼：每張卡的傷害 -3（至少 1）；狙擊本回合無視減傷
  const reduction = (hasMonsterTrait("gargoyle") && !(battle.roundPierceMult > 1)) ? 3 : 0;
  // 額外傷害（連鎖 / 狙擊 / 不屈共鳴 / 破防易傷）
  // v1.7.13（D1）：齊射／出招量測前先摘掉殘留的撞擊彈起，量到的格子才是最終尺寸
  clearFuseImpactCells();
  const extra = abyssNormalDamage((result.bonus || 0) + (result.pierceBonus || 0) +
    (result.desperation || 0) + (result.vulnerable || 0) + (result.resonance || 0));
  const effectiveNumber = n => abyssNormalDamage(Math.max(1, n.value - reduction));
  const mode = settleMode();
  let dealt = 0;
  const center = Math.floor(CONFIG.gridSize / 2);

  // 分組齊射：把規劃好的命中按「目標棋子」分組，逐顆演出——
  // 彈道從來源格飛向敵棋格，落地幀扣該顆血量（hit-react 白閃在棋子格上）
  const volleyIntoPieces = async (plan) => {
    const groups = new Map();
    for (const h of plan) {
      if (!groups.has(h.pieceId)) groups.set(h.pieceId, []);
      groups.get(h.pieceId).push(h);
    }
    for (const [pieceId, hits] of groups) {
      if (battle.monsterHp <= 0) break;
      const piece = (battle.enemyPieces || []).find(p => p.id === pieceId);
      if (!piece || !piece.alive) continue;
      const pieceEl = cellEl(piece.r, piece.c);
      const shots = hits.map(h => ({ el: cellEl(h.srcR, h.srcC), label: h.dmg, r: h.srcR, c: h.srcC }));
      const last = shots.length - 1;
      const fx = beginBoardFx();
      await orbBarrage(shots, pieceEl || mAvatar, {
        duration: 130,
        stagger: 55,
        speed: settleSpeedFactor(),
        onLand: (i) => {
          if (settleGen !== battle.animGen) return;   // 舊世代彈道：新結算／新戰鬥已開始，停手
          if (battle.monsterHp <= 0) return;   // 前面幾顆已把怪物打倒
          const dmg = shots[i].label;
          const hpBefore = battle.monsterHp;
          piece.hp = Math.max(0, piece.hp - dmg);
          if (piece.hp <= 0) killEnemyPiece(piece);
          syncMonsterHpFromPieces();
          rememberLethalMonsterHud(hpBefore);
          dealt += dmg;
          addDamageShown(dmg);
          updateBattleBars();
          if (pieceEl && pieceEl.classList) {
            pieceEl.classList.add("hit-react");
            setTimeout(() => { if (pieceEl.classList) pieceEl.classList.remove("hit-react"); }, 240);
          }
          floatNumber("monster-avatar", "-" + dmg, "damage");
          chainCount++;
          // 連擊升調：第 1 下 1.0、第 2 下 1.08…上限 1.6（回合結束 chainReset 歸零）
          sfx.play(dmg >= 15 ? "crit" : "hit", Math.min(1.6, 1 + Math.max(0, chainCount - 1) * 0.08));
          chainStep(chainCount, dmg >= 15);
          const sourceEl = shots[i].el;
          const priorSource = lastChainSource && lastChainSource.isConnected ? lastChainSource : null;
          lastChainSource = sourceEl;
          const shownChain = chainCount;
          setTimeout(() => {
            if (!fx || settleGen !== battle.animGen || fx.generation !== boardFxGeneration) return;
            if (priorSource) drawBoardFxPath(fx.svg, priorSource, sourceEl, "board-fx-chain-arc", (i % 2 ? -7 : 7));
            if (sourceEl && sourceEl.classList) {
              sourceEl.classList.add("chain-card-hit");
              setTimeout(() => sourceEl.classList.remove("chain-card-hit"), 300);
            }
            if (typeof floatBoardBadge === "function") floatBoardBadge(shots[i].r, shots[i].c, `連擊 ×${shownChain}`, "special");
            if (i === last) drawBoardFxPath(fx.svg, sourceEl, pieceEl || mAvatar, "board-fx-chain-beam", 0);
          }, i * 35);
          if (i === last) clearBoardFx(fx, i * 35 + 420);
          if (typeof monsterHitReact === "function" && pieceEl) monsterHitReact(pieceEl, shots[i].el, dmg);
          // v1.8.x 三段受擊力道：輕擊／連熔真傷金框／斬殺・高倍率反白紅框
          if (typeof applyHitForce === "function" && typeof forceTier === "function") {
            applyHitForce(forceTier(dmg, { maxHp: battle.monsterMaxHp }), document.getElementById("monster-hp-wrap"));
          }
          directionalShake(dmg, shots[i].el);
          if (dmg >= 40) {   // 重擊：微頓幀 70ms＋低頻重擊音
            hitstop(70);
            sfx.play("thump");
          }
          if (i === last && typeof fxImpact === "function") fxImpact(pieceEl || mAvatar, "berserk");
        },
      });
      // 這顆陣亡：格子騰空（局部重繪），下一顆的分組繼續
      if (!piece.alive && typeof renderBoardCellsAt === "function") {
        renderBoardCellsAt(new Set([piece.r + "," + piece.c]));
      }
      await animSleep(60);
    }
  };

  if (mode === "perCard") {
    // 逐張結算：每張數字卡留在原位射向最近敵棋；額外一擊從棋盤中央一起送出
    const sources = hitNumbers.map(n => ({ r: n.r, c: n.c, dmg: effectiveNumber(n) }));
    if (extra > 0) sources.push({ r: center, c: center, dmg: extra });
    await volleyIntoPieces(planPieceHits(sources));
  } else {
    // 一次總結算 / 快速：全部數字卡、額外加成與引爆餘震合成一擊 → 照規劃分配到各棋子
    const sum = hitNumbers.reduce((s, n) => s + effectiveNumber(n), 0);
    const oneHit = sum + extra + abyssNormalDamage(result.detonationDamage || 0);
    if (oneHit > 0) {
      const plan = planPieceHits([{ r: center, c: center, dmg: oneHit }]);
      const first = plan[0];
      const targetEl = (first && cellEl(first.r, first.c)) || mAvatar;
      if (mode === "single") {
        await flyOrb(boardEl, targetEl, { duration: 130, label: oneHit, large: true });
      } else {
        await animSleep(60);
      }
      const hpBefore = battle.monsterHp;
      applyPieceHits(plan);
      rememberLethalMonsterHud(hpBefore);
      dealt = oneHit;
      addDamageShown(oneHit, "一次總結算");
      updateBattleBars();
      floatNumber("monster-avatar", "-" + oneHit, "damage");
      sfx.play(oneHit >= 15 ? "crit" : "hit");
      if (targetEl && targetEl.classList) {
        targetEl.classList.add("hit-react");
        setTimeout(() => { if (targetEl.classList) targetEl.classList.remove("hit-react"); }, 240);
      }
      monsterHitReact(mAvatar, boardEl, oneHit);
      if (typeof applyHitForce === "function" && typeof forceTier === "function") {
        applyHitForce(forceTier(oneHit, { maxHp: battle.monsterMaxHp, mult: battle.fusionMult }), document.getElementById("monster-hp-wrap"));
      }
      directionalShake(oneHit, boardEl);
      if (oneHit >= 40) {
        hitstop(70);
        sfx.play("thump");
      }
      await animSleep(180);
    }
  }

  // 3.6 引爆波（v1.3.0 規則級連鎖）：波源衝擊波 → 餘震一樣打「最近敵棋＋溢出」
  //     perCard 才逐波演出（一次總結算已把餘震併進一擊），連鎖計數與音調續升
  if (mode === "perCard") {
    for (const det of (result.detonations || [])) {
      if (battle.monsterHp <= 0) break;
      // 衝擊波視覺上限 3 個波源：波源多時不狂開 DOM 疊層（卡頓控制）
      det.sources.slice(0, 3).forEach(s => shockwave(cellEl(s.r, s.c), "berserk", 230));
      const waveSources = det.targets.map(t => ({ r: t.r, c: t.c, dmg: t.value }));
      const waveDmgSum = det.targets.reduce((s, t) => s + t.value, 0);
      await volleyIntoPieces(planPieceHits(waveSources));
      log(`第 ${det.wave} 波引爆：${det.targets.length} 張卡餘震，+${waveDmgSum} 傷害`);
      await animSleep(200);   // 波間停頓：讓每一波被看見，不是糊成一串
    }
  }

  if (reduction > 0 && dealt !== result.total) {
    log(`總計 ${dealt} 傷害（石像鬼減傷 -${reduction}/張）！怪物剩 ${battle.monsterHp} HP`);
  } else {
    log(`總計 ${result.total} 傷害！怪物剩 ${battle.monsterHp} HP`);
  }
  result.dealt = dealt;
  battle.damageNote = "本回合合計";
  renderDamagePanel();

  // 吸血道具：造成傷害的 50% 轉為回復
  if (battle.roundLifesteal && result.total > 0) {
    const heal = Math.round(result.total * 0.5);
    const before = run.act;
    run.act += heal;   // v1.4.6：行動值無上限
    // 生命汲取：溢出轉護盾
    if (battle.roundShieldOverflow) {
      const overflow = heal - (run.act - before);
      if (overflow > 0) {
        battle.shield += overflow;
        addShieldAura();
        log(`吸血溢出 ${overflow} → 轉為護盾（護盾 ${battle.shield}）`);
      }
    }
    updateBattleBars(); updateHud();
    flashHpGreen();
    bloodOrbs(mAvatar, pAvatar, 4);
    floatNumber("player-avatar", "+" + heal, "heal");
    log(`吸血：回復 ${heal} 行動值`);
  }

  await animSleep(CONFIG.animHitMs);

  if (battle.monsterHp <= 0) {
    if (settleGen !== battle.animGen || !battle.active) return;
    await playMonsterDeath();   // 擊破演出：紅格歸零 → 銘牌故障閃滅
    if (settleGen !== battle.animGen || !battle.active) return;
    consumeResolvedBoardItems();
    releaseSettlementLock();
    return battleVictory();
  }

  // 行動值已見底（前回合被扣到 0）：這次攻擊沒打死怪物 → 失敗
  // （打死的話走上面的勝利分支：歸零後的逆轉仍然成立）
  const skipCounter = battle.monsterHp > 0 && (run.act <= 0 || battle.techLastEmberActive);
  if (skipCounter && !tryTechLastEmber()) {
    consumeResolvedBoardItems();
    releaseSettlementLock();
    return endRun(false);
  }

  // 4. 怪物反擊（v1.5.0 逐顆出手）：每顆「存活」的敵方棋子分別結算攻擊——
  //    棋子打一顆少一顆，反擊壓力隨擊破進度實質遞減
  //    蜂群：每顆棋子拆成 2 段出手（格擋只擋得住 1 段）
  if (!skipCounter) {
    mAvatar.classList.remove("lunge"); void mAvatar.offsetWidth;
    mAvatar.classList.add("lunge");
    await animSleep(300);
  }
  let blocksLeft = blocked ? 1 : 0;   // 格擋只擋得住 1 段
  let blockedAny = false;
  const striking = skipCounter ? [] : aliveEnemyPieces();
  enemyCounter: for (const piece of striking) {
    if (battle.monsterHp <= 0) break;
    // 出手演出：棋子格紅閃一下，看得出是「這一顆」在打
    const pieceEl = cellEl(piece.r, piece.c);
    if (pieceEl && pieceEl.classList) {
      pieceEl.classList.add("piece-strike");
      setTimeout(() => { if (pieceEl.classList) pieceEl.classList.remove("piece-strike"); }, 220);
    }
    const segs = hasMonsterTrait("swarm") ? 2 : 1;
    const baseAtk = enemyEffectiveAttack(piece);
    const perHit = Math.max(1, Math.ceil(baseAtk / segs));
    for (let hit = 0; hit < segs; hit++) {
      if (blocksLeft > 0) {
        blocksLeft--;
        blockedAny = true;
        breakShieldAura();
        floatNumber("player-avatar", "格擋!", "blocked");
        sfx.play("block");
        log(`格擋成功！敵棋攻擊（${baseAtk}）的${segs > 1 ? "第 1 段" : "整段"}（${perHit}）被抵擋！`);
        // 絕對反擊：把被擋下的那段攻擊反彈給「出手的那顆棋子」
        if (battle.roundReflect && perHit > 0) {
          playShieldReflectFx(pieceEl, (pAvatar.querySelector && pAvatar.querySelector(".shield-aura")) || pAvatar, perHit);
          const hpBefore = battle.monsterHp;
          piece.hp = Math.max(0, piece.hp - perHit);
          if (piece.hp <= 0) killEnemyPiece(piece);
          syncMonsterHpFromPieces();
          rememberLethalMonsterHud(hpBefore);
          updateBattleBars();
          floatNumber("monster-avatar", "-" + perHit, "damage");
          monsterHitReact(mAvatar, pAvatar, perHit);
          if (typeof applyHitForce === "function" && typeof forceTier === "function") {
            applyHitForce(forceTier(perHit, { maxHp: battle.monsterMaxHp }), document.getElementById("monster-hp-wrap"));
          }
          directionalShake(perHit, pAvatar);
          log(`絕對反擊：反彈 ${perHit} 傷害打回敵棋！${piece.alive ? `（該棋剩 ${piece.hp} 血）` : "（該棋陣亡！）"}`);
          if (!piece.alive && typeof renderBoardCellsAt === "function") {
            renderBoardCellsAt(new Set([piece.r + "," + piece.c]));
          }
          if (battle.monsterHp <= 0) {
            if (settleGen !== battle.animGen || !battle.active) return;
            removeShieldAura();
            await playMonsterDeath();   // 反擊打倒也算擊破
            if (settleGen !== battle.animGen || !battle.active) return;
            consumeResolvedBoardItems();
            releaseSettlementLock();
            return battleVictory();
          }
        }
        break;   // 這顆棋的出手被格擋吃掉：下一段不再補刀（維持「格擋擋一段」）
      }
      // 破防道具 -50%／狂暴堆疊反噬 +50%（v1.3.0 對賭代價）
      let incoming = perHit * (battle.roundExpose ? 0.5 : 1) * (battle.roundBerserkStack ? 1.5 : 1);
      incoming = applyBattleTechCounterDefense(Math.max(1, Math.round(incoming)));
      // 護盾先吸收
      if (battle.shield > 0) {
        const absorbed = Math.min(battle.shield, incoming);
        battle.shield -= absorbed;
        incoming -= absorbed;
        log(`護盾吸收 ${absorbed} 傷害（護盾剩 ${battle.shield}）`);
        // v1.8.x 塔盾紋章：回合結束保留 50% 未消耗格擋，並反彈等量真傷
        if (hasRelic("bulwark") && battle.roundBlock && battle.shield > 0) {
          const keep = Math.floor(battle.shield / 2);
          const reflect = keep;
          battle.shield = keep;
          if (reflect > 0 && battle.monsterHp > 0) {
            playShieldReflectFx(pieceEl, (pAvatar.querySelector && pAvatar.querySelector(".shield-aura")) || pAvatar, reflect);
            battle.monsterHp = Math.max(0, battle.monsterHp - reflect);
            syncMonsterHpFromPieces();
            log(`塔盾紋章：保留 ${keep} 護盾，反彈 ${reflect} 傷害`);
          }
        }
      }
      if (incoming <= 0) {
        breakShieldAura();
        floatNumber("player-avatar", "護盾!", "blocked");
        sfx.play("block");
        updateBattleBars(); updateHud();
        log("敵棋攻擊被護盾完全吸收！");
      } else {
        const wasAct = run.act;
        run.act = Math.max(0, run.act - incoming);
        updateBattleBars(); updateHud();
        pAvatar.classList.remove("flash-red"); void pAvatar.offsetWidth;
        pAvatar.classList.add("flash-red");
        floatNumber("player-avatar", "-" + incoming, "hurt");
        sfx.play("hurt");
        log(`敵棋攻擊 ${incoming} 傷害${segs > 1 ? `（第 ${hit + 1}/${segs} 段）` : ""}${battle.roundBerserkStack ? "（狂暴反噬 +50%）" : ""}！玩家行動值剩 ${run.act}`);
        // 蓄力骰賭爆：被打中 → 手牌蓄力骰蓄能層數 -1（最低 0）
        resetChargedDiceOnHurt();
        // 局內聖物：被打中鉤子（腎上腺素注射器抽牌）
        relicsOnTakeDamage({ amount: incoming });
        if (run.act <= 0) {
          // 不屈已用過：同場第二次歸零直接倒下
          if (wasAct > 0 && battle.lastStandUsed) {
            if (tryTechLastEmber()) break enemyCounter;
            removeShieldAura();
            consumeResolvedBoardItems();
            releaseSettlementLock();
            return endRun(false);
          }
          break;
        }
      }
      if (segs > 1) await animSleep(120);   // 分段之間的小間隔
    }
    await animSleep(100);   // 棋子之間的小間隔：逐顆出手看得清
  }
  if (blockedAny && striking.length === 1 && !hasMonsterTrait("swarm")) {
    log(`敵棋攻擊（${striking[0] ? enemyEffectiveAttack(striking[0]) : battle.monsterDmg}）被完全抵擋！`);
  }
  removeShieldAura();   // 護盾光環在怪物攻擊結束後消失
  await animSleep(CONFIG.animHitMs);

  if (run.act <= 0 && !battle.lastStandUsed) {
    // 不屈（每場限 1 次）：發動最後一搏——下回合打不死怪物才會失敗
    battle.lastStandUsed = true;
    battle.lastStand = true;
    updateBattleBars();
    log("不屈！行動值見底——把握最後一擊，下回合打不死怪物就會失敗");
  }

  consumeResolvedBoardItems();

  // 5. 回合結束：打出的卡與剩餘手牌進棄牌堆，怪物擺新陣型，重新抽牌
  //    例外：蓄力骰「保留」在手牌並累積數值；功能卡（白色）打出即消耗
  const retained = [];
  for (const card of battle.hand) {
    if (card.type === "number" && (card.dice === "charge" || card.dice === "supernova")) {
      const t = DICE_TRAITS[card.dice];
      const grow = (t.charge || 3) + (t.growCharge || 2) * (card.level || 0);
      card.value += grow;
      retained.push(card);
      log(`${t.name}保留在手牌：數值 +${grow} → ${card.value}`);
      // 蓄力骰賭爆（v1.3.0）：保留滿 2 個回合 → 過載，打出／自動引爆時 ×3
      if (card.dice === "charge") {
        card.chargeRounds = (card.chargeRounds || 0) + 1;
        if (!card.primed && card.chargeRounds >= 2) {
          card.primed = true;
          log(`${t.name}過載完成：引爆時 ×3（引爆前被打中蓄能 -1，最低 0）`);
        }
      }
    }
  }
  // 永動連鎖核心：回合結束自動複製 1 張臨時卡（取場上最高點數數字卡）
  const hasPerpetual = battle.board.some(row =>
    row.some(c => c && c.type === "mech" && c.mech === "perpetual_core"));
  let perpetualTpl = null;
  if (hasPerpetual) {
    let best = -1;
    for (const row of battle.board) for (const c of row) {
      if (c && c.type === "number" && (c.value || 0) > best) {
        best = c.value || 0;
        perpetualTpl = { type: "number", min: best, max: best, value: best, level: 0, temp: true };
      }
    }
  }
  // 棋盤清空：多格卡（2×2／1×3）的每個佔格都指向同一個物件，逐格推入棄牌堆
  // 會讓同一張卡重複入堆 → 重洗後變成多張分身（牌組／數值污染）。以 uid／身分去重。
  // ・吞噬者永久移除的卡（devoured）不再回流牌組
  // ・臨時複製卡（temp：雙子／萬花筒／永動核心副本）用完即棄，不進棄牌堆
  // ・離開棋盤時清掉 anchor，避免殘留上一回合的座標
  const discarded = new Set();
  for (const row of battle.board) {
    for (const card of row) {
      if (!card) continue;
      const key = card.uid != null ? "u" + card.uid : card;
      if (discarded.has(key)) continue;
      discarded.add(key);
      card.anchor = null;
      if (card.devoured) continue;
      // 未使用的物品卡留在牌組；打出的已在結算前永久移除。
      if (card.type === "func") continue;
      if (card.temp && card.type !== "curse") continue;   // 詛咒卡仍會沉澱在棄牌堆（詛咒上限判定用）
      battle.discardPile.push(card);
    }
  }
  for (const card of battle.hand) {
    if (retained.includes(card)) continue;
    if (card.type === "func") continue;   // 物品卡不進棄牌堆；未使用卡依牌組 UID 下回合重發
    if (card.temp && card.type !== "curse") continue;   // 臨時複製卡不進棄牌堆
    battle.discardPile.push(card);
  }
  battle.hand = retained;
  battle.board = newBoard();
  battle.frozenCells.clear();        // 凍結格標記不跨回合（applyMonsterRoundStart 會重新標）
  // 新回合：重置道具使用次數與臨時效果
  // 選牌索引一律清空：這回合選的是舊手牌的位置，留著會讓下一回合「點棋盤放下」用錯卡
  battle.selectedHandIndex = -1;
  battle.roundPierceMult = 1;
  battle.roundItemDouble = false;
  battle.roundBlock = false;
  battle.roundReflect = false;
  battle.roundShieldOverflow = false;
  battle.roundLifesteal = false;
  battle.roundExpose = false;
  battle.warpActive = false;
  battle.warpAdd = 0;
  battle.roundBerserkStack = false;   // 狂暴堆疊反噬：每回合重置
  battle.fieldMergeUsed = false;      // 戰地熔合：盤面上每組相鄰配方都會合成（每次結算重設）
  battle.twinSpawnsThisRound = 0;     // 雙子骰複製：每回合限 1 張
  battle.kaleidoSpawnsThisRound = 0;  // 萬花筒複製：每回合限 1 張
  battle.crucibleUsed = false;
  battle.relicAdrenalineUsed = false; // 腎上腺素注射器：緊急抽牌每回合重置
  clearRoundMarks();
  // v1.5.0 敵方棋子整場固定站位（舊制的「每回合重擲陣型」已廢除）：
  //   每顆獨立血量、打到剩幾顆就剩幾顆出手，不需要每回合重建
  const techDraw = battleTechHas("draw-core") && battle.round % 3 === 0 ? 1 : 0;
  const baseNeed = Math.max(0, currentHandSize() - battle.hand.length);
  const drawNeed = (baseNeed > 0 ? Math.max(1, baseNeed - abyssDrawPenalty()) : 0) + techDraw;
  drawCards(drawNeed);
  refreshItemHand();   // 物品卡獨立於抽牌：新回合只發回仍留在牌組的未使用卡
  ensureNumberCardFloor();   // 防卡手保底：新一輪手牌至少 2 張數字牌（物品卡淹沒手牌時也能補到底數）
  if (perpetualTpl && battle.hand.length < currentHandSize()) {
    battle.hand.push({ ...perpetualTpl, uid: uidSeq++ });
    log(`永動連鎖核心：複製臨時卡 ${perpetualTpl.value} 入手牌`);
  }
  consumeChaosDrawPending();   // 不穩定骰補償：上回合落空的奇數 → 本回合多抽
  if (applyMonsterRoundStart()) return;   // 保留倒下管線（行動值制下毒傷不再直接倒下）
  relicsOnTurnStart();    // 局內聖物：回合開始鉤子（破冰重錘在凍結後敲冰）
  releaseSettlementLock();   // 新回合回到出牌狀態，放開結算鎖
  document.getElementById("confirm-btn").disabled = false;
  renderBattle();
  if (typeof checkpointBattle === "function") checkpointBattle();
  showRoundBanner(battle.round + 1);   // 回合彈窗：新回合開始
}

/* ============================================================
 * 【戰鬥勝利 → 獎勵】
 * ============================================================ */
function battleVictory() {
  setResolving(false);   // v1.4.3：勝利瞬間解除「可看不可動」鎖定＋清殘留特效
  clearBattleFx();
  if (battle.tutorial) return tutorialVictory();   // 教學關卡：不發金幣、不進獎勵畫面
  // 戰後恢復行動值：恢復量隨「打過的怪物數」成長（基礎 + 每殺一隻 +2）＋永久被動加成
  // v1.4.6：行動值無上限 → 恢復不再封頂（聖泉／休息改為「即時補行動值」維持價值）
  const passiveBonus = 3 * ((run.passives && run.passives.recover) || 0);
  const recover = abyssReducedReward(CONFIG.actRecoverBase + CONFIG.actRecoverPerSlain * (run.slain || 0) + passiveBonus, 8);
  if (hasRelic("shard")) {
    log("碎裂戰徽：戰鬥勝利不自動回血");
  } else {
    run.act += recover;
    log(`戰後恢復 ${recover} 行動值（目前 ${run.act}）`);
  }
  run.slain = (run.slain || 0) + 1;
  updateHud();
  const cfg = battle.monsterConfig;
  const shrineTrialGold = Math.max(0, battle.shrineTrialReward || 0);
  battle.shrineTrialReward = 0;
  let gold = randBetween(cfg.goldMin, cfg.goldMax);
  if (run.arenaBonus) {
    gold *= 2;   // 競技場：勝利金幣加倍
    run.arenaBonus = false;
    log("競技場：勝利金幣加倍！");
  }
  gold = abyssReducedReward(gold, 6);
  run.gold += gold + shrineTrialGold;
  battle.active = false;
  battle.gameOver = true;
  // 黃金聖像：戰勝時額外獲得「剩餘護盾 ×1」金幣
  const hasGoldenIdol = battle.board.some(row =>
    row.some(c => c && c.type === "mech" && c.mech === "golden_idol"));
  let idolGold = 0;
  if (hasGoldenIdol && battle.shield > 0) {
    idolGold = battle.shield;
    run.gold += idolGold;
    log(`黃金聖像：剩餘護盾 ${battle.shield} → 額外 ${idolGold} 金幣`);
  }
  updateHud();
  if (shrineTrialGold > 0) log(`撐過泉水反噬：額外獲得 ${shrineTrialGold} 金幣。`);
  const totalGold = gold + idolGold + shrineTrialGold;
  log(`勝利！獲得 ${totalGold} 金幣`);
  // 局內聖物：勝利鉤子（聖物自身效果）；精英／BOSS 的掉落改為下方「聖物三選一」
  relicsOnBattleWin(battle.nodeType);
  if (typeof metaRecordBattleWin === "function") metaRecordBattleWin();

  document.getElementById("reward-gold").textContent = totalGold;
  sfx.play("victory");
  victoryConfetti(28);   // 勝利彩帶特效
  if (battle.nodeType === "normal") {
    // 普通戰鬥：底部彈出戰後商店（卡包抽卡，取代三選一獎勵）
    openPostShop(totalGold);
    return;
  }
  // 精英／Boss：先結算「聖物三選一」——從未持有的聖物池隨機開最多 3 個挑 1 個；
  // 未持有剩 1~2 個時照樣彈出、只列剩餘數量（優雅降級），全持有／已達上限才跳過。
  // 領取／跳過後才開獎勵卡畫面；Boss 的換層／通關結算（showCycleClear）要等
  // finishNode 之後才會跑，聖物選擇不會被換層邏輯蓋掉。
  const relicChoices = rollRelicChoices(3);
  if (relicChoices.length) {
    if (typeof saveActiveRun === "function") saveActiveRun({ kind: "relic", ids: relicChoices, gold: totalGold });
    showRelicChoice(relicChoices, () => openEliteBossReward(null, totalGold));
    return;
  }
  openEliteBossReward(null, totalGold);
}

// 精英／Boss 的三選一獎勵卡畫面（聖物三選一結束後才會開）
function openEliteBossReward(savedPool = null, goldEarned = 0) {
  // v1.4.x：第 2 層起的精英戰利品有機率含綠卡；續玩沿用原候選。
  const starChance = typeof runHighStarChance === "function" ? runHighStarChance() : 0;
  const pool = savedPool || buildRewardPool().map(tpl =>
    starChance > 0 && rand(100) < starChance ? { ...tpl, level: 3 + rand(3) } : tpl);
  document.getElementById("reward-gold").textContent = goldEarned;
  if (typeof saveActiveRun === "function") saveActiveRun({ kind: "reward", pool, gold: goldEarned });
  const row = document.getElementById("reward-cards");
  row.innerHTML = "";
  pool.forEach(tpl => {
    const card = makeCard({ ...tpl }, tpl.level || 0);
    const div = document.createElement("div");
    div.innerHTML = cardHtml(card);
    const el = div.firstChild;
    el.setAttribute("data-desc", cardDesc(card) + " ／ 點擊加入牌組");
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      showConfirm(`確定將「${cardName(card)}」加入牌組？`, () => pickRewardCard(tpl), "確定加入");
    });
    row.appendChild(div);
  });
  showScreen("reward");
}

function pickRewardCard(tpl) {
  const card = makeCard({ ...tpl }, tpl.level || 0);
  run.deck.push(card);
  updateHud();
  // 全屏彈窗展示獲得的卡，確認後才完成節點
  showCardPopup(card, "獲得卡牌", () => finishNode(), "收下");
}

function pickRewardUpgrade() {
  openDeckScreen("reward");
}
