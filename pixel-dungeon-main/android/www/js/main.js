"use strict";


/* ============================================================
 * 【啟動】
 * ============================================================ */
document.addEventListener("dragstart", (e) => e.preventDefault());
if (typeof window !== "undefined") {
  window.addEventListener("resize", scheduleFitScale);
}
document.getElementById("confirm-btn").addEventListener("click", confirmAttack);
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

/* ===== 戰鬥雙鏡頭：眼睛回觀戰、點棋盤出牌、道具抽屜、日誌收折 ===== */
(function bindBattleViews() {
  const eye = document.getElementById("eye-btn");
  if (eye) eye.addEventListener("click", () => setBattleView("stage"));
  const catcher = document.getElementById("board-catcher");
  if (catcher) catcher.addEventListener("click", () => setBattleView("play"));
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
  if (skipBtn) skipBtn.addEventListener("click", () => finishTutorial());
})();

/* ===== 啟動：資料初始化後直接啟用主畫面（同步，不播轉場） ===== */
initRunState();
activateScreen("title");
if (typeof I18N !== "undefined") I18N.init();   // 英文模式：載入時套用翻譯

document.getElementById("title-start-btn").addEventListener("click", () => {
  startTutorial();   // 先打教學關卡，教學結束（或跳過）才進地圖
});