"use strict";

/* ============================================================
 * 【開發者設定面板（dev-tools.js）】
 *   - 獨立模組，僅在輸入指定九宮格手勢後開啟，平時零 UI 佔位。
 *   - 密碼：左上×2 → 左中×1 → 中間×1 → 左上×1 → 左中×1
 *           ["TL", "TL", "ML", "C", "TL", "ML"]
 * ============================================================ */
const DEV_SECRET_PATTERN = Object.freeze(["TL", "TL", "ML", "C", "TL", "ML"]);
const DEV_TAP_TIMEOUT_MS = 2500;
const DEV_UNLIMITED_DIFF_STORAGE_KEY = "pd_dev_unlimited_difficulty_v1";

let devTapBuffer = [];
let devLastTapAt = 0;
let devGestureBound = false;
let devUnlimitedDifficulty = loadDevUnlimitedDifficulty();

function loadDevUnlimitedDifficulty() {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(DEV_UNLIMITED_DIFF_STORAGE_KEY) === "1";
  } catch (_) {
    return false;
  }
}

function isDevUnlimitedDifficulty() {
  return Boolean(devUnlimitedDifficulty);
}

function setDevUnlimitedDifficulty(enabled) {
  devUnlimitedDifficulty = Boolean(enabled);
  try {
    if (typeof localStorage !== "undefined") {
      if (devUnlimitedDifficulty) localStorage.setItem(DEV_UNLIMITED_DIFF_STORAGE_KEY, "1");
      else localStorage.removeItem(DEV_UNLIMITED_DIFF_STORAGE_KEY);
    }
  } catch (_) {}
  if (typeof renderMetaEdicts === "function") renderMetaEdicts();
  if (typeof renderMetaProgression === "function") renderMetaProgression();
  refreshDevToolsStatus();
  return devUnlimitedDifficulty;
}

function devZoneForPoint(x, y, width, height) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const cx = Math.max(0, Math.min(w - 0.01, Number(x) || 0));
  const cy = Math.max(0, Math.min(h - 0.01, Number(y) || 0));
  const col = cx < w / 3 ? "L" : (cx < (w * 2) / 3 ? "C" : "R");
  const row = cy < h / 3 ? "T" : (cy < (h * 2) / 3 ? "M" : "B");
  const code = row + col;
  return code === "MC" ? "C" : code;
}

function recordDevSecretTap(zone, nowMs) {
  const now = typeof nowMs === "number" ? nowMs : Date.now();
  if (!zone) return false;
  if (devLastTapAt && now - devLastTapAt > DEV_TAP_TIMEOUT_MS) {
    devTapBuffer = [];
  }
  devLastTapAt = now;
  devTapBuffer.push(zone);
  if (devTapBuffer.length > DEV_SECRET_PATTERN.length) {
    devTapBuffer = devTapBuffer.slice(-DEV_SECRET_PATTERN.length);
  }
  const matched = devTapBuffer.length === DEV_SECRET_PATTERN.length &&
    DEV_SECRET_PATTERN.every((z, i) => devTapBuffer[i] === z);
  if (matched) {
    devTapBuffer = [];
    devLastTapAt = 0;
    openDevToolsModal();
    return true;
  }
  return false;
}

function resetDevSecretProgress() {
  devTapBuffer = [];
  devLastTapAt = 0;
}

const DEV_NODE_SHORTCUTS = [
  ["goBattle", "battle", "🗡️ 普通戰鬥"],
  ["goElite", "elite", "💀 精英戰鬥"],
  ["goBoss", "boss", "👹 BOSS 戰"],
  ["goShop", "shop", "🏪 商店"],
  ["goRest", "rest", "🏕️ 休息點"],
  ["goForge", "forge", "⚒️ 鍛造爐"],
  ["goShrine", "shrine", "⛲ 聖泉"],
  ["goCampfire", "lamp-campfire", "🏮 燈燈營火"],
  ["goReward", "reward", "🏆 戰鬥勝利獎勵"],
];

function ensureDevToolsModal() {
  let modal = document.getElementById("dev-tools-modal");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.id = "dev-tools-modal";
  modal.className = "dev-modal hidden";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "dev-tools-title");
  modal.innerHTML =
    '<div class="dev-box" id="dev-tools-box">' +
      '<div class="dev-head">' +
        '<h2 id="dev-tools-title">◆ 開發者設定面板</h2>' +
        '<button type="button" class="dev-close-btn" id="dev-tools-close">關閉</button>' +
      '</div>' +
      '<p class="dev-status" id="dev-tools-status"></p>' +
      '<div class="dev-section-title">資源與狀態</div>' +
      '<div class="dev-grid">' +
        '<button type="button" class="dev-btn" data-dev="gold100">+100 金幣</button>' +
        '<button type="button" class="dev-btn" data-dev="shards500">+500 餘燼碎晶</button>' +
        '<button type="button" class="dev-btn" data-dev="apFull">行動值補滿</button>' +
        '<button type="button" class="dev-btn" data-dev="ap1">殘血不屈 (AP=1)</button>' +
        '<button type="button" class="dev-btn" data-dev="addGreen">抽 1 張綠卡</button>' +
        '<button type="button" class="dev-btn" data-dev="skipTut">標記已看教學</button>' +
        '<button type="button" class="dev-btn" id="dev-unlimited-diff-btn" data-dev="unlimitedDiff">難度無限制：關</button>' +
        '<button type="button" class="dev-btn dev-btn-danger" data-dev="deck99">全牌組升至 ★99</button>' +
      '</div>' +
      '<div class="dev-section-title">戰鬥內測試捷徑</div>' +
      '<div class="dev-grid">' +
        '<button type="button" class="dev-btn dev-btn-danger" data-dev="winBattle">一鍵勝利（秒殺）</button>' +
        '<button type="button" class="dev-btn" data-dev="halfEnemyHp">敵方 -50% HP</button>' +
        '<button type="button" class="dev-btn" data-dev="refillHand">手牌補滿</button>' +
      '</div>' +
      '<div class="dev-section-title">前往指定節點</div>' +
      '<div class="dev-grid dev-node-grid">' +
        DEV_NODE_SHORTCUTS.map(([action, , label]) =>
          `<button type="button" class="dev-btn" data-dev="${action}">${label}</button>`).join("") +
      '</div>' +
      '<div class="dev-section-title">進度調整</div>' +
      '<div class="dev-grid">' +
        '<button type="button" class="dev-btn" data-dev="cyclePlus">輪次 +1</button>' +
        '<button type="button" class="dev-btn" data-dev="depthPlus">深淵深度 +5</button>' +
        '<button type="button" class="dev-btn" data-dev="clearRunSave">清除本局存檔</button>' +
      '</div>' +
      '<p class="dev-note" id="dev-tools-note">手勢：左上×2 → 左中×1 → 中間×1 → 左上×1 → 左中×1</p>' +
    '</div>';
  document.body.appendChild(modal);

  modal.addEventListener("click", (e) => {
    if (e && e.target === modal) closeDevToolsModal();
  });
  const closeBtn = document.getElementById("dev-tools-close");
  if (closeBtn) closeBtn.addEventListener("click", () => closeDevToolsModal());
  if (modal.querySelectorAll) {
    modal.querySelectorAll("[data-dev]").forEach(btn => {
      btn.addEventListener("click", () => {
        const act = btn.getAttribute("data-dev");
        runDevAction(act);
      });
    });
  }
  return modal;
}

