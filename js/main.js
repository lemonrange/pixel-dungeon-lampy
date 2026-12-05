"use strict";


/* ============================================================
 * 【啟動】
 * ============================================================ */
document.addEventListener("dragstart", (e) => e.preventDefault());
/* ===== 分頁切到背景：暫停 #bg-lift 的長駐 CSS 動畫（不讓合成器空轉） ===== */
(function bindBackgroundThrottle() {
  const sync = () => {
    if (typeof document === "undefined" || !document.getElementById) return;
    const hidden = document.visibilityState === "hidden" || document.hidden === true;
    const bg = document.getElementById("bg-lift");
    if (!bg) return;
    const layers = [bg].concat(bg.querySelectorAll ? Array.prototype.slice.call(bg.querySelectorAll("*")) : []);
    layers.forEach(el => {
      if (!el || !el.style) return;
      // 回前景清空內聯值，讓 CSS 的 animation 定義重新接手（不寫死狀態）
      el.style.animationPlayState = hidden ? "paused" : "";
    });
  };
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("visibilitychange", sync);
  }
  sync();
})();
if (typeof window !== "undefined") {
  window.addEventListener("resize", scheduleFitScale);
}
document.getElementById("confirm-btn").addEventListener("click", () => {
  setBoardLift(false);   // v1.5.2 確認攻擊 → 自動放下棋盤（交鋒舞台：敵棋跳出並排）
  // v1.5.2 放下動畫：先讓 .is-gauntlet 轉場（約 .45s）播完，再開始結算
  setTimeout(() => { confirmAttack(); }, 470);
});
// v1.5.2 棋盤拿起（佈陣）／放下（交鋒）視角切換鈕
{
  const liftBtn = document.getElementById("lift-btn");
  if (liftBtn) liftBtn.addEventListener("click", () => {
    // v1.5.3：結算動畫播放期間鎖定「拿起／放下」切換鈕（防連點亂切鏡頭；
    //   確認攻擊的自動放下走 main.js 上一行的程式呼叫，不經此守衛）
    if (battle.animating || battle.phase === "SETTLING") return;
    setBoardLift(isBoardDown());
  });
}
document.getElementById("reward-upgrade-btn").addEventListener("click", pickRewardUpgrade);
document.getElementById("shop-leave-btn").addEventListener("click", () => finishNode());
document.getElementById("shop-refresh-btn").addEventListener("click", () => {
  showConfirm(`確定重新進貨（🪙 ${shopRefreshPrice()}）？未售出的商品會全部換掉。`, () => buyShopRefresh(), "重新進貨");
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
    if (item) run.gold += item.price;   // 取消商店服務（升級／刪牌／熔合）：退款
    run.pendingShopItem = null;
    updateHud();
    openShopRefresh();
  } else {
    showScreen("reward");
  }
});
document.getElementById("cycle-hp").addEventListener("click", () => applyCycleGrowth("hp"));
document.getElementById("cycle-upgrade").addEventListener("click", () => applyCycleGrowth("upgrade"));
document.getElementById("cycle-cards").addEventListener("click", () => applyCycleGrowth("cards"));
document.getElementById("end-restart-btn").addEventListener("click", () => newRun());

/* ===== 音效 ===== */
sfx.init();
(function bindSfxButton() {
  const btn = document.getElementById("sfx-btn");
  if (!btn) return;
  btn.addEventListener("click", () => sfx.toggle());
})();

/* ===== 選項（傷害呈現／結算方式） ===== */
loadOptions();
(function bindOptions() {
  const btn = document.getElementById("options-btn");
  if (btn) btn.addEventListener("click", () => openOptions());
  const closeBtn = document.getElementById("options-close-btn");
  if (closeBtn) closeBtn.addEventListener("click", () => closeOptions());
})();

/* ===== 戰鬥鏡頭綁定：點棋盤出牌、道具抽屜、日誌收折 =====
     v1.5.1 一鏡到底：#eye-btn 已移除（佈陣恆為主棋盤鏡頭，結算自動切觀戰） */
(function bindBattleViews() {
  const postClose = document.getElementById("post-shop-close");
  if (postClose) postClose.addEventListener("click", () => closePostShop());
  // v1.3.5 戰鬥日誌收折：點「📜 戰報」展開／收起
  const logBtn = document.getElementById("log-btn");
  const logWrap = document.getElementById("log-wrap");
  if (logBtn && logWrap) logBtn.addEventListener("click", () => {
    logWrap.classList.toggle("collapsed");
    logWrap.classList.toggle("open");
    const inner = document.getElementById("log");
    if (inner && !logWrap.classList.contains("collapsed")) inner.scrollTop = inner.scrollHeight;
  });
})();

/* ===== 像素頭像初始化 ===== */
(function initAvatars() {
  const mAv = document.getElementById("monster-avatar");
  if (mAv) mAv.innerHTML = pxSvg("monster");
  const pAv = document.getElementById("player-avatar");
  if (pAv) pAv.innerHTML = pxSvg("player");
  const tP = document.getElementById("title-player");
  if (tP) tP.innerHTML = pxSvg("player");
  const tM = document.getElementById("title-monster");
  if (tM) tM.innerHTML = pxSvg("monster");
  const tG = document.getElementById("title-mascot");
  if (tG) tG.innerHTML = pxSvg("mascot");
  const gG = document.getElementById("guide-mascot");
  if (gG) gG.innerHTML = pxSvg("mascot");
})();

/* ===== 吉祥物提示框按鈕 ===== */
(function bindGuide() {
  const okBtn = document.getElementById("guide-btn");
  if (okBtn) okBtn.addEventListener("click", () => {
    if (tutorial.active && tutorial.done) tutorialNext();   // 勝利後：翻總結頁／最後一頁結束教學
  });
  const skipBtn = document.getElementById("guide-skip");
  // v1.5.5：跳過＝立即收掉引導並寫入 localStorage（下次不再自動彈出，選項可重看）
  if (skipBtn) skipBtn.addEventListener("click", () => finishTutorial());
  const replayBtn = document.getElementById("options-replay-tutorial");
  if (replayBtn) replayBtn.addEventListener("click", () => replayTutorial());
})();

/* ===== 啟動：資料初始化後直接啟用主畫面（同步，不播轉場） ===== */
initRunState();
activateScreen("title");
if (typeof I18N !== "undefined") I18N.init();   // 英文模式：載入時套用翻譯

document.getElementById("title-start-btn").addEventListener("click", () => {
  // v1.5.5：看過（或跳過）教學就直進地圖；想看：選項 →「重看新手教學」
  if (tutorialShouldAutoStart()) {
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
  newRun({ choose: true });   // v1.8.x：先抽 3 套起手配置再進地圖
});