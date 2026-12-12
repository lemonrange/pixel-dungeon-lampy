"use strict";

/* ============================================================
 * 【應用程式進入點與全域事件綁定（main.js）】
 *   1. 背景電梯動畫節流與防連點按鈕綁定
 *   2. 全域音效、選項與戰鬥操作按鈕
 *   3. 延遲遊戲畫面掛載與啟動流程
 * ============================================================ */
document.addEventListener("dragstart", (e) => e.preventDefault());
/* ===== 分頁切到背景：暫停 #bg-lift 的長駐 CSS 動畫（不讓合成器空轉） ===== */
(function bindBackgroundThrottle() {
  const sync = () => {
    if (typeof document === "undefined" || !document.getElementById) return;
    const hidden = document.visibilityState === "hidden" || document.hidden === true;
    const bg = document.getElementById("bg-lift");
    if (!bg || !bg.classList) return;
    bg.classList.toggle("is-paused", hidden);
  };
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("visibilitychange", sync);
  }
  sync();
})();
if (typeof window !== "undefined") {
  window.addEventListener("resize", scheduleFitScale, { passive: true });
  window.addEventListener("orientationchange", scheduleFitScale, { passive: true });
  if (window.visualViewport && window.visualViewport.addEventListener) {
    window.visualViewport.addEventListener("resize", scheduleFitScale, { passive: true });
  }
}

/**
 * 綁定防連點按鈕監聽器，在冷卻期間內忽略重複點擊。
 */
function bindGuardedClick(id, handler, cooldownMs = 350) {
  const el = document.getElementById(id);
  if (!el) return;
  let lockedUntil = 0;
  el.addEventListener("click", (e) => {
    const now = Date.now();
    if (now < lockedUntil) return;
    lockedUntil = now + cooldownMs;
    handler(e);
  });
}

let pendingConfirmWait = null;
function onceCancelable(el, ev, ms) {
  let timer = null, listener = null, settled = false, resolveWait;
  const promise = new Promise(resolve => { resolveWait = resolve; });
  const finish = () => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    if (el && listener && el.removeEventListener) el.removeEventListener(ev, listener);
    resolveWait();
  };
  listener = e => {
    if (e && e.target !== el) return;
    if (ev === "transitionend" && e && e.propertyName && e.propertyName !== "transform" && e.propertyName !== "top") return;
    finish();
  };
  const waitMs = Math.max(0, Number(ms) || 0);
  if (!el || !el.addEventListener || waitMs === 0) finish();
  else {
    el.addEventListener(ev, listener);
    timer = setTimeout(finish, waitMs);
  }
  return { promise, cancel: finish };
}

