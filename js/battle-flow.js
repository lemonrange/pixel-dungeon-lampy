"use strict";

/* ============================================================
 * 【戰鬥結算流程（battle-flow.js）】
 *   1. 結算狀態鎖與動畫節奏控制
 *   2. 棋盤特效、座標與彈道輔助
 *   3. 機制標籤、蓄力骰與混沌補償
 *   4. 戰地熔合（邏輯、真傷成長與預覽）
 *   5. 戰地熔合演出、超載與瞬發收尾
 *   6. 棋盤物品卡（func）兩段結算
 *   7. 確認攻擊與主結算管線（分段輔助 + runAttackSettlement）
 *   8. 怪物回合開始機制與深淵條約修正
 *   9. 戰鬥勝利與獎勵結算
 * ============================================================ */

/* ============================================================
 * 1. 結算狀態鎖與動畫節奏控制
 * ============================================================ */
const BOARD_DROP_MS = 280;

function settlementBusy() {
  if (battle.phase !== "SETTLING") return false;
  if (battle.animating) return true;
  battle.phase = "PLANNING";
  return false;
}

function clearFuseHolds() {
  const boardEl = (typeof document !== "undefined" && document) ? document.getElementById("board") : null;
  if (!boardEl || !boardEl.querySelectorAll) return;
  const els = boardEl.querySelectorAll(".fuse-hold");
  for (let i = 0; i < els.length; i++) {
    if (els[i] && els[i].remove) els[i].remove();
  }
}

function setResolving(on) {
  if (!on) {
    clearFuseHolds();
    bumpFuseFxGen();
  }
  const host = document.getElementById("battle-view");
  if (host && host.classList) host.classList.toggle("is-resolving", !!on);
}

function releaseSettlementLock() {
  clearFuseHolds();
  battle.animating = false;
  battle.phase = "PLANNING";
  setResolving(false);
  clearBattleFx();
}

function settleSpeedFactor() {
  const mode = (typeof OPTIONS !== "undefined" ? OPTIONS.settlement : "perCard");
  return mode === "quick" ? 0.25 : 1;
}

function settleMode() {
  return (typeof OPTIONS !== "undefined" ? OPTIONS.settlement : "perCard");
}

function animSleep(ms) {
  if (typeof OPTIONS !== "undefined" && OPTIONS.reducedMotion) return Promise.resolve();
  const scaled = Math.max(0, Math.floor(ms * settleSpeedFactor()));
  if (scaled < 4) return Promise.resolve();
  return sleep(scaled);
}

function feedbackMotionOff() {
  if (typeof __test !== "undefined") return true;
  if (settleSpeedFactor() < 1) return true;
  try {
    if (typeof window !== "undefined" && window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  } catch (e) { /* 沒有 matchMedia 的環境照常播 */ }
  return false;
}

function formatRollBoardText(value) {
  const rounded = Math.round(value);
  return (typeof formatBoardNumber === "function") ? formatBoardNumber(rounded) : String(rounded);
}

function applyRollBoardDisplay(el, value) {
  const text = formatRollBoardText(value);
  const floats = (typeof el.querySelectorAll === "function")
    ? Array.prototype.slice.call(el.querySelectorAll(".cell-float"))
    : [];
  el.textContent = text;
  if (floats.length && typeof el.appendChild === "function") {
    floats.forEach(node => el.appendChild(node));
  }
  if (el.style && typeof fitBoardNumberFontSize === "function") {
    el.style.fontSize = fitBoardNumberFontSize(text);
  }
}

async function rollNumber(el, from, to) {
  if (!el) return;
  const target = Math.round(to);
  if (settleMode() === "quick") {
    applyRollBoardDisplay(el, target);
    return;
  }
  if (Math.round(from) === target) { applyRollBoardDisplay(el, target); return; }
  const steps = 5;
  for (let i = 1; i <= steps; i++) {
    applyRollBoardDisplay(el, from + (target - from) * i / steps);
    await animSleep(40);
  }
  applyRollBoardDisplay(el, target);
  if (el.classList) {
    el.classList.remove("num-pop");
    void el.offsetWidth;
    el.classList.add("num-pop");
  }
}

async function flyOrb(fromEl, toEl, opts) {
  const o = opts || {};
  const duration = o.duration || 130;
  await orbBarrage([{ el: fromEl, label: o.label, large: o.large }], toEl,
    { duration: duration, stagger: 0, speed: settleSpeedFactor() });
}

async function playAttackAnimation(result) {
  await runAttackSettlement(result);
}

/* ============================================================
 * 2. 棋盤特效、座標與彈道輔助
 * ============================================================ */
const FLOAT_LANES = [[-46, 2], [46, 4], [0, -8], [-23, 9], [23, -3]];
let floatLane = 0;
let boardFxGeneration = 0;

function cellEl(r, c) {
  return document.getElementById("board").children[r * CONFIG.gridSize + c];
}

function floatNumber(avatarId, text, cls) {
  const avatar = document.getElementById(avatarId);
  if (!avatar || !avatar.appendChild) return;
  const span = document.createElement("span");
  const isDmg = cls === "damage";
  const tier = isDmg ? damageTier(text) : "";
  span.className = "float-num " + cls + (tier ? " " + tier : "");
  span.textContent = tier === "big-blast" ? text + "!!" : text;
  if (span.style && span.style.setProperty) {
    const lane = FLOAT_LANES[floatLane++ % FLOAT_LANES.length];
    span.style.setProperty("--fx-dx", (lane[0] + rand(5) - 2) + "px");
    span.style.setProperty("--fx-dy", (lane[1] + rand(5) - 2) + "px");
  }
  avatar.appendChild(span);
  const life = !isDmg ? 450 : (tier === "big-blast" ? 800 : (tier === "big-hit" ? 650 : 400));
  setTimeout(() => span.remove(), life);
  if (tier === "big-blast") hitSparks(avatar);
}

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

function armFuseImpact(el) {
  if (!el || !el.classList) return;
  el.classList.remove("fuse-impact");
  el.classList.remove("fuse-impact-m1");
  void el.offsetWidth;
  el.classList.add("fuse-impact");
}

/* ============================================================
 * 3. 機制標籤、蓄力骰與混沌補償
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
      card.chargeRounds = Math.max(0, before - 1);
      card.primed = card.chargeRounds >= 2;
      hit++;
    }
  }
  if (hit) log(`怪物的攻擊震掉了 ${hit} 張蓄力骰的 1 層蓄能（最低 0，數值保留）`);
}

function consumeChaosDrawPending() {
  const n = battle.chaosDrawPending || 0;
  if (n > 0) {
    drawCards(n);
    log(`不穩定骰補償：本回合多抽 ${n} 張牌`);
    battle.chaosDrawPending = 0;
  }
}

/* ============================================================
 * 4. 戰地熔合（邏輯、真傷成長與預覽）
 * ============================================================ */
const FUSION_TRUE_ROUND_STEP = 3, FUSION_TRUE_ROUND_ADD = 2;
const FUSION_TRUE_DEPTH_STEP = 3, FUSION_TRUE_DEPTH_ADD = 1;
const FUSION_TRUE_COMBO_ADD = 2;
const FUSION_TRUE_SHRINE_ADD = 2;
const FUSION_TRUE_BONUS_CAP = 12;

let announcedFusionPairs = new Set();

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

function fusionSplashBase(a, b) {
  const isNonNumberMaterial = card => card?.type === "mech" || card?.type === "func";
  if (isNonNumberMaterial(a) && isNonNumberMaterial(b)) {
    const stars = Math.max(0, a.level || 0) + Math.max(0, b.level || 0);
    return Math.min(8, 2 + Math.floor(stars / 2));
  }
  return Math.max(0, ((a && a.min) || 0) + ((b && b.min) || 0));
}

function fusionSplashDamage(a, b, mergeIndex, opts) {
  const base = fusionSplashBase(a, b);
  if (base <= 0) return 0;
  return base + fusionTrueBonus(mergeIndex, opts);
}

// 預覽與實際濺射共用修正後的基礎、成長與聖物加成。
function fieldMergeSplashProfile(a, b, mergeIndex) {
  const rawBase = fusionSplashBase(a, b);
  const base = Math.max(0, rawBase - abyssBattleAmount(4));
  const bonus = rawBase > 0
    ? fusionTrueBonus(mergeIndex, { shrine: (battle.shrineFusionJump || 0) > 0 }) : 0;
  const relicBonus = (typeof hasRelic === "function" && hasRelic("tongs") ? 2 : 0) +
    (typeof hasRelic === "function" && hasRelic("cube") ? 4 : 0);
  return { base, bonus, relicBonus, total: base + bonus + relicBonus };
}

function fusionTruePreview() {
  const idle = { groups: 0, splashEach: 0, total: 0, base: 0, bonus: 0, relicBonus: 0, alive: 0, lethalPieces: [] };
  if (typeof battle === "undefined" || !battle || !battle.board) return idle;
  if (battle.animating || battle.gameOver || battle.phase === "SETTLING" || battle.fieldMergeUsed) return idle;
  const pairs = (typeof fieldMergePreviewPairs === "function") ? fieldMergePreviewPairs() : [];
  if (!pairs.length) return idle;
  let base = 0, bonus = 0, relicBonus = 0, splashEach = 0;
  pairs.forEach((p, i) => {
    const splash = fieldMergeSplashProfile(p.a, p.b, i);
    base += splash.base;
    bonus += splash.bonus;
    relicBonus += splash.relicBonus;
    splashEach += splash.total;
  });
  const alive = (typeof aliveEnemyPieces === "function") ? aliveEnemyPieces() : [];
  const lethalPieces = splashEach > 0
    ? alive.filter(p => p && p.hp != null && p.hp > 0 && splashEach >= p.hp)
    : [];
  return {
    groups: pairs.length,
    splashEach: splashEach,
    total: alive.reduce((sum, p) => sum + Math.min(Math.max(0, p.hp || 0), splashEach), 0),
    base: base,
    bonus: bonus,
    relicBonus: relicBonus,
    alive: alive.length,
    lethalPieces: lethalPieces,
  };
}

function findFieldMergePair() {
  if (!battle.board) return null;
  const N = CONFIG.gridSize;
  const pairs = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        const r2 = r + dr, c2 = c + dc;
        if (r2 >= N || c2 >= N) continue;
        const a = battle.board[r][c], b = battle.board[r2][c2];
        if (!a || !b || a === b) continue;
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

function _applyFieldMergeCardGrowth(res) {
  const card = res.card;
  if (card.type !== "number") return;
  const lo = card.min != null ? card.min : 0;
  const hi = card.max != null ? card.max : lo;
  if (res.card.value == null || res.card.value < lo || res.card.value > hi) {
    res.card.value = rollCardValue(res.card);
  }
  if (!battle.shrineFusionJumpUsed && battle.shrineFusionJump > 0) {
    const before = card.value;
    card.value = Math.min(hi, before + battle.shrineFusionJump);
    battle.shrineFusionJumpUsed = true;
    if (card.value > before) log(`聖泉祝福：融合產物點數 ${before} → ${card.value}`);
  }
}

function _placeFieldMergeProduct(card, anchor, N) {
  let placed = false;
  const trySpot = (r, c) => {
    if (placed) return;
    const cells = shapeCells(card, r, c);
    if (cells.some(p => p.r < 0 || p.c < 0 || p.r >= N || p.c >= N || battle.board[p.r][p.c])) return;
    cells.forEach(p => { battle.board[p.r][p.c] = card; });
    card.anchor = { r, c };
    placed = true;
  };
  trySpot(anchor.r, anchor.c);
  if (!placed) {
    for (let r = 0; r < N && !placed; r++) {
      for (let c = 0; c < N && !placed; c++) trySpot(r, c);
    }
  }
  if (!placed) battle.hand.push(card);
}

function _applyFieldMergeSplash(a, b, mergeCount) {
  const { base, bonus, relicBonus, total: splash } = fieldMergeSplashProfile(a, b, mergeCount);
  if (splash > 0 && typeof aliveEnemyPieces === "function") {
    const hpBefore = battle.monsterHp;
    const targets = aliveEnemyPieces();
    targets.forEach(p => {
      applyEnemyHpLoss(p, splash, true);
      if (p.hp <= 0) p.pendingKill = true;
    });
    if (typeof syncMonsterHpFromPieces === "function") syncMonsterHpFromPieces();
    rememberLethalMonsterHud(hpBefore);
    if (targets.length) {
      battle.pendingSplashFx = (battle.pendingSplashFx || 0) + splash;
      battle.pendingSplashTrue = true;
      const detail = bonus > 0 || relicBonus > 0
        ? `：基礎 ${base} ＋ 成長/連動 +${bonus}${relicBonus > 0 ? ` ＋ 聖物 +${relicBonus}` : ""}` : "";
      log(`合體瞬發：${cardName(a)}＋${cardName(b)} 對敵方全體濺射 ${splash} 傷害（真傷${detail}）`);
    }
  }
}

function _captureCellVisual(el) {
  if (!el) return null;
  const cs = (typeof window !== "undefined" && window.getComputedStyle)
    ? window.getComputedStyle(el) : null;
  return {
    html: el.innerHTML || "",
    background: cs ? cs.backgroundColor : "",
    border: cs ? cs.borderTopColor : "",
    color: cs ? cs.color : "",
  };
}

function _applyCardVisual(targetEl, snap) {
  if (!targetEl || !snap) return;
  targetEl.innerHTML = snap.html != null ? snap.html : "";
  if (targetEl.style) {
    if (snap.background && snap.background !== "rgba(0, 0, 0, 0)" && snap.background !== "transparent") {
      targetEl.style.background = snap.background;
    }
    if (snap.border) targetEl.style.borderColor = snap.border;
    if (snap.color) targetEl.style.color = snap.color;
  }
}

function _captureFuseEntrySnapshots(entry) {
  entry.snaps = {};
  for (const m of entry.materials) {
    const el = cellEl(m.r, m.c);
    const snap = _captureCellVisual(el);
    if (snap) entry.snaps[m.r + "," + m.c] = snap;
  }
  const anchorEl = entry.anchor ? cellEl(entry.anchor.r, entry.anchor.c) : null;
  const hold = _captureCellVisual(anchorEl);
  if (hold && hold.html) entry.hold = hold;
}

function _mountFuseOverlays(lastMerge, mountedAnchors) {
  const anchorAfter = lastMerge.anchor ? cellEl(lastMerge.anchor.r, lastMerge.anchor.c) : null;
  const anchorKey = lastMerge.anchor ? (lastMerge.anchor.r + "," + lastMerge.anchor.c) : "";
  if (anchorAfter && lastMerge.hold && anchorAfter.appendChild && (!mountedAnchors || !mountedAnchors.has(anchorKey))) {
    const holdEl = document.createElement("div");
    holdEl.className = "fuse-hold";
    _applyCardVisual(holdEl, lastMerge.hold);
    anchorAfter.appendChild(holdEl);
    lastMerge.holdEl = holdEl;
    if (mountedAnchors) mountedAnchors.add(anchorKey);
  }
  lastMerge.sliderEls = [];
  if (lastMerge.anchor) {
    for (const m of lastMerge.materials) {
      const dc = lastMerge.anchor.c - m.c;
      const dr = lastMerge.anchor.r - m.r;
      if (!dc && !dr) continue;
      const fromEl = cellEl(m.r, m.c);
      if (!fromEl || !fromEl.appendChild) continue;
      const key = m.r + "," + m.c;
      const ghost = document.createElement("div");
      ghost.className = "fuse-slider";
      _applyCardVisual(ghost, lastMerge.snaps && lastMerge.snaps[key]);
      if (ghost.style && typeof ghost.style.setProperty === "function") {
        const moveX = (anchorAfter && typeof anchorAfter.offsetLeft === "number" && typeof fromEl.offsetLeft === "number" && anchorAfter.offsetLeft !== fromEl.offsetLeft)
          ? (anchorAfter.offsetLeft - fromEl.offsetLeft) + "px"
          : (dc * FUSE_STEP_PX) + "px";
        const moveY = (anchorAfter && typeof anchorAfter.offsetTop === "number" && typeof fromEl.offsetTop === "number" && anchorAfter.offsetTop !== fromEl.offsetTop)
          ? (anchorAfter.offsetTop - fromEl.offsetTop) + "px"
          : (dr * FUSE_STEP_PX) + "px";
        ghost.style.setProperty("--fx-dx", String(dc));
        ghost.style.setProperty("--fx-dy", String(dr));
        ghost.style.setProperty("--fx-move-x", moveX);
        ghost.style.setProperty("--fx-move-y", moveY);
        ghost.style.setProperty("--fx-anticipation-x", dc === 0 ? "0px" : (dc > 0 ? "-2px" : "2px"));
        ghost.style.setProperty("--fx-anticipation-y", dr === 0 ? "0px" : (dr > 0 ? "-2px" : "2px"));
      }
      fromEl.appendChild(ghost);
      lastMerge.sliderEls.push({ key, el: ghost });
    }
  }
}

function _snapshotAndMountFuseOverlays(lastMerge, dirty) {
  _captureFuseEntrySnapshots(lastMerge);
  if (typeof renderBoardCellsAt === "function") renderBoardCellsAt(dirty);
  _mountFuseOverlays(lastMerge);
}

function tryFieldMerge() {
  if (!battle.board) return null;
  const merged = [];
  const allDirty = new Set();
  let product = null;
  const N = CONFIG.gridSize;
  for (let guard = 0; guard < 16; guard++) {
    const pick = findFieldMergePair();
    if (!pick) break;
    const { a, b, res } = pick;
    const footA = footprintOf(battle.board, a);
    const footB = footprintOf(battle.board, b);
    const preAnchor = a.anchor ? { r: a.anchor.r, c: a.anchor.c } : { r: pick.r, c: pick.c };
    const preEntry = {
      materials: footA.map(p => ({ r: p.r, c: p.c, card: a }))
        .concat(footB.map(p => ({ r: p.r, c: p.c, card: b }))),
      anchor: preAnchor,
    };
    _captureFuseEntrySnapshots(preEntry);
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
    _applyFieldMergeCardGrowth(res);

    const touched = [];
    footA.forEach(p => { touched.push(p); battle.board[p.r][p.c] = null; });
    footB.forEach(p => { touched.push(p); battle.board[p.r][p.c] = null; });
    _placeFieldMergeProduct(res.card, preAnchor, N);
    if (res.card.anchor) {
      shapeCells(res.card, res.card.anchor.r, res.card.anchor.c).forEach(p => { touched.push(p); });
    }
    const costText = res.cost
      ? `（付出 ${res.cost.gold ? res.cost.gold + " 金幣" : ""}${res.cost.gold && res.cost.act ? "＋" : ""}${res.cost.act ? res.cost.act + " 行動值" : ""}）`
      : "";
    log(`戰地熔合：${cardName(a)}＋${cardName(b)} → ${cardName(res.card)}${costText}`);
    relicsOnFusionSuccess();
    _applyFieldMergeSplash(a, b, merged.length);

    const fusionGate = !battle.tutorial && typeof run !== "undefined" && run && run.layer >= 3;
    if (fusionGate) {
      battle.fusionMult = Math.round((((battle.fusionMult == null) ? 1 : battle.fusionMult) + 0.2) * 100) / 100;
    }
    if (fusionGate && (res.card.min || 0) + (res.card.max || 0) > 30) battle.pendingOverload = true;

    const dirty = new Set();
    touched.forEach(p => {
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = p.r + dr, cc = p.c + dc;
        if (rr >= 0 && rr < N && cc >= 0 && cc < N) {
          const k = rr + "," + cc;
          dirty.add(k);
          allDirty.add(k);
        }
      }
    });
    const entry = {
      label: `${cardName(a)}＋${cardName(b)} → ${cardName(res.card)}`,
      trueDamage: true,
      materials: preEntry.materials,
      snaps: preEntry.snaps,
      hold: preEntry.hold,
      anchor: res.card.anchor ? { r: res.card.anchor.r, c: res.card.anchor.c } : null,
      product: res.card,
      cells: [...dirty].map(s => {
        const [r, c] = s.split(",").map(Number);
        return { r, c };
      }),
    };
    merged.push(entry);
    product = res.card;
  }
  if (!merged.length) return null;
  if (typeof renderBoardCellsAt === "function") renderBoardCellsAt(allDirty);
  const mountedAnchors = new Set();
  merged.forEach(entry => _mountFuseOverlays(entry, mountedAnchors));
  if (typeof metaRecordFusion === "function") metaRecordFusion(merged.length);
  if (!battle.techFusionUsed && battleTechHas("draw-b", 6)) {
    battle.techFusionUsed = true;
    grantBattleTechShield(3, "餘溫微調", "Ember Buffer");
  }
  battle.fieldMergeUsed = true;
  battle.pendingMergeFx = merged.length === 1 ? merged[0] : merged;
  updateHud();
  if (typeof renderFusionHints === "function") renderFusionHints();
  return product;
}

function fuseReadyCells() {
  const out = new Set();
  if (!battle.board || battle.fieldMergeUsed || battle.animating) return out;
  if (battle.phase === "SETTLING") return out;
  fieldMergePreviewPairs().forEach(p => {
    footprintOf(battle.board, p.a).forEach(cl => out.add(cl.r + "," + cl.c));
    footprintOf(battle.board, p.b).forEach(cl => out.add(cl.r + "," + cl.c));
  });
  return out;
}

function previewFieldMerge() {
  if (battle.animating || !battle.board || battle.fieldMergeUsed) return;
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

function fieldMergePreviewPairs() {
  if (!battle.board || battle.fieldMergeUsed) return [];
  const N = CONFIG.gridSize;
  const raw = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        const r2 = r + dr, c2 = c + dc;
        if (r2 >= N || c2 >= N) continue;
        const a = battle.board[r][c], b = battle.board[r2][c2];
        if (!a || !b || a === b) continue;
        const res = findMerge(a, b);
        if (!res.ok || (res.kind !== "recipe" && res.kind !== "upgrade")) continue;
        if (res.cost) {
          if (res.cost.gold && run.gold < res.cost.gold) continue;
          if (res.cost.act && run.act <= res.cost.act) continue;
        }
        raw.push({ r, c, r2, c2, dr, dc, a, b, res });
      }
    }
  }
  raw.sort((p, q) => (p.res.kind === "recipe" ? 0 : 1) - (q.res.kind === "recipe" ? 0 : 1));
  const used = new Set();
  const out = [];
  for (const p of raw) {
    const cells = footprintOf(battle.board, p.a).concat(footprintOf(battle.board, p.b));
    if (cells.some(cl => used.has(cl.r + "," + cl.c))) continue;
    cells.forEach(cl => used.add(cl.r + "," + cl.c));
    out.push(p);
  }
  return out;
}