function refreshDevToolsStatus() {
  const statusEl = document.getElementById("dev-tools-status");
  if (!statusEl) return;
  const hasRun = typeof run !== "undefined" && run;
  const cyc = hasRun ? (run.cycle || 1) : 1;
  const dep = hasRun ? (run.metaDepth || 0) : 0;
  const rdi = typeof currentRunRdi === "function" ? currentRunRdi() : 100;
  const gold = hasRun ? (run.gold || 0) : 0;
  const act = hasRun ? (run.act || 0) : 0;
  const inBattle = typeof battle !== "undefined" && battle && battle.active;
  const unlimitedDiff = isDevUnlimitedDifficulty();
  delete statusEl.__zh;
  statusEl.textContent = typeof I18N !== "undefined" && I18N.active()
    ? `Cycle ${cyc} · Depth ${dep}/33 · RDI ${rdi} · Gold ${gold} · AP ${act}` +
      (unlimitedDiff ? " · Unlimited Difficulty" : "") +
      (inBattle ? ` · In Battle (Enemy HP ${battle.monsterHp}/${battle.monsterMaxHp})` : "")
    : `輪次 ${cyc} · 深度 ${dep}/33 · RDI ${rdi} · 金幣 ${gold} · AP ${act}` +
      (unlimitedDiff ? " · 難度無限制" : "") +
      (inBattle ? ` · 戰鬥中 (敵 HP ${battle.monsterHp}/${battle.monsterMaxHp})` : "");
  const diffBtn = document.getElementById("dev-unlimited-diff-btn");
  if (diffBtn) {
    diffBtn.textContent = unlimitedDiff ? "難度無限制：開" : "難度無限制：關";
    if (diffBtn.classList) diffBtn.classList.toggle("is-active", unlimitedDiff);
    if (diffBtn.setAttribute) diffBtn.setAttribute("aria-pressed", unlimitedDiff ? "true" : "false");
  }
}

function upgradeCardToStar(card, targetStar) {
  if (!card || card.type === "curse" || typeof upgradeCard !== "function") return false;
  const target = Math.max(1, Number(targetStar) || 99);
  if ((card.level || 0) >= target) return false;
  while ((card.level || 0) < target) {
    upgradeCard(card);
  }
  if (card.type === "number" && card.value != null && !["mirror", "omni_mirror", "dimension_mirror"].includes(card.dice)) {
    const lo = Number(card.min) || 1;
    const hi = Math.max(lo, Number(card.max) || lo);
    card.value = Math.floor(Math.random() * (hi - lo + 1)) + lo;
  }
  return true;
}

function jumpDevNode(target) {
  const inRun = run.runId && run.runId !== activeRejectedRunId && run.map?.length && run.deck?.length &&
    desiredScreen !== "title" && desiredScreen !== "end";
  closeDevToolsModal();
  if (typeof tutorial !== "undefined" && tutorial.active) finishTutorial();
  battle.active = false;
  battle.animating = false;
  battle.animGen = (battle.animGen || 0) + 1;
  document.querySelectorAll("#confirm-bar, #shrine-offer, #lamp-campfire-overlay, .recipe-modal")
    .forEach(popup => discardDeckDrawerPopup(popup));
  document.querySelectorAll(".meta-modal:not(.hidden), :is(#post-shop, #victory-modal, #relic-popup, #options-modal, #loadout-popup, #card-popup):not(.hidden)")
    .forEach(popup => discardDeckDrawerPopup(popup, false));

  const enter = () => {
    const type = target === "reward" ? "battle" : target;
    const from = Math.max(0, run.layer);
    const hasType = row => row.some(node => node.type === type);
    let layer = run.map.findIndex((row, i) => i >= from && hasType(row));
    if (layer < 0) layer = run.map.findIndex(hasType);
    if (layer < 0) {
      // 該輪未生成此事件（例如燈燈營火）時，保留原節點連線供結束後繼續。
      layer = Math.max(0, Math.min(from, run.map.length - 2));
      run.map[layer][0] = { ...run.map[layer][0], type };
    }
    const index = run.map[layer].findIndex(node => node.type === type);
    run.arenaBonus = false;
    if (type === "shrine" || type === "lamp-campfire") activateScreen("map");
    enterNode(layer, index, target === "reward" ? openEliteBossReward : null);
  };
  if (inRun) enter();
  else newRun({ loadoutId: STARTER_LOADOUT_DEFAULT, deferFirstFloorEntry: true, devTest: true, onStartedRun: enter });
}