{
  document.getElementById("tech-mulligan-btn")?.addEventListener("click", performOpeningMulligan);
  const confirmBtn = document.getElementById("confirm-btn");
  if (confirmBtn) confirmBtn.addEventListener("click", () => {
    if (!battle.active || battle.animating || battle.gameOver || battle.phase !== "PLANNING") return;
    if (typeof settlementBusy === "function" && settlementBusy()) return;
    const placed = battle.board.flat().filter(Boolean).length;
    if (placed === 0) { log("請先放至少一張卡！"); return; }
    battle.phase = "SETTLING";
    log("攻擊已受理，正在結算…");
    const wasDown = typeof isBoardDown === "function" && isBoardDown();
    setBoardLift(false);   // v1.5.2 確認攻擊 → 自動放下棋盤（交鋒舞台：敵棋跳出並排）
    if (wasDown) {
      confirmAttack();
      return;
    }
    const battleView = document.getElementById("battle-view");
    const stageEl = battleView && battleView.querySelector ? battleView.querySelector(".board-stage") : null;
    const skipWait = typeof OPTIONS !== "undefined" && (OPTIONS.settlement === "quick" || OPTIONS.reducedMotion);
    if (pendingConfirmWait) pendingConfirmWait.cancel();
    const wait = onceCancelable(stageEl, "transitionend", skipWait ? 0 : 470);
    pendingConfirmWait = wait;
    wait.promise.then(() => {
      if (pendingConfirmWait !== wait) return;
      pendingConfirmWait = null;
      confirmAttack();
    });
  });
}
// v1.5.2 棋盤拿起（佈陣）／放下（交鋒）視角切換鈕
{
  const liftBtn = document.getElementById("lift-btn");
  if (liftBtn) liftBtn.addEventListener("click", () => {
    // v1.5.3：結算動畫播放期間鎖定「拿起／放下」切換鈕（防連點亂切鏡頭；
    //   確認攻擊的自動放下走 main.js 上一行的程式呼叫，不經此守衛）
    if (battle.animating || battle.phase === "SETTLING") return;
    if (typeof sfx !== "undefined" && sfx.play) sfx.play("lift");
    setBoardLift(isBoardDown());
  });
}
bindGuardedClick("reward-upgrade-btn", pickRewardUpgrade);
document.getElementById("shop-leave-btn").addEventListener("click", () => finishNode());
document.getElementById("shop-refresh-btn").addEventListener("click", () => {
  showConfirm(`確定重新進貨（${shopRefreshPrice()} 金幣）？未售出的商品會全部換掉。`, () => buyShopRefresh(), "重新進貨");
});
document.getElementById("deck-cancel-btn").addEventListener("click", () => {
  if (deckBusy) return;   // 刪牌／熔合動畫播放中不讓取消
  const mode = run.deckScreenMode;
  run.deckScreenMode = null;
  deckPickIndex = -1;
  if (typeof mode === "string" && mode.indexOf("rest") === 0) {
    renderRest();   // 取消升級／刪牌／熔合：回休息點，行動點不重置
  } else if (mode === "cycle") {
    showCycleClear();   // 取消升級：回到輪次結算
  } else if (typeof mode === "string" && mode.indexOf("shop-") === 0) {
    const item = shopStock[run.pendingShopItem];
    run.gold += run.pendingShopPaidPrice ?? item?.price ?? 0;   // 取消商店服務（升級／刪牌／熔合）：退款
    run.pendingShopItem = null;
    delete run.pendingShopPaidPrice;
    updateHud();
    openShopRefresh();
  } else {
    showScreen("reward");
  }
});
bindGuardedClick("cycle-hp", () => applyCycleGrowth("hp"));
bindGuardedClick("cycle-upgrade", () => applyCycleGrowth("upgrade"));
bindGuardedClick("cycle-cards", () => applyCycleGrowth("cards"));
bindGuardedClick("end-restart-btn", () => newRun());
bindGuardedClick("end-title-btn", () => showScreen("title"));
bindGuardedClick("victory-claim-btn", () => chooseVictoryExit());
bindGuardedClick("victory-endless-btn", () => chooseEndlessMode());

/* ===== 音效 ===== */
sfx.init();
(function bindSfxButton() {
  const btn = document.getElementById("sfx-btn");
  if (!btn) return;
  btn.addEventListener("click", () => sfx.toggle());
})();

/* ===== 選項（字體大小／數字字體／傷害呈現／結算方式） ===== */
loadOptions();
(function bindOptions() {
  const bindTrigger = (btn) => {
    if (!btn || (btn.dataset && btn.dataset.openOptionsBound)) return;
    if (btn.dataset) btn.dataset.openOptionsBound = "1";
    btn.addEventListener("click", () => openOptions());
  };
  document.querySelectorAll("[data-open-options]").forEach(bindTrigger);
  ["options-btn", "title-options-btn"].forEach((id) => bindTrigger(document.getElementById(id)));
  const closeBtn = document.getElementById("options-close-btn");
  if (closeBtn) closeBtn.addEventListener("click", () => closeOptions());
  if (typeof bindSaveBackupControls === "function") bindSaveBackupControls();
})();