/* 拖曳期間棋盤固定：先建一次「不含被拖卡」的基底配對快照，
 * 之後每個懸停格只重算與被拖卡相鄰的配對（原實作每跨一格就整盤複製＋重掃）。 */
function buildBasePairSnapshot() {
  if (!battle.board) return null;
  const N = CONFIG.gridSize;
  const list = [];
  for (let rr = 0; rr < N; rr++) {
    for (let cc = 0; cc < N; cc++) {
      for (let d = 0; d < 2; d++) {
        const dr = d === 0 ? 0 : 1, dc = d === 0 ? 1 : 0;
        const r2 = rr + dr, c2 = cc + dc;
        if (r2 >= N || c2 >= N) { list.push(null); continue; }
        const a = battle.board[rr][cc], b = battle.board[r2][c2];
        if (!a || !b || a.owner === "enemy" || b.owner === "enemy") { list.push(null); continue; }
        const res = findMerge(a, b);
        const ok = res.ok && (res.kind === "recipe" || res.kind === "upgrade") &&
          !(res.cost && ((res.cost.gold && run.gold < res.cost.gold) || (res.cost.act && run.act <= res.cost.act)));
        list.push(ok ? { r: rr, c: cc, a, b, res } : null);
      }
    }
  }
  return { list };
}

function previewFieldFusionAt(card, r, c, base) {
  if (!card || battle.animating || battle.gameOver || !battle.board) return null;
  if (battle.phase === "SETTLING" || battle.fieldMergeUsed) return null;
  const chk = canPlaceAt(card, r, c);
  if (!chk.ok) return null;
  const N = CONFIG.gridSize;
  const near = new Set(shapeCells(card, r, c).map(p => p.r * N + p.c));
  const pairs = [];
  const pushPair = (a, b, rr, cc) => {
    if (!a || !b) return;
    if (a.owner === "enemy" || b.owner === "enemy") return;
    const res = findMerge(a, b);
    if (!res.ok || (res.kind !== "recipe" && res.kind !== "upgrade")) return;
    if (res.cost) {
      if (res.cost.gold && run.gold < res.cost.gold) return;
      if (res.cost.act && run.act <= res.cost.act) return;
    }
    pairs.push({ r: rr, c: cc, a, b, res });
  };
  for (let rr = 0; rr < N; rr++) {
    for (let cc = 0; cc < N; cc++) {
      for (let d = 0; d < 2; d++) {
        const dr = d === 0 ? 0 : 1, dc = d === 0 ? 1 : 0;
        const r2 = rr + dr, c2 = cc + dc;
        if (r2 >= N || c2 >= N) continue;
        const n1 = near.has(rr * N + cc), n2 = near.has(r2 * N + c2);
        if (!n1 && !n2) {
          // 與被拖卡不相鄰的配對：拖曳期間棋盤不變，直接用快照結果
          if (base) {
            const cached = base.list[(rr * N + cc) * 2 + d];
            if (cached) pairs.push(cached);
          } else {
            pushPair(battle.board[rr][cc], battle.board[r2][c2], rr, cc);
          }
          continue;
        }
        if (n1 && n2) continue;   // 兩格都是被拖卡形狀格：近格原本必為空（canPlaceAt 保證），無既有配對
        // 近格一側換成被拖卡，與原虛擬棋盤語意一致（n1 在前 → card 為 a）
        if (n1) pushPair(card, battle.board[r2][c2], rr, cc);
        else pushPair(battle.board[rr][cc], card, rr, cc);
      }
    }
  }
  if (!pairs.length) return null;
  const pick = pairs.find(p => p.res.kind === "recipe") || pairs[0];
  if (pick.a !== card && pick.b !== card) return null;
  const partner = pick.a === card ? pick.b : pick.a;
  const partnerCells = footprintOf(battle.board, partner);
  return { a: pick.a, b: pick.b, res: pick.res, partner, partnerCells };
}

/* ============================================================
 * 5. 戰地熔合演出、超載與瞬發收尾
 * ============================================================ */
const FUSE_SLIDE_MS = 150;
const FUSE_MAGNET_MS = 180;
const FUSE_CHARGE_MS = 90;
const FUSE_STEP_PX = 54;
const FUSE_IMPACT_MS = 340;
const FUSE_MERGE_SURGE_MS = 480;
const FUSE_SETTLE_MS = 560;
const FUSE_LAND_MS = 120;
const FUSE_HITSTOP_MS = 90;
const SPLASH_BEAT_MS = 140;

function bumpFuseFxGen() {
  battle.fuseFxGen = (battle.fuseFxGen || 0) + 1;
  return battle.fuseFxGen;
}

function fuseFxStale(gen) {
  return !battle || battle.fuseFxGen !== gen;
}

function fuseNodeAttached(el) {
  if (!el) return false;
  if (el.isConnected != null) return !!el.isConnected;
  if (el.parentNode) return true;
  if (el.parent && el.parent.children) return el.parent.children.indexOf(el) >= 0;
  return false;
}

async function playFieldMergeFx() {
  const raw = battle.pendingMergeFx;
  if (!raw) return;
  battle.pendingMergeFx = null;
  const list = Array.isArray(raw) ? raw : [raw];
  const gen = bumpFuseFxGen();
  clearFuseImpactCells();
  for (let i = 0; i < list.length; i++) {
    await playOneFieldMergeFx(list[i], i, list.length, gen);
    if (fuseFxStale(gen)) break;
    if (i < list.length - 1) await animSleep(80);
  }
}