function runDevAction(action) {
  const target = DEV_NODE_SHORTCUTS.find(([key]) => key === action);
  if (target) return jumpDevNode(target[1]);
  const noteEl = document.getElementById("dev-tools-note");
  const setNote = (msg) => { if (noteEl) noteEl.textContent = msg; };
  const hasRun = typeof run !== "undefined" && run;

  if (action === "gold100" && hasRun) {
    run.gold = (run.gold || 0) + 100;
    if (typeof updateHud === "function") updateHud();
    setNote("已發放 +100 金幣。");
  } else if (action === "shards500") {
    if (typeof metaProgression !== "undefined" && metaProgression) {
      metaProgression.shards = (metaProgression.shards || 0) + 500;
      if (typeof saveMetaProgression === "function") saveMetaProgression();
      if (typeof renderMetaProgression === "function") renderMetaProgression();
      setNote("已發放 +500 餘燼碎晶。");
    }
  } else if (action === "apFull" && hasRun) {
    run.act = (typeof CONFIG !== "undefined" && CONFIG.playerMaxAct) || 50;
    if (typeof updateHud === "function") updateHud();
    if (typeof renderBattleSide === "function" && battle && battle.active) renderBattleSide();
    setNote("行動值已補滿。");
  } else if (action === "ap1" && hasRun) {
    run.act = 1;
    if (typeof updateHud === "function") updateHud();
    if (typeof renderBattleSide === "function" && battle && battle.active) renderBattleSide();
    setNote("行動值已設為 1（可測試殘血不屈）。");
  } else if (action === "addGreen" && hasRun && typeof CARD_POOL !== "undefined") {
    const greens = CARD_POOL.filter(c => c.green);
    const pick = greens[Math.floor(Math.random() * Math.max(1, greens.length))] || CARD_POOL[0];
    if (pick && typeof makeCard === "function") {
      const card = makeCard({ ...pick });
      run.deck.push(card);
      if (typeof updateHud === "function") updateHud();
      setNote(`已加入牌組：${typeof cardName === "function" ? cardName(card) : "綠卡"}`);
    }
  } else if (action === "skipTut") {
    if (typeof markTutorialSeen === "function") markTutorialSeen();
    setNote("已寫入新手教學完成標記。");
  } else if (action === "unlimitedDiff") {
    const next = setDevUnlimitedDifficulty(!isDevUnlimitedDifficulty());
    setNote(next
      ? "已開啟難度選擇無限制（所有深淵戒律皆可直接選用）。"
      : "已關閉難度選擇無限制（恢復依最高深度與通行證解鎖）。");
  } else if (action === "deck99" && hasRun && Array.isArray(run.deck)) {
    let upgraded = 0;
    run.deck.forEach(c => { if (upgradeCardToStar(c, 99)) upgraded++; });
    if (typeof battle !== "undefined" && battle && battle.active) {
      const seen = new Set(run.deck);
      const piles = [battle.drawPile, battle.hand, battle.discardPile, battle.exhaustPile];
      piles.forEach(list => {
        if (!Array.isArray(list)) return;
        list.forEach(c => {
          if (c && !seen.has(c)) { seen.add(c); upgradeCardToStar(c, 99); }
        });
      });
      if (Array.isArray(battle.board)) {
        battle.board.forEach(row => {
          if (!Array.isArray(row)) return;
          row.forEach(c => {
            if (c && !seen.has(c)) { seen.add(c); upgradeCardToStar(c, 99); }
          });
        });
      }
      if (typeof renderBattleUI === "function") renderBattleUI();
    }
    if (typeof updateHud === "function") updateHud();
    setNote(`已將牌組（${upgraded} 張升星，共 ${run.deck.length} 張）調整至 ★99。`);
  } else if (action === "winBattle") {
    if (typeof battle === "undefined" || !battle || !battle.active) {
      setNote("目前不在戰鬥中。");
      return;
    }
    battle.monsterHp = 0;
    if (Array.isArray(battle.enemyPieces)) {
      battle.enemyPieces.forEach(p => { p.hp = 0; p.alive = false; p.cleared = true; });
    }
    closeDevToolsModal();
    if (typeof battleVictory === "function") battleVictory();
    return;
  } else if (action === "halfEnemyHp") {
    if (typeof battle === "undefined" || !battle || !battle.active) {
      setNote("目前不在戰鬥中。");
      return;
    }
    if (Array.isArray(battle.enemyPieces)) {
      battle.enemyPieces.forEach(p => {
        if (p.alive) p.hp = Math.max(1, Math.ceil(p.hp / 2));
      });
      battle.monsterHp = battle.enemyPieces.reduce((s, p) => s + (p.alive ? p.hp : 0), 0);
    } else {
      battle.monsterHp = Math.max(1, Math.ceil(battle.monsterHp / 2));
    }
    if (typeof renderBattleUI === "function") renderBattleUI();
    setNote("敵方目前 HP 已減半。");
  } else if (action === "refillHand") {
    if (typeof battle === "undefined" || !battle || !battle.active || typeof drawHand !== "function") {
      setNote("目前不在戰鬥中。");
      return;
    }
    drawHand();
    if (typeof renderBattleUI === "function") renderBattleUI();
    setNote("已重新補滿手牌。");
  } else if (action === "cyclePlus" && hasRun) {
    run.cycle = (run.cycle || 1) + 1;
    if (typeof updateHud === "function") updateHud();
    if (typeof renderMap === "function") renderMap();
    setNote(`已切換至第 ${run.cycle} 輪。`);
  } else if (action === "depthPlus" && hasRun) {
    run.metaDepth = Math.min(33, (Number(run.metaDepth) || 0) + 5);
    if (typeof updateHud === "function") updateHud();
    setNote(`已將深淵深度調整為 ${run.metaDepth} / 33。`);
  } else if (action === "clearRunSave") {
    if (typeof clearActiveRun === "function") clearActiveRun();
    if (typeof renderContinueAdventure === "function") renderContinueAdventure();
    setNote("已清除當前局內中斷存檔。");
  }
  refreshDevToolsStatus();
}