/* ===== 戰鬥鏡頭綁定：點棋盤出牌、道具抽屜、日誌收折 =====
     v1.5.1 一鏡到底：#eye-btn 已移除（佈陣恆為主棋盤鏡頭，結算自動切觀戰） */
(function bindBattleViews() {
  const postClose = document.getElementById("post-shop-close");
  if (postClose) postClose.addEventListener("click", () => closePostShop());
  // v1.3.5 戰鬥日誌收折：點「📜 戰報」展開／收起
  const logBtn = document.getElementById("log-btn");
  const logWrap = document.getElementById("log-wrap");
  let logMotion = null;
  let logMotionTimer = null;
  if (logBtn && logWrap) logBtn.addEventListener("click", () => {
    const open = !logWrap.classList.contains("open");
    const animate = coreStageMotion() && typeof logWrap.animate === "function";
    const closedFrame = { transform: "scaleY(.05)", opacity: 0 };
    const openFrame = { transform: "scaleY(1)", opacity: 1 };
    const current = animate && logMotion ? getComputedStyle(logWrap) : null;
    const from = current ? { transform: current.transform, opacity: Number(current.opacity) } :
      (open ? closedFrame : openFrame);
    logMotion?.cancel();
    logMotion = null;
    clearTimeout(logMotionTimer);
    logWrap.classList.remove("is-closing", "collapsed", "open");
    logWrap.classList.add(open ? "open" : "collapsed");
    if (animate && !open) logWrap.classList.add("is-closing");
    logWrap.inert = !open;
    logWrap.setAttribute("aria-hidden", String(!open));
    logBtn.setAttribute("aria-expanded", String(open));
    const inner = document.getElementById("log");
    if (inner && open) inner.scrollTop = inner.scrollHeight;
    if (!animate) return;
    const motion = logMotion = logWrap.animate([from, open ? openFrame : closedFrame],
      { duration: 180, easing: "cubic-bezier(.22,1,.36,1)", fill: "forwards" });
    const finish = () => {
      if (logMotion !== motion) return;
      logMotion = null;
      clearTimeout(logMotionTimer);
      logWrap.classList.remove("is-closing");
      motion.cancel();
    };
    motion.onfinish = finish;
    logMotionTimer = setTimeout(finish, 220);
  });
})();

const DEFERRED_GAME_SCREEN_IDS = [
  "screen-map", "screen-battle", "screen-reward", "screen-shop",
  "screen-rest", "screen-deck", "screen-cycle", "screen-end",
  "guide", "guide-arrow", "guide-spotlight",
];
const DEFERRED_GAME_OVERLAY_IDS = [
  "card-popup", "relic-popup",
  "deck-overview", "loadout-details", "victory-modal",
];

function deferInitialGameUI() {
  const screens = document.getElementById("deferred-game-screens");
  const overlays = document.getElementById("deferred-game-overlays");
  if (!screens || !overlays || !screens.content || !overlays.content) return;
  DEFERRED_GAME_SCREEN_IDS.forEach(id => {
    const element = document.getElementById(id);
    if (element) screens.content.appendChild(element);
  });
  DEFERRED_GAME_OVERLAY_IDS.forEach(id => {
    const element = document.getElementById(id);
    if (element) overlays.content.appendChild(element);
  });
}

const DEFERRED_META_MODAL_IDS = [
  "meta-prep-modal", "meta-tech-modal", "meta-workshop-modal", "meta-codex-modal",
];