function _prepareMergeSlideNodes(info, anchor, holdEl) {
  const boardEl = document.getElementById("board");
  const preSlides = new Map();
  ((info.sliderEls) || []).forEach(s => {
    if (s && s.el && fuseNodeAttached(s.el)) preSlides.set(s.key, s.el);
  });
  const slides = [], extras = [], chargeEls = [], liftHosts = [];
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
    const snapObj = info.snaps && info.snaps[key];
    const snapFallback = (typeof snapObj === "string") ? { html: snapObj } : (snapObj || { html: fromEl.innerHTML || "" });
    const dc = anchor.c - m.c;
    const dr = anchor.r - m.r;
    if (fromEl.classList) {
      fromEl.classList.add("fuse-charge");
      chargeEls.push(fromEl);
    }
    if (dc !== 0 || dr !== 0) {
      const anchorEl = cellEl(anchor.r, anchor.c);
      const track = document.createElement("div");
      track.className = "fuse-track";
      if (track.style && typeof track.style.setProperty === "function") {
        track.style.setProperty("--fx-rot", Math.round(Math.atan2(dr, dc) * 180 / Math.PI) + "deg");
        track.style.setProperty("--fx-len", Math.round(Math.sqrt(dc * dc + dr * dr) * FUSE_STEP_PX) + "px");
      }
      fromEl.appendChild(track);
      extras.push(track);
      let ghost = preSlides.get(key) || null;
      if (!ghost) {
        ghost = document.createElement("div");
        ghost.className = "fuse-slider";
        _applyCardVisual(ghost, snapFallback);
        if (ghost.style && typeof ghost.style.setProperty === "function") {
          const moveX = (anchorEl && typeof anchorEl.offsetLeft === "number" && typeof fromEl.offsetLeft === "number" && anchorEl.offsetLeft !== fromEl.offsetLeft)
            ? (anchorEl.offsetLeft - fromEl.offsetLeft) + "px"
            : (dc * FUSE_STEP_PX) + "px";
          const moveY = (anchorEl && typeof anchorEl.offsetTop === "number" && typeof fromEl.offsetTop === "number" && anchorEl.offsetTop !== fromEl.offsetTop)
            ? (anchorEl.offsetTop - fromEl.offsetTop) + "px"
            : (dr * FUSE_STEP_PX) + "px";
          ghost.style.setProperty("--fx-dx", String(dc));
          ghost.style.setProperty("--fx-dy", String(dr));
          ghost.style.setProperty("--fx-move-x", moveX);
          ghost.style.setProperty("--fx-move-y", moveY);
          ghost.style.setProperty("--fx-anticipation-x", dc === 0 ? "0px" : (dc > 0 ? "-2px" : "2px"));
          ghost.style.setProperty("--fx-anticipation-y", dr === 0 ? "0px" : (dr > 0 ? "-2px" : "2px"));
        }
        fromEl.appendChild(ghost);
      }
      slides.push(ghost);
      if (fromEl.classList) liftHosts.push(fromEl);
    }
  }
  return { slides, chargeEls, liftHosts, cleanupLocal };
}

function _triggerMergeImpact(info, anchor, gen) {
  if (!anchor) return;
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
    armFuseImpact(el);
    el.classList.add("fuse-impact-m1");
    const impactSeq = (el.__fuseImpactSeq || 0) + 1;
    el.__fuseImpactSeq = impactSeq;
    el.classList.add("fuse-land");
    setTimeout(() => {
      if (fuseFxStale(gen)) return;
      if (el.__fuseImpactSeq !== impactSeq) return;
      if (el.classList) el.classList.remove("fuse-impact");
    }, FUSE_IMPACT_MS);
    setTimeout(() => {
      if (el.__fuseImpactSeq === impactSeq && el.classList) el.classList.remove("fuse-impact-m1");
    }, FUSE_MERGE_SURGE_MS);
  });
  const anchorEl = cellEl(anchor.r, anchor.c);
  if (typeof fuseShockwave === "function") fuseShockwave(anchorEl);
  if (anchorEl && anchorEl.appendChild) {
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
    const pop = document.createElement("span");
    pop.className = "fuse-float-txt" + (anchor.r === 0 ? " float-row0" : "");
    pop.textContent = typeof I18N !== "undefined" && I18N ? I18N.t("融合！") : "融合！";
    anchorEl.appendChild(pop);
    setTimeout(() => { if (pop && pop.remove) pop.remove(); }, 760);
  }
}

async function playOneFieldMergeFx(info, index, total, gen) {
  const anchor = info.anchor;
  const holdEl = info.holdEl || null;
  if (typeof clearFuseArrows === "function") clearFuseArrows();
  if (!anchor) {
    if (holdEl && holdEl.remove) holdEl.remove();
    return;
  }
  const { slides, chargeEls, liftHosts, cleanupLocal } = _prepareMergeSlideNodes(info, anchor, holdEl);
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("pickup");
  await new Promise(res => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => requestAnimationFrame(() => res()));
    } else setTimeout(res, 32);
  });
  chargeEls.forEach(el => { if (el.classList) el.classList.add("fuse-drop-settle"); });
  await animSleep(90);
  chargeEls.forEach(el => { if (el.classList) el.classList.remove("fuse-drop-settle"); });
  if (fuseFxStale(gen)) { cleanupLocal(); return; }
  await animSleep(FUSE_CHARGE_MS);
  if (fuseFxStale(gen)) { cleanupLocal(); return; }
  liftHosts.forEach(el => { if (el.classList) el.classList.add("fuse-lifting"); });
  slides.forEach(s => { if (s.classList) s.classList.add("fly"); });
  await animSleep(FUSE_SLIDE_MS);
  await animSleep(FUSE_MAGNET_MS - FUSE_SLIDE_MS);
  if (fuseFxStale(gen)) { cleanupLocal(); return; }
  slides.forEach(s => {
    if (!s || !s.classList) return;
    s.classList.remove("fly");
    s.classList.add("land");
  });
  await animSleep(FUSE_LAND_MS);
  if (fuseFxStale(gen)) { cleanupLocal(); return; }

  cleanupLocal();
  if (typeof clearFuseArrows === "function") clearFuseArrows();
  fxMergeBurst();
  if (typeof hitstop === "function") hitstop(FUSE_HITSTOP_MS);
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("fuse");
  _triggerMergeImpact(info, anchor, gen);

  log(`戰地熔合完成${total > 1 ? `（${index + 1}/${total}）` : ""}：${info.label}`);
  await animSleep(total > 2 ? 140 : 220);
}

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