function openDevToolsModal() {
  const modal = ensureDevToolsModal();
  refreshDevToolsStatus();
  if (typeof openDeckDrawerPopup === "function") {
    openDeckDrawerPopup(modal, modal.querySelector ? modal.querySelector(".dev-box") : modal);
  } else if (modal.classList) {
    modal.classList.remove("hidden");
  }
}

function closeDevToolsModal() {
  const modal = document.getElementById("dev-tools-modal");
  if (!modal) return;
  if (typeof closeDeckDrawerPopup === "function") {
    closeDeckDrawerPopup(modal, modal.querySelector ? modal.querySelector(".dev-box") : modal);
  } else if (modal.classList) {
    modal.classList.add("hidden");
  }
}

function bindDevToolsGesture() {
  if (devGestureBound || typeof document === "undefined" || !document.addEventListener) return;
  document.addEventListener("pointerdown", (e) => {
    const modal = document.getElementById("dev-tools-modal");
    if (modal && modal.classList && !modal.classList.contains("hidden")) return;
    const t = e && e.target;
    if (t && t.closest && t.closest("button, a, input, textarea, select, .node.reachable, .card, .hud-cell")) {
      return;
    }
    const w = typeof window !== "undefined" ? (window.innerWidth || 1280) : 1280;
    const h = typeof window !== "undefined" ? (window.innerHeight || 720) : 720;
    const zone = devZoneForPoint(e.clientX, e.clientY, w, h);
    recordDevSecretTap(zone);
  });
  document.addEventListener("keydown", (e) => {
    if (e && e.key === "Escape") closeDevToolsModal();
  });
  devGestureBound = true;
}

bindDevToolsGesture();