function materializeGameUI() {
  ["deferred-game-screens", "deferred-game-overlays"].forEach(id => {
    const template = document.getElementById(id);
    if (!template || !template.content || !template.parentNode) return;
    template.parentNode.insertBefore(template.content, template);
    template.remove();
  });
  DEFERRED_GAME_SCREEN_IDS.concat(DEFERRED_GAME_OVERLAY_IDS).forEach(id => {
    const el = document.getElementById(id);
    if (el && el.style) el.style.display = "";
  });
  // 離開標題頁進入冒險時：清空標題飄浮粒子並暫存標題全屏彈窗，減少局內常駐 DOM 與重繪。
  const embers = document.getElementById("title-embers");
  if (embers) embers.innerHTML = "";
  const app = document.getElementById("app");
  if (app && typeof document.createElement === "function") {
    let metaTemplate = document.getElementById("deferred-meta-modals");
    if (!metaTemplate) {
      metaTemplate = document.createElement("template");
      metaTemplate.id = "deferred-meta-modals";
      app.appendChild(metaTemplate);
    }
    DEFERRED_META_MODAL_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el && el.classList && el.classList.contains("hidden")) {
        if (metaTemplate.content) metaTemplate.content.appendChild(el);
        else metaTemplate.appendChild(el);
      }
    });
  }
}

function setPixelAvatar(host, type) {
  if (!host) return;
  const image = document.createElement("img");
  image.className = "px-icon";
  image.alt = "";
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pxSvg(type))}`;
  host.innerHTML = "";
  host.appendChild(image);
}

/* ===== 像素頭像初始化 ===== */
(function initAvatars() {
  setPixelAvatar(document.getElementById("monster-avatar"), "monster");
  setPixelAvatar(document.getElementById("player-avatar"), "player");
  setPixelAvatar(document.getElementById("title-player"), "player");
  setPixelAvatar(document.getElementById("title-monster"), "monster");
  setPixelAvatar(document.getElementById("title-mascot"), "mascot");
  setPixelAvatar(document.getElementById("guide-mascot"), "mascot");
})();

/* ===== 吉祥物提示框按鈕 ===== */
(function bindGuide() {
  const okBtn = document.getElementById("guide-btn");
  if (okBtn) okBtn.addEventListener("click", () => {
    if (typeof triggerGuideTapAdvance === "function") triggerGuideTapAdvance();
    else if (tutorial.active && tutorial.done) tutorialNext();   // 勝利後：翻總結頁／最後一頁結束教學
  });
  const skipBtn = document.getElementById("guide-skip");
  // v1.5.5：跳過＝立即收掉引導並寫入 localStorage（下次不再自動彈出，選項可重看）
  if (skipBtn) skipBtn.addEventListener("click", () => finishTutorial());
  const replayBtn = document.getElementById("options-replay-tutorial");
  if (replayBtn) replayBtn.addEventListener("click", () => replayTutorial());
})();

/* ===== 啟動：資料初始化後直接啟用主畫面（同步，不播轉場） ===== */
initRunState({ renderUI: false });
activateScreen("title");
if (typeof I18N !== "undefined") I18N.init();   // 英文模式：載入時套用翻譯

const titleContinueBtn = document.getElementById("title-continue-btn");
if (titleContinueBtn && typeof continueAdventureFromTitle === "function") titleContinueBtn.addEventListener("click", continueAdventureFromTitle);

document.getElementById("title-start-btn").addEventListener("click", () => {
  if (typeof loadActiveRun === "function" && loadActiveRun()) {
    showConfirm("確認新冒險的起手配置後，會取代目前的續玩斷點。", openAdventurePrep, "前往整備");
    return;
  }
  // 首次遊玩先教學；完成／跳過後，之後直接進入冒險整備。
  if (tutorialShouldAutoStart()) {
    materializeGameUI();
    try {
      startTutorial();
    } catch (err) {
      // 教學任何一步炸掉都不能讓玩家族在標題／空畫面：記錄後直接一般開局
      console.warn("[tutorial] 新手教學啟動失敗，改為直接開局：", err);
      tutorial.active = false;
      tutorial.saved = null;
      if (typeof initRunState === "function") initRunState();
    }
    if (tutorial.active) return;   // 教學已成功進入戰鬥畫面
  }
  openAdventurePrep();
});
deferInitialGameUI();