async function finalizeSplashFx() {
  const splash = battle.pendingSplashFx || 0;
  const doomed = (battle.enemyPieces || []).filter(p => p && p.pendingKill);
  battle.splashFxOrder = [];
  if (splash > 0) {
    const isTrueDamage = battle.pendingSplashTrue === true;
    const tier = (typeof forceTier === "function")
      ? forceTier(splash, { trueDamage: isTrueDamage, lethal: doomed.length > 0, maxHp: battle.monsterMaxHp })
      : "light";
    (battle.enemyPieces || []).forEach(p => {
      if (!p || p.cleared) return;
      const pel = (typeof cellEl === "function") ? cellEl(p.r, p.c) : null;
      if (pel && pel.classList) pel.classList.add("hit-react");
    });
    battle.splashFxOrder.push("flash");
    if (!feedbackMotionOff()) await animSleep(SPLASH_BEAT_MS);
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
  doomed.forEach(p => {
    delete p.pendingKill;
    if (typeof killEnemyPiece === "function") killEnemyPiece(p);
  });
  if (splash > 0) battle.splashFxOrder.push("shatter");
  battle.pendingSplashFx = 0;
  if (doomed.length && !feedbackMotionOff()) await animSleep(SPLASH_BEAT_MS);
}

/* ============================================================
 * 6. 棋盤物品卡（func）兩段結算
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

function _applyOneBoardItem(item, twice) {
  const lvl = item.level || 0;
  const badge = (text, kind) => {
    if (item.anchor && typeof floatBoardBadge === "function") {
      floatBoardBadge(item.anchor.r, item.anchor.c, text, kind || "special");
    }
  };
  switch (item.func) {
    case "heal": {
      const desper = run.act <= (CONFIG.desperActLow || 15);
      const amt = (15 + 8 * lvl) * (desper ? 2 : 1) * (twice ? 2 : 1);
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
      let removed = null, idx = -1, low = Infinity;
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
}

function applyBoardItems(stage) {
  const items = boardItemCards();
  if (!items.length) return;
  const pass = stage === "pre" ? ITEM_PRE_FUNCS : ITEM_POST_FUNCS;
  if (stage === "pre" && items.some(it => it.func === "haste")) battle.roundItemDouble = true;
  const twice = !!battle.roundItemDouble;
  for (const item of items) {
    if (pass.indexOf(item.func) < 0) continue;
    item.consumed = true;
    _applyOneBoardItem(item, twice);
    const fdef = FUNC_CARDS[item.func];
    log(`${fdef ? fdef.name : "物品卡"} 已使用，完成結算後永久移除`);
  }
}

/* ============================================================
 * 7. 確認攻擊與主結算管線
 * ============================================================ */
function _applyConfirmAttackBonuses(result) {
  const numOnBoard = battle.board.flat().filter(c => c && c.type === "number").length;
  if (hasRelic("scope") && numOnBoard === 1 && !(battle.roundPierceMult > 1) && result.total > 0) {
    battle.roundPierceMult = 1.5;
    log("精密準星：本回合只打 1 張數字牌，觸發狙擊 ×1.5");
  }
  if (battle.roundPierceMult > 1 && result.total > 0) {
    const before = result.total;
    result.pierceBonus = Math.max(1, Math.round(before * (battle.roundPierceMult - 1)));
    result.total += result.pierceBonus;
    log(`狙擊：總傷害 ×${battle.roundPierceMult}（${before} → ${result.total}）`);
  }
  const desperMult = run.act <= (CONFIG.desperActCritical || 8) ? 2
    : (run.act <= (CONFIG.desperActLow || 15) ? 1.5 : 1);
  result.desperation = desperMult > 1 ? Math.max(1, Math.round(result.total * (desperMult - 1))) : 0;
  if (result.desperation > 0) {
    result.total += result.desperation;
    log(`不屈共鳴 ×${desperMult}：行動值見底，追加 ${result.desperation} 傷害！`);
  }
  if (battle.roundExpose && result.total > 0) {
    result.vulnerable = Math.max(1, Math.round(result.total * 0.3));
    result.total += result.vulnerable;
    log(`破防：怪物本回合受到傷害 +30%，追加 ${result.vulnerable} 傷害！`);
  }
  if (hasRelic("scale") && result.total > 0) {
    const perHit = Math.min(6, Math.floor((run.gold || 0) / 50));
    const add = perHit * numOnBoard;
    if (add > 0) {
      result.goldBonus = add;
      result.total += add;
      log(`貪婪天平：${run.gold}G → 每擊 +${perHit}，追加 ${add} 傷害`);
    }
  }
  if (hasRelic("beads") && result.total > 0 && (run.deck || []).length <= 10) {
    const before = result.total;
    result.total = Math.round(before * 1.25);
    result.beadsBonus = result.total - before;
    log(`空明念珠：牌庫 ${run.deck.length} 張 ≤ 10，傷害 ×1.25（${before} → ${result.total}）`);
  }
  if (hasRelic("shard") && result.total > 0) {
    const maxAct = run.maxAct || CONFIG.playerMaxAct || 50;
    if (run.act <= maxAct * 0.5) {
      const before = result.total;
      result.total = Math.round(before * 1.5);
      result.shardBonus = result.total - before;
      log(`碎裂戰徽：HP ≤ 50%，不屈 ×1.5（${before} → ${result.total}）`);
    }
  }
  const resonance = battle.fusionMult || 1;
  if (resonance > 1 && !battle.tutorial && typeof run !== "undefined" && run && run.layer >= 3 && result.total > 0) {
    const beforeTotal = result.total;
    const delta = Math.round(result.total * resonance) - result.total;
    result.total += delta;
    result.resonance = delta;
    log(`融合共鳴 ×${resonance.toFixed(1)}（${beforeTotal} → ${result.total}）`);
  }
  relicsOnDamagePhase(result);
}

async function confirmAttack() {
  if (!battle.active || battle.animating || battle.gameOver) return;
  if (settlementBusy()) return;
  const placed = battle.board.flat().filter(Boolean).length;
  if (placed === 0) { log("請先放至少一張卡！"); return; }
  if (typeof tutorialCanConfirm === "function") {
    const tchk = tutorialCanConfirm();
    if (!tchk.ok) {
      log(tchk.msg);
      if (typeof errorShake === "function") errorShake(document.getElementById("confirm-btn"));
      if (typeof refreshGuide === "function") refreshGuide();
      return;
    }
  }
  if (typeof playLiftPulse === "function") playLiftPulse(battle.nodeType === "boss" ? "boss" : "attack");
  tutorialEvent("confirm");
  if (typeof hideFieldFusePreview === "function") hideFieldFusePreview();
  if (typeof setBoardLift === "function" && (typeof isBoardDown !== "function" || !isBoardDown())) {
    setBoardLift(false);
  }
  resetDamageShown("結算中…");
  battle.fusionMult = 1;

  battle.round++;
  log(`—— 第 ${battle.round} 回合 ——`);
  autoDetonatePrimedCharges();
  tryFieldMerge();
  if (battle.pendingMergeFx && typeof playLiftPulse === "function") playLiftPulse("merge");
  applyBoardItems("pre");
  const result = calculateDamage(battle.board, {
    warp: battle.warpActive,
    warpAdd: battle.warpAdd || 0,
  });
  _applyConfirmAttackBonuses(result);
  applyBoardItems("post");

  if (result.berserkStacked) {
    battle.roundBerserkStack = true;
    log("狂暴重疊：這回合怪物攻擊 +50%！");
  }
  for (const n of result.numbers) {
    if (n.value !== n.raw) log(`　數字卡 ${n.raw} → ${n.value}`);
  }
  await playAttackAnimation(result);
}

async function _settleDiceAndSupernovaPhase(result, display) {
  for (const n of result.numbers) {
    if (n.base === n.raw) continue;
    const nEl = cellEl(n.r, n.c);
    if (!nEl) continue;
    nEl.classList.add("num-affected");
    await rollNumber(nEl, n.raw, n.base);
    display.set(n.r * 100 + n.c, n.base);
    nEl.classList.remove("num-affected");
    const tn = (typeof DICE_TRAITS !== "undefined" && n.dice) ? DICE_TRAITS[n.dice] : null;
    log(`${tn ? tn.name : "特殊骰"} ${n.raw} → ${n.base}${n.base === 0 ? "（奇數歸零）" : ""}`);
    await animSleep(120);
  }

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
      floatBoardBadge(t.r, t.c, "+" + n.base, "special");
      if (typeof sfx !== "undefined" && sfx.play) sfx.play("place");
      tEl.classList.add("num-affected");
      return rollNumber(tEl, from, to).then(() => {
        if (tEl.classList) tEl.classList.remove("num-affected");
      });
    }).filter(Boolean));
    log(`超新星骰：對周圍濺射 ${n.base} 點`);
  }
}

async function _settleOneMechanism(m, mEl, phase, display, mAvatar) {
  const def = MECHANISMS[m.key];
  mEl.classList.add("mech-active", "mech-flipped");
  floatBoardBadge(m.r, m.c, mechFloatLabel(m),
    phase === "add" ? "add" : (phase === "mult" ? "mult" : "special"));
  if (typeof sfx !== "undefined" && sfx.play) sfx.play(phase === "add" ? "place" : "block");

  const stageClass = phase === "add" ? "stage-add" : phase === "mult" ? "stage-mult" : "stage-special";
  m.affected.forEach(n => {
    const el = cellEl(n.r, n.c);
    if (el && el.classList) el.classList.add(stageClass);
  });

  const scope = m.params.scope || "around";
  if (scope === "row") beam(m.r, m.c, "row", m.key);
  else if (scope === "col") beam(m.r, m.c, "col", m.key);
  else shockwave(mEl, m.key, scope === "all" ? 250 : 170);
  if (m.key === "bolt") lightningStrike(mEl, mAvatar, m.key);

  const rollSet = (list, val) => Promise.all(list.map(n => {
    const k = n.r * 100 + n.c;
    const nEl = cellEl(n.r, n.c);
    const from = display.get(k);
    display.set(k, val);
    if (!nEl) return null;
    nEl.classList.add("num-affected");
    return rollNumber(nEl, from, val);
  }).filter(Boolean));

  if (m.params.setToMax) {
    let top = 0;
    for (const n of m.affected) top = Math.max(top, display.get(n.r * 100 + n.c));
    top = Math.round(top + (m.params.plus || 0));
    await rollSet(m.affected, top);
    log(`${def.name}：周圍數字全部變為 ${top}`);
  } else if (m.params.combineLR || m.params.syncSides) {
    const cols = m.cells.map(p => p.c).sort((a, b) => a - b);
    const pair = m.affected.filter(n => n.r === m.r &&
      (n.c === cols[0] - 1 || n.c === cols[cols.length - 1] + 1));
    if (pair.length === 2) {
      const sum = Math.round(
        display.get(pair[0].r * 100 + pair[0].c) +
        display.get(pair[1].r * 100 + pair[1].c)) + (m.params.plus || 0);
      await rollSet(m.params.syncSides ? m.affected : pair, sum);
    }
    log(`${def.name}：${m.note}`);
  } else if (m.params.singleAdd) {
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
    log(`${def.name}：${m.note || `額外 +${m.bonus}`}`);
  } else {
    const isCross = (n) => m.cells.some(p => Math.abs(p.r - n.r) + Math.abs(p.c - n.c) === 1);
    const jobs = m.affected.map(n => {
      const k = n.r * 100 + n.c;
      const from = display.get(k);
      let to;
      if (m.params.add) {
        let add = m.params.add;
        if (m.params.crossAdd && isCross(n)) add += m.params.crossAdd;
        to = Math.round(from + add);
        if (m.params.crossMult && isCross(n)) to = Math.round(to * m.params.crossMult);
        if (m.params.rowFillMult && m.rowFilled) to = Math.round(to * m.params.rowFillMult);
      } else {
        let base = from;
        if (m.params.evenize && base % 2 === 1) base += 1;
        to = Math.round(base * m.mult);
      }
      display.set(k, to);
      const nEl = cellEl(n.r, n.c);
      if (!nEl) return null;
      nEl.classList.add("num-affected");
      if (to > from) {
        nEl.classList.add("value-up");
        const deltaText = typeof formatBoardNumber === "function" ? formatBoardNumber(to - from) : String(to - from);
        floatBoardBadge(n.r, n.c, m.params.add ? "+" + deltaText : `×${m.mult}`, phase);
        if (typeof sfx !== "undefined" && sfx.play) sfx.play("place");
      }
      return rollNumber(nEl, from, to);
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

async function _settleMechanismPhase(result, display, mAvatar) {
  for (const phase of ["add", "mult", "special"]) {
    for (const m of result.mechs) {
      if (m.phase !== phase) continue;
      const mEl = cellEl(m.r, m.c);
      if (!mEl) continue;
      await _settleOneMechanism(m, mEl, phase, display, mAvatar);
    }
    if (phase === "add" && battle.warpActive && battle.warpAdd > 0) {
      await Promise.all(result.numbers.map(n => {
        const k = n.r * 100 + n.c;
        const nEl = cellEl(n.r, n.c);
        if (!nEl) return null;
        const from = display.get(k);
        const to = Math.round(from + battle.warpAdd);
        display.set(k, to);
        nEl.classList.add("num-affected");
        if (to > from) nEl.classList.add("value-up");
        return rollNumber(nEl, from, to).then(() => {
          if (nEl.classList) nEl.classList.remove("num-affected", "value-up");
        });
      }).filter(Boolean));
      floatBoardBadge(1, 1, "🌀+" + battle.warpAdd, "special");
      log(`空間摺疊：全場數字 +${battle.warpAdd}`);
    }
  }
}

function _settlePostEffectsPhase(result) {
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
    d.card.devoured = true;
    const owner = (d.ownerCard && result.mechs.find(m => m.card === d.ownerCard)) ||
      result.mechs.find(m => m.params.devour && Math.abs(m.r - d.r) + Math.abs(m.c - d.c) === 1);
    if (owner && owner.card) {
      owner.card.bonusBase = (owner.card.bonusBase || 0) + gain;
      const deckOwner = owner.card.uid != null ? run.deck.find(c => c.uid === owner.card.uid) : null;
      if (deckOwner) deckOwner.bonusBase = (deckOwner.bonusBase || 0) + gain;
    }
    const ownerName = (owner && owner.card && MECHANISMS[owner.card.mech] && MECHANISMS[owner.card.mech].name) || "吞噬者";
    log(`${ownerName}：永久移除數字卡 ${d.value}${d.double ? "（雙倍 → " + gain + "）" : ""}，自身基礎傷害 +${gain}`);
    updateHud();
  }
  if (result.heal > 0) {
    run.act += result.heal;
    flashHpGreen();
    floatNumber("player-avatar", "+" + result.heal, "heal");
    log(`行動值回復 ${result.heal}（血魔祭壇／生命之泉）`);
    updateBattleBars(); updateHud();
  }
  if (result.tempCards && result.tempCards.length) {
    for (const tpl of result.tempCards) {
      const nonFuncCount = battle.hand.filter(c => c && c.type !== "func").length;
      if (nonFuncCount >= currentHandSize()) break;
      // 保留到下回合手牌，避免同一回合結束清理手牌時直接被清空
      battle.hand.push({ ...tpl, uid: uidSeq++, keepNextRound: true });
      log(`臨時複製卡加入手牌（${tpl.value} 點）`);
    }
  }
  if (result.chaosLucky > 0) {
    battle.chaosDrawPending = (battle.chaosDrawPending || 0) + result.chaosLucky;
    log(`不穩定骰：${result.chaosLucky} 張奇數落空變 1，下回合多抽 ${result.chaosLucky} 張牌`);
  }
  if (result.soulStealMax) {
    const gain = Math.round(result.total * result.soulStealMax);
    if (gain > 0) {
      run.act += gain;
      log(`噬魂死神：總傷害的 ${Math.round(result.soulStealMax * 100)}% → 永久最大行動值 +${gain}`);
      updateBattleBars(); updateHud();
    }
  }
  if (result.chill.length) {
    if (battle.monsterHp > result.total) {
      result.chill.forEach(uid => battle.chilledUids.add(uid));
      log(`過載冷卻：${result.chill.length} 張數字卡下次抽到時數值減半`);
    } else {
      log("過載：斬殺成功，這次不冷卻！");
    }
  }
}

function buildWavePlans(result, hitNumbers, effectiveNumber, extra, center) {
  const waves = [{ det: null, sources: hitNumbers.map(n => ({ r: n.r, c: n.c, dmg: effectiveNumber(n) })) }];
  if (extra > 0) waves[0].sources.push({ r: center, c: center, dmg: extra });
  for (const det of (result.detonations || [])) {
    waves.push({ det, sources: det.targets.map(t => ({ r: t.r, c: t.c, dmg: t.value })) });
  }

  // 模擬每波之間的存活血量，讓所有模式在任何演出前都得到相同的固定分配。
  const simulated = (result.enemyPieces || []).filter(p => p.alive).map(p => ({
    id: p.id, r: p.r, c: p.c, hp: p.hp,
  }));
  return waves.map(wave => {
    const hits = [];
    for (const source of wave.sources) {
      let dmg = Math.max(0, Math.round(source.dmg));
      while (dmg > 0) {
        const alive = simulated.filter(p => p.hp > 0).sort((a, b) => {
          const da = Math.abs(a.r - source.r) + Math.abs(a.c - source.c);
          const db = Math.abs(b.r - source.r) + Math.abs(b.c - source.c);
          return da - db || (a.r - b.r) || (a.c - b.c);
        });
        if (!alive.length) break;
        const target = alive[0];
        const applied = Math.min(dmg, target.hp);
        target.hp -= applied;
        hits.push({ pieceId: target.id, r: target.r, c: target.c, dmg: applied, srcR: source.r, srcC: source.c });
        dmg -= applied;
      }
    }
    return { det: wave.det, sources: wave.sources, hits };
  });
}

async function _settlePlayerVolleyPhase(result, settleGen, mAvatar, pAvatar) {
  const boardEl = document.getElementById("board");
  const hitNumbers = result.numbers.filter(n => n.value > 0);
  const reduction = (hasMonsterTrait("gargoyle") && !(battle.roundPierceMult > 1)) ? 3 : 0;
  clearFuseImpactCells();
  const extra = abyssNormalDamage((result.bonus || 0) + (result.pierceBonus || 0) +
    (result.desperation || 0) + (result.vulnerable || 0) + (result.resonance || 0));
  const effectiveNumber = n => abyssNormalDamage(Math.max(1, n.value - reduction));
  const mode = settleMode();
  let dealt = 0, chainCount = 0, lastChainSource = null;
  const center = Math.floor(CONFIG.gridSize / 2);
  const planningSnapshot = {
    detonations: result.detonations,
    enemyPieces: (battle.enemyPieces || []).map(p => ({ id: p.id, r: p.r, c: p.c, hp: p.hp, alive: p.alive })),
  };
  const plans = buildWavePlans(planningSnapshot, hitNumbers, effectiveNumber, extra, center);

  const volleyIntoPieces = async (plan) => {
    const committed = plan.map(h => ({ ...h, dmg: h.dmg, applied: false }));
    const groups = new Map();
    for (const h of committed) {
      if (!groups.has(h.pieceId)) groups.set(h.pieceId, []);
      groups.get(h.pieceId).push(h);
    }
    // 先同步提交整波的數值；後續 DOM、舞台尺寸或光球來源不再影響傷害。
    for (const h of committed) {
      if (battle.monsterHp <= 0) break;
      const piece = (battle.enemyPieces || []).find(p => p.id === h.pieceId);
      if (!piece || !piece.alive) continue;
      const hpBefore = battle.monsterHp;
      applyEnemyHpLoss(piece, h.dmg);
      if (piece.hp <= 0) killEnemyPiece(piece);
      syncMonsterHpFromPieces();
      rememberLethalMonsterHud(hpBefore);
      dealt += h.dmg;
      addDamageShown(h.dmg);
      h.applied = true;
    }
    updateBattleBars();

    const appliedHits = committed.filter(h => h.applied);
    const waveDamage = appliedHits.reduce((sum, h) => sum + h.dmg, 0);
    if (!appliedHits.length || waveDamage <= 0) return;

    if (mode === "single") {
      const first = appliedHits[0];
      const targetEl = cellEl(first.r, first.c) || mAvatar;
      await flyOrb(boardEl, targetEl, { duration: 130, label: waveDamage, large: true });
      floatNumber("monster-avatar", "-" + waveDamage, "damage");
      sfx.play(waveDamage >= 15 ? "crit" : "hit");
      if (targetEl && targetEl.classList) {
        targetEl.classList.add("hit-react");
        setTimeout(() => { if (targetEl.classList) targetEl.classList.remove("hit-react"); }, 240);
      }
      monsterHitReact(mAvatar, boardEl, waveDamage);
      directionalShake(waveDamage, boardEl);
      if (waveDamage >= 40) { hitstop(70); sfx.play("thump"); }
      return;
    }
    if (mode !== "perCard") {
      await animSleep(60);
      floatNumber("monster-avatar", "-" + waveDamage, "damage");
      sfx.play(waveDamage >= 15 ? "crit" : "hit");
      return;
    }

    for (const [pieceId, hits] of groups) {
      const groupHits = hits.filter(h => h.applied);
      if (!groupHits.length) continue;
      const piece = (battle.enemyPieces || []).find(p => p.id === pieceId);
      if (!piece) continue;
      const pieceEl = cellEl(piece.r, piece.c);
      const shots = groupHits.map(h => ({ el: cellEl(h.srcR, h.srcC), label: h.dmg, r: h.srcR, c: h.srcC }));
      const last = shots.length - 1;
      const fx = beginBoardFx();
      await orbBarrage(shots, pieceEl || mAvatar, {
        duration: 130,
        stagger: 55,
        speed: settleSpeedFactor(),
        onLand: (i) => {
          if (settleGen !== battle.animGen) return;
          const dmg = shots[i].label;
          floatNumber("monster-avatar", "-" + dmg, "damage");
          chainCount++;
          sfx.play(dmg >= 15 ? "crit" : "hit", Math.min(1.6, 1 + Math.max(0, chainCount - 1) * 0.08));
          chainStep(chainCount, dmg >= 15);
          if (pieceEl && pieceEl.classList) {
            pieceEl.classList.add("hit-react");
            setTimeout(() => { if (pieceEl.classList) pieceEl.classList.remove("hit-react"); }, 240);
          }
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
          if (typeof monsterHitReact === "function" && pieceEl) monsterHitReact(pieceEl, sourceEl, dmg);
          if (typeof applyHitForce === "function" && typeof forceTier === "function") {
            applyHitForce(forceTier(dmg, { maxHp: battle.monsterMaxHp }), document.getElementById("monster-hp-wrap"));
          }
          directionalShake(dmg, sourceEl);
          if (dmg >= 40) { hitstop(70); sfx.play("thump"); }
          if (i === last && typeof fxImpact === "function") fxImpact(pieceEl || mAvatar, "berserk");
        },
      });
      if (!piece.alive && typeof renderBoardCellsAt === "function") {
        renderBoardCellsAt(new Set([piece.r + "," + piece.c]));
      }
      if (last >= 0) clearBoardFx(fx, last * 35 + 420);
      await animSleep(60);
    }
  };

  for (const plan of plans) {
    if (battle.monsterHp <= 0) break;
    if (plan.det && mode === "perCard") {
      plan.det.sources.slice(0, 3).forEach(s => shockwave(cellEl(s.r, s.c), "berserk", 230));
    }
    await volleyIntoPieces(plan.hits);
    if (plan.det) {
      const det = plan.det;
      const waveDmgSum = det.targets.reduce((sum, t) => sum + t.value, 0);
      log(`第 ${det.wave} 波引爆：${det.targets.length} 張卡餘震，+${waveDmgSum} 傷害`);
      if (mode === "perCard") await animSleep(200);
    } else if (mode === "single" && plan.hits.length) {
      await animSleep(180);
    }
    if (battle.monsterHp <= 0) break;
  }

  if (reduction > 0 && dealt !== result.total) {
    log(`總計 ${dealt} 傷害（石像鬼減傷 -${reduction}/張）！怪物剩 ${battle.monsterHp} HP`);
  } else {
    log(`總計 ${dealt} 傷害！怪物剩 ${battle.monsterHp} HP`);
  }
  result.dealt = dealt;
  battle.damageNote = "本回合合計";
  renderDamagePanel();

  if (battle.roundLifesteal && result.total > 0) {
    const heal = Math.round(result.total * 0.5);
    const before = run.act;
    run.act += heal;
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
}

function _applyEnemyReflectDamage(piece, damage, mAvatar, pAvatar) {
  const hpBefore = battle.monsterHp;
  // 絕對反擊與塔盾紋章的反彈是直接扣血的真傷。
  applyEnemyHpLoss(piece, damage, true);
  if (piece.hp <= 0) killEnemyPiece(piece);
  syncMonsterHpFromPieces();
  rememberLethalMonsterHud(hpBefore);
  updateBattleBars();
  floatNumber("monster-avatar", "-" + damage, "damage");
  monsterHitReact(mAvatar, pAvatar, damage);
  if (typeof applyHitForce === "function" && typeof forceTier === "function") {
    applyHitForce(forceTier(damage, { maxHp: battle.monsterMaxHp }), document.getElementById("monster-hp-wrap"));
  }
  directionalShake(damage, pAvatar);
  if (!piece.alive && typeof renderBoardCellsAt === "function") {
    renderBoardCellsAt(new Set([piece.r + "," + piece.c]));
  }
}

async function _settleMonsterCounterPhase(settleGen, mAvatar, pAvatar) {
  mAvatar.classList.remove("lunge"); void mAvatar.offsetWidth;
  mAvatar.classList.add("lunge");
  await animSleep(300);
  let blocksLeft = battle.roundBlock ? 1 : 0;
  let blockedAny = false;
  const striking = aliveEnemyPieces();
  const finishReflectVictory = async () => {
    if (settleGen !== battle.animGen || !battle.active) return "stale";
    removeShieldAura();
    // 晶裂用獨立圖層；與勝利 HUD 同時播完後才清場。
    await Promise.all([playMonsterDeath(), waitForEnemyCrystalShatters()]);
    if (settleGen !== battle.animGen || !battle.active) return "stale";
    consumeResolvedBoardItems();
    releaseSettlementLock();
    return "victory";
  };

  for (const piece of striking) {
    if (battle.monsterHp <= 0) break;
    if (!piece.alive) continue;
    const pieceEl = cellEl(piece.r, piece.c);
    if (pieceEl && pieceEl.classList) {
      pieceEl.classList.add("piece-strike");
      setTimeout(() => { if (pieceEl.classList) pieceEl.classList.remove("piece-strike"); }, 220);
    }
    const segs = hasMonsterTrait("swarm") ? 2 : 1;
    const baseAtk = enemyEffectiveAttack(piece);
    const perHit = Math.max(1, Math.ceil(baseAtk / segs));
    for (let hit = 0; hit < segs; hit++) {
      if (!piece.alive) break;
      if (blocksLeft > 0) {
        blocksLeft--;
        blockedAny = true;
        breakShieldAura();
        floatNumber("player-avatar", "格擋!", "blocked");
        sfx.play("block");
        log(`格擋成功！敵棋攻擊（${baseAtk}）的${segs > 1 ? "第 1 段" : "整段"}（${perHit}）被抵擋！`);
        if (battle.roundReflect && perHit > 0) {
          playShieldReflectFx(pieceEl, (pAvatar.querySelector && pAvatar.querySelector(".shield-aura")) || pAvatar, perHit);
          _applyEnemyReflectDamage(piece, perHit, mAvatar, pAvatar);
          log(`絕對反擊：反彈 ${perHit} 傷害打回敵棋！${piece.alive ? `（該棋剩 ${piece.hp} 血）` : "（該棋陣亡！）"}`);
          if (battle.monsterHp <= 0) return finishReflectVictory();
        }
        break;
      }

      let incoming = Math.max(1, Math.round(
        perHit * (battle.roundExpose ? 0.5 : 1) * (battle.roundBerserkStack ? 1.5 : 1)));
      incoming = applyBattleTechCounterDefense(incoming);
      if (battle.shield > 0) {
        const absorbed = Math.min(battle.shield, incoming);
        battle.shield -= absorbed;
        incoming -= absorbed;
        log(`護盾吸收 ${absorbed} 傷害（護盾剩 ${battle.shield}）`);
        if (hasRelic("bulwark") && battle.roundBlock && battle.shield > 0) {
          const keep = Math.floor(battle.shield / 2);
          battle.shield = keep;
          if (keep > 0 && battle.monsterHp > 0) {
            playShieldReflectFx(pieceEl, (pAvatar.querySelector && pAvatar.querySelector(".shield-aura")) || pAvatar, keep);
            _applyEnemyReflectDamage(piece, keep, mAvatar, pAvatar);
            log(`塔盾紋章：保留 ${keep} 護盾，反彈 ${keep} 傷害`);
            if (battle.monsterHp <= 0) return finishReflectVictory();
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
        resetChargedDiceOnHurt();
        relicsOnTakeDamage({ amount: incoming });
        if (run.act <= 0) {
          if (wasAct > 0 && battle.lastStandUsed) {
            removeShieldAura();
            if (tryTechLastEmber()) return "continue";
            consumeResolvedBoardItems();
            releaseSettlementLock();
            return "defeat";
          }
          break;
        }
      }
      if (segs > 1) await animSleep(120);
    }
    await animSleep(100);
  }
  if (blockedAny && striking.length === 1 && !hasMonsterTrait("swarm")) {
    log(`敵棋攻擊（${striking[0] ? enemyEffectiveAttack(striking[0]) : battle.monsterDmg}）被完全抵擋！`);
  }
  removeShieldAura();
  await animSleep(CONFIG.animHitMs);
  return "continue";
}

function _isCardRetainedNextRound(card) {
  if (!card) return false;
  if (card.keepNextRound) return true;
  return card.type === "number" && (card.dice === "charge" || card.dice === "supernova");
}

async function _playRoundRecallTransition(settleGen) {
  if (!battle || !battle.active || battle.phase !== "SETTLING") return;
  const targets = [];
  const seenBoard = new Set();
  const N = (typeof CONFIG !== "undefined" && CONFIG.gridSize) || 5;
  const boardHost = typeof document !== "undefined" && document ? document.getElementById("board") : null;
  if (Array.isArray(battle.board)) {
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const card = battle.board[r] && battle.board[r][c];
        if (!card || card.owner === "enemy") continue;
        const key = card.uid != null ? "u" + card.uid : card;
        if (seenBoard.has(key)) continue;
        seenBoard.add(key);
        const anchor = card.anchor || { r, c };
        const el = typeof cellEl === "function" ? cellEl(anchor.r, anchor.c) : null;
        const cells = typeof footprintOf === "function" ? footprintOf(battle.board, card) : [{ r, c }];
        const allCellEls = cells
          .map(p => (typeof cellEl === "function" ? cellEl(p.r, p.c) : null))
          .filter(Boolean);
        const extraEls = allCellEls.filter(cEl => cEl !== el);
        let rect = null;
        if (allCellEls.length && typeof el?.offsetLeft === "number") {
          let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
          allCellEls.forEach(cEl => {
            const x = cEl.offsetLeft || 0;
            const y = cEl.offsetTop || 0;
            const w = cEl.offsetWidth || 48;
            const h = cEl.offsetHeight || 48;
            if (x < left) left = x;
            if (y < top) top = y;
            if (x + w > right) right = x + w;
            if (y + h > bottom) bottom = y + h;
          });
          rect = { left, top, width: Math.max(48, right - left), height: Math.max(48, bottom - top) };
        }
        const snap = _captureCellVisual(el);
        targets.push({ el, extraEls, card, snap, rect, ghostHost: boardHost, kind: "board" });
      }
    }
  }
  let retainedCount = 0;
  let hiddenDiscardHand = 0;
  const handVisible = typeof isBoardDown === "function" ? !isBoardDown() : false;
  if (Array.isArray(battle.hand)) {
    battle.hand.forEach((card, idx) => {
      const el = (typeof handElByIndex !== "undefined" && handElByIndex) ? handElByIndex[idx] : null;
      if (_isCardRetainedNextRound(card)) {
        retainedCount++;
        if (handVisible && el && el.classList) el.classList.add("wipe-retain-pulse");
      } else if (handVisible && el) {
        targets.push({ el, card, kind: "hand" });
      } else {
        hiddenDiscardHand++;
      }
    });
  }
  if ((!targets.length && !hiddenDiscardHand) || typeof playRoundRecallWipeUp !== "function") return;
  let inField = targets.length + hiddenDiscardHand + retainedCount;
  targets.forEach(item => {
    item.onGone = () => {
      inField = Math.max(retainedCount, inField - 1);
      if (typeof updateHudDeck === "function") updateHudDeck(inField, { pulse: true });
    };
  });
  await playRoundRecallWipeUp(targets, {
    isStale: () => !battle || !battle.active || battle.animGen !== settleGen,
    onAllDone: () => {
      if (hiddenDiscardHand > 0 && typeof updateHudDeck === "function") {
        updateHudDeck(retainedCount, { pulse: true });
      }
    },
  });
}

function _settleRoundCleanupAndRedraw(result) {
  if (run.act <= 0 && !battle.lastStandUsed) {
    battle.lastStandUsed = true;
    battle.lastStand = true;
    updateBattleBars();
    log("不屈！行動值見底——把握最後一擊，下回合打不死怪物就會失敗");
  }
  consumeResolvedBoardItems();

  const retained = [];
  for (const card of battle.hand) {
    if (_isCardRetainedNextRound(card)) {
      if (card.keepNextRound) {
        delete card.keepNextRound;
        retained.push(card);
        continue;
      }
      const t = DICE_TRAITS[card.dice];
      const grow = (t.charge || 3) + (t.growCharge || 2) * (card.level || 0);
      card.value += grow;
      retained.push(card);
      log(`${t.name}保留在手牌：數值 +${grow} → ${card.value}`);
      if (card.dice === "charge") {
        card.chargeRounds = (card.chargeRounds || 0) + 1;
        if (!card.primed && card.chargeRounds >= 2) {
          card.primed = true;
          log(`${t.name}過載完成：引爆時 ×3（引爆前被打中蓄能 -1，最低 0）`);
        }
      }
    }
  }

  const hasPerpetual = battle.board.some(row =>
    row.some(c => c && c.type === "mech" && c.mech === "perpetual_core"));
  let perpetualTpl = null;
  if (hasPerpetual) {
    let best = -1;
    const settledNums = result && Array.isArray(result.numbers) ? result.numbers : null;
    if (settledNums && settledNums.length) {
      for (const n of settledNums) {
        const v = Math.round(n.value || 0);
        if (v > best) {
          best = v;
          perpetualTpl = { type: "number", min: best, max: best, value: best, level: 0, temp: true };
        }
      }
    } else {
      for (const row of battle.board) for (const c of row) {
        if (c && c.type === "number" && (c.value || 0) > best) {
          best = c.value || 0;
          perpetualTpl = { type: "number", min: best, max: best, value: best, level: 0, temp: true };
        }
      }
    }
  }

  const discarded = new Set();
  for (const row of battle.board) {
    for (const card of row) {
      if (!card) continue;
      const key = card.uid != null ? "u" + card.uid : card;
      if (discarded.has(key)) continue;
      discarded.add(key);
      card.anchor = null;
      if (card.devoured || card.type === "func") continue;
      if (card.temp && card.type !== "curse") continue;
      battle.discardPile.push(card);
    }
  }
  for (const card of battle.hand) {
    if (retained.includes(card) || card.type === "func") continue;
    if (card.temp && card.type !== "curse") continue;
    battle.discardPile.push(card);
  }
  battle.hand = retained;
  if (perpetualTpl && battle.hand.length < currentHandSize()) {
    battle.hand.push({ ...perpetualTpl, uid: uidSeq++ });
    log(`永動連鎖核心：複製臨時卡 ${perpetualTpl.value} 入手牌`);
  }
  battle.board = newBoard();
  battle.frozenCells.clear();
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
  battle.roundBerserkStack = false;
  battle.fieldMergeUsed = false;
  battle.twinSpawnsThisRound = 0;
  battle.kaleidoSpawnsThisRound = 0;
  battle.crucibleUsed = false;
  battle.relicAdrenalineUsed = false;
  clearRoundMarks();

  const techDraw = battleTechHas("draw-core") && battle.round % 3 === 0 ? 1 : 0;
  const baseNeed = Math.max(0, currentHandSize() - battle.hand.length);
  const drawNeed = (baseNeed > 0 ? Math.max(1, baseNeed - abyssDrawPenalty()) : 0) + techDraw;
  drawCards(drawNeed);
  refreshItemHand();
  ensureNumberCardFloor();
  ensureMechCardFloor();
  consumeChaosDrawPending();
  if (applyMonsterRoundStart()) return;
  relicsOnTurnStart();
  releaseSettlementLock();
  clearBattleFx({ resetFlip: true });
  document.getElementById("confirm-btn").disabled = false;
  renderBattle();
  if (typeof checkpointBattle === "function") checkpointBattle();
  const instantBanner = typeof OPTIONS !== "undefined" && (OPTIONS.settlement === "quick" || OPTIONS.reducedMotion);
  showRoundBanner(battle.round + 1, null, instantBanner ? 0 : undefined);
}

async function runAttackSettlement(result) {
  if (settlementBusy()) return;
  battle.techOpeningClosed = true;
  battle.phase = "SETTLING";
  battle.animating = true;
  setResolving(true);

  await animSleep(BOARD_DROP_MS);
  await animSleep(100);
  await playFieldMergeFx();
  await finalizeSplashFx();

  battle.animGen = (battle.animGen || 0) + 1;
  const settleGen = battle.animGen;
  await playOverloadFx();
  document.getElementById("confirm-btn").disabled = true;
  const mAvatar = document.getElementById("monster-avatar");
  const pAvatar = document.getElementById("player-avatar");
  chainReset();

  const display = new Map();
  result.numbers.forEach(n => display.set(n.r * 100 + n.c, n.raw));

  await _settleDiceAndSupernovaPhase(result, display);
  await _settleMechanismPhase(result, display, mAvatar);
  _settlePostEffectsPhase(result);
  await _settlePlayerVolleyPhase(result, settleGen, mAvatar, pAvatar);
  await animSleep(CONFIG.animHitMs);

  if (battle.monsterHp <= 0) {
    if (settleGen !== battle.animGen || !battle.active) return;
    // 晶裂用獨立圖層；與勝利 HUD 同時播完後才清場。
    await Promise.all([playMonsterDeath(), waitForEnemyCrystalShatters()]);
    if (settleGen !== battle.animGen || !battle.active) return;
    consumeResolvedBoardItems();
    releaseSettlementLock();
    return battleVictory();
  }
  const skipCounter = battle.monsterHp > 0 && (run.act <= 0 || battle.techLastEmberActive);
  if (skipCounter && !tryTechLastEmber()) {
    consumeResolvedBoardItems();
    releaseSettlementLock();
    return endRun(false);
  }

  const counterStatus = skipCounter ? "continue" : await _settleMonsterCounterPhase(settleGen, mAvatar, pAvatar);
  if (counterStatus === "stale") return;
  if (counterStatus === "victory") return battleVictory();
  if (counterStatus === "defeat") return endRun(false);

  await _playRoundRecallTransition(settleGen);
  if (settleGen !== battle.animGen || !battle.active) return;
  _settleRoundCleanupAndRedraw(result);
}

/* ============================================================
 * 8. 怪物回合開始機制與深淵條約修正
 * ============================================================ */
function abyssBattleAmount(index) {
  return typeof metaBattleEdictAmount === "function" ? metaBattleEdictAmount(index) : 0;
}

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
  const relicPenalty = run.relics?.length ? Math.min(0.5, Math.max(0, abyssBattleAmount(9) / 100)) : 0;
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
  battle.wardenPlacedUids = [];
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

  const traits = [monsterTrait(), battle.monsterExtraTrait]
    .filter((t, i, arr) => t && t !== "none" && arr.indexOf(t) === i);
  const def = MONSTER_TYPES[battle.monsterType];

  for (const t of traits) {
    if (t === "frost") {
      let r = 0, c = 0;
      for (let tries = 0; tries < 25; tries++) {
        r = rand(CONFIG.gridSize); c = rand(CONFIG.gridSize);
        if (!(typeof enemyAt === "function" && enemyAt(r, c))) break;
      }
      battle.frozenCells.add(r + "," + c);
      log(`${def.name}：凍結第 ${r + 1} 列、第 ${c + 1} 行，本回合不能放卡`);
    } else if (t === "curse") {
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

/* ============================================================
 * 9. 戰鬥勝利與獎勵結算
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

function battleVictory() {
  setResolving(false);
  clearBattleFx();
  if (battle.tutorial) return tutorialVictory();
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
    gold *= 2;
    run.arenaBonus = false;
    log("競技場：勝利金幣加倍！");
  }
  gold = abyssReducedReward(gold, 6);
  run.gold += gold + shrineTrialGold;
  battle.active = false;
  battle.gameOver = true;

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
  relicsOnBattleWin(battle.nodeType);
  if (typeof metaRecordBattleWin === "function") metaRecordBattleWin();

  document.getElementById("reward-gold").textContent = totalGold;
  sfx.play("victory");
  victoryConfetti(28);
  if (battle.nodeType === "normal") {
    openPostShop(totalGold);
    return;
  }
  const relicChoices = rollRelicChoices(3);
  if (relicChoices.length) {
    if (typeof saveActiveRun === "function") saveActiveRun({ kind: "relic", ids: relicChoices, gold: totalGold });
    showRelicChoice(relicChoices, () => openEliteBossReward(null, totalGold));
    return;
  }
  openEliteBossReward(null, totalGold);
}

function openEliteBossReward(savedPool = null, goldEarned = 0) {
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
    div.innerHTML = cardPreviewHtml(card);
    const el = div.firstChild;
    el.setAttribute("data-desc", cardPreviewDesc(card) + " ／ 點擊加入牌組");
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      showConfirm(`確定將「${cardPreviewName(card)}」加入牌組？`, () => pickRewardCard(tpl), "確定加入");
    });
    row.appendChild(div);
  });
  showScreen("reward");
}

function pickRewardCard(tpl) {
  const card = makeCard({ ...tpl }, tpl.level || 0);
  run.deck.push(card);
  updateHud();
  showCardPopup(card, "獲得卡牌", () => finishNode(), "收下");
}

function pickRewardUpgrade() {
  openDeckScreen("reward");
}
