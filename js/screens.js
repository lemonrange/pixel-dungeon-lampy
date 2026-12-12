"use strict";

/* ============================================================
 * 【畫面與節點流程（screens.js）】
 *   1. 通用確認列
 *   2. 開局、轉場入口與結束一局
 *   3. 商店與永久被動
 *   4. 戰後商店（卡包抽卡）
 *   5. 休息點、鍛造與聖泉
 *   6. 牌組操作畫面（升級／刪牌／熔合預覽／配方一覽）
 *   7. 卡牌與聖物獎勵彈窗
 *   8. 無盡模式與輪次結算
 *   9. 戰報日誌
 * ============================================================ */

/* ============================================================
 * 1. 通用確認列
 * ============================================================ */
function showConfirm(message, onConfirm, okText, host) {
  const old = document.getElementById("confirm-bar");
  if (old) discardDeckDrawerPopup(old);
  const bar = document.createElement("div");
  bar.id = "confirm-bar";
  const msg = document.createElement("span");
  msg.className = "cb-msg";
  msg.textContent = String(message ?? "");
  bar.appendChild(msg);
  const close = callback => {
    if (!host) return closeDeckDrawerPopup(bar, bar, callback, { remove: true });
    discardDeckDrawerPopup(bar);
    if (callback) callback();
  };
  const ok = document.createElement("button");
  ok.textContent = okText || "確定";
  ok.onclick = () => close(onConfirm);
  bar.appendChild(ok);
  const no = document.createElement("button");
  no.textContent = "取消";
  no.onclick = () => close(null);
  if (host) bar.insertBefore(no, ok);
  else bar.appendChild(no);
  if (typeof I18N !== "undefined") I18N.apply(bar);
  if (!host) {
    // 方案 1：全身覆蓋存檔確認改為「全屏暗色遮罩＋中央深藍金框卡片」
    bar.classList.add("confirm-overlay");
    const card = document.createElement("div");
    card.className = "confirm-card";
    while (bar.firstChild) card.appendChild(bar.firstChild);
    bar.appendChild(card);
  }
  (host || document.body).appendChild(bar);
  if (!host) openDeckDrawerPopup(bar, bar, { backdrop: false });
}

/* ============================================================
 * 2. 開局、轉場入口與結束一局
 * ============================================================ */
const TUTORIAL_ENTRY_BANNER_KEY = "pd_tutorial_entry_banner_seen_v1";
let defeatMotion = null;

function initRunState(options) {
  delete run.runId;
  run.techLoadout = typeof createMetaTechLoadout === "function" ? createMetaTechLoadout() : { pure: false, ids: [] };
  delete run.techShopLayer;
  run.techLastEmberUsed = false;
  run.pendingShopItem = null;
  delete run.pendingShopPaidPrice;
  run.arenaBonus = false;
  const renderUI = !options || options.renderUI !== false;
  run.act = CONFIG.playerMaxAct;
  run.slain = 0;
  run.passives = { hand: 0, recover: 0, shield: 0 };
  run.relics = [];
  run.shrineNextBattle = createShrinePending();
  run.loadoutId = null;
  run.handBase = null;
  run.playLimit = null;
  delete run.maxAct;
  run.compassUsed = false;
  run.pendingForge = false;
  run.gold = 0;
  run.cycle = 1;
  run.layer = -1;
  run.nodeIndex = -1;
  run.isEndless = false;
  run.standardCleared = false;
  run.awardedShards = 0;
  run.restVisits = 0;
  run.restActionsLeft = 0;
  run.deck = [
    makeCard({ type: "number", min: 1, max: 6 }),
    makeCard({ type: "number", min: 2, max: 8 }),
    makeCard({ type: "number", min: 3, max: 9 }),
    makeCard({ type: "number", min: 1, max: 4, dice: "twin" }),
    makeCard({ type: "mech", mech: "berserk" }),
    makeCard({ type: "mech", mech: "chain" }),
    makeCard({ type: "mech", mech: "boost" }),
    makeCard({ type: "func", func: "block" }),
    makeCard({ type: "func", func: "heal" }),
  ];
  run.map = generateMap();
  run.reachable = run.map[0].map((_, i) => ({ layer: 0, index: i }));
  run.path = [];
  if (renderUI) {
    updateHud();
    renderMap();
  }
}

function showSaveLoadTransition(button) {
  const overlay = document.createElement("div");
  overlay.className = "abyss-save-transition";
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-live", "polite");
  const match = String(button.textContent || "").match(/(?:第|Floor)\s*(\d+)\s*層?/i);
  const floor = match ? match[1] : "1";
  const top = document.createElement("div");
  top.className = "abyss-save-curtain top";
  const bottom = document.createElement("div");
  bottom.className = "abyss-save-curtain bottom";
  const label = document.createElement("span");
  label.className = "abyss-memory-seal";
  label.textContent = document.documentElement.lang === "en"
    ? `◆ MEMORY SYNC · RESTORING FLOOR ${floor} ◆`
    : `◆ 記憶同步 · 還原第 ${floor} 層戰局 ◆`;
  overlay.appendChild(top);
  overlay.appendChild(bottom);
  overlay.appendChild(label);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => {
    overlay.classList.add("is-closing");
    label.classList.add("is-visible");
  });
  setTimeout(() => {
    try {
      if (typeof continueAdventure !== "function") throw new Error("continueAdventure is unavailable");
      continueAdventure();
    } catch (error) {
      console.error("讀取冒險存檔失敗：", error);
    }
    overlay.classList.add("is-opening");
    label.classList.remove("is-visible");
    label.classList.add("is-fading");
    setTimeout(() => overlay.remove(), 360);
  }, 360);
}

function showFirstFloorEntry() {
  if (typeof __test !== "undefined" || run.layer !== -1 || run.cycle !== 1) return;
  const overlay = document.createElement("div");
  overlay.className = "abyss-lift-gates";
  overlay.setAttribute("aria-hidden", "true");
  const left = document.createElement("div");
  left.className = "abyss-lift-gate left";
  const right = document.createElement("div");
  right.className = "abyss-lift-gate right";
  overlay.appendChild(left);
  overlay.appendChild(right);
  document.body.appendChild(overlay);
  setTimeout(() => {
    overlay.remove();
    document.querySelectorAll("#screen-map .node.reachable").forEach((node, index) => {
      node.style.animationDelay = `${index * 85}ms`;
      node.classList.add("arrival-lit");
      node.addEventListener("animationend", () => {
        node.classList.remove("arrival-lit");
        node.style.animationDelay = "";
      }, { once: true });
    });
  }, 360);
}

function showFirstTutorialEntryBanner() {
  if (typeof __test !== "undefined" || !document.getElementById("screen-battle")?.classList.contains("active") ||
      !(battle.tutorial || (typeof tutorial !== "undefined" && tutorial.active)) ||
      document.getElementById("tutorial-entry-banner")) return;
  try {
    if (localStorage.getItem(TUTORIAL_ENTRY_BANNER_KEY) === "1") return;
    localStorage.setItem(TUTORIAL_ENTRY_BANNER_KEY, "1");
  } catch (error) {
    console.warn("無法記錄首次教學橫幅狀態：", error);
  }
  const english = document.documentElement.lang === "en";
  const banner = document.createElement("div");
  banner.id = "tutorial-entry-banner";
  banner.className = "tutorial-entry-banner";
  banner.setAttribute("role", "button");
  banner.setAttribute("tabindex", "0");
  const mascot = document.createElement("strong");
  mascot.className = "tutorial-entry-mascot";
  mascot.textContent = english ? "LAMPY" : "燈燈";
  const message = document.createElement("span");
  message.textContent = english
    ? "First time in the dungeon? Follow me to learn one Field Fusion trick and you'll be set!"
    : "第一次進地城？跟著本燈學一招戰地熔合就穩了！";
  banner.appendChild(mascot);
  banner.appendChild(message);
  const dismiss = () => {
    banner.classList.add("is-closing");
    setTimeout(() => banner.remove(), 240);
    document.removeEventListener("pointerdown", dismissOnPlay, true);
  };
  const dismissOnPlay = event => {
    const target = event.target;
    if (target && target.closest && target.closest("#hand .card, #board .cell")) dismiss();
  };
  banner.addEventListener("click", dismiss);
  banner.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") dismiss();
  });
  document.addEventListener("pointerdown", dismissOnPlay, true);
  document.body.appendChild(banner);
  requestAnimationFrame(() => banner.classList.add("is-visible"));
}

function installAbyssEntryTransitions() {
  if (typeof document === "undefined" || typeof __test !== "undefined") return;
  document.addEventListener("click", event => {
    const button = event.target && event.target.closest && event.target.closest("#title-continue-btn");
    if (!button || button.hidden) return;
    if (button.dataset.saveTransition) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    button.dataset.saveTransition = "1";
    showSaveLoadTransition(button);
    setTimeout(() => { delete button.dataset.saveTransition; }, 760);
  }, true);
  const battleScreen = document.getElementById("screen-battle");
  if (battleScreen && typeof MutationObserver === "function") {
    const observer = new MutationObserver(showFirstTutorialEntryBanner);
    observer.observe(battleScreen, { attributes: true, attributeFilter: ["class"] });
  }
}

function newRun(opts) {
  const o = opts || {};
  initRunState();
  const enterStartedRun = () => {
    if (typeof metaTechHas === "function" && metaTechHas("econ-relay")) run.gold += 15;
    if (typeof startActiveRun === "function") startActiveRun(o.devTest === true);
    if (o.deferFirstFloorEntry) {
      if (!o.devTest) showScreen("map");
      if (typeof o.onStartedRun === "function") o.onStartedRun();
      return;
    }
    showFirstFloorEntry();
    showScreen("map");
  };
  if (o.loadoutId) { applyStarterLoadout(o.loadoutId); enterStartedRun(); return; }
  const modal = (typeof document !== "undefined" && document) ? document.getElementById("loadout-popup") : null;
  if (typeof __test !== "undefined") {
    if (!o.loadoutId) { enterStartedRun(); return; }
    applyStarterLoadout(o.loadoutId);
    enterStartedRun();
    return;
  }
  installAbyssEntryTransitions();
  if (o.noPopup || !modal) {
    applyStarterLoadout(STARTER_LOADOUT_DEFAULT);
    enterStartedRun();
    return;
  }
  showLoadoutChoice(function (id) {
    applyStarterLoadout(id);
    enterStartedRun();
  });
}

function cancelDefeatMotion() {
  if (!defeatMotion) return;
  const { screen, layer, wasInert, timer } = defeatMotion;
  defeatMotion = null;
  clearTimeout(timer);
  screen.inert = wasInert;
  screen.classList.remove("core-defeat-fall");
  layer.remove();
}

function endRun() {
  if (defeatMotion) return;
  battle.active = false;
  setResolving(false);
  if (typeof clearBattleFx === "function") clearBattleFx({ resetFlip: true });
  sfx.play("defeat");
  const depth = Math.max(1, run.layer + 1);
  let deathShards = 0;
  const defeatReview = typeof metaGetDefeatReview === "function" ? metaGetDefeatReview() : null;
  if (!run.standardCleared && typeof metaAwardDeath === "function") {
    deathShards = metaAwardDeath();
  }
  if (typeof metaMarkRunEnded === "function") metaMarkRunEnded();
  if (typeof clearActiveRun === "function") clearActiveRun();
  document.getElementById("end-title").innerHTML = `${pxInlineIcon("curse")} 行動值耗盡…`;
  document.getElementById("end-detail").innerHTML =
    `<span>存活到第 ${run.cycle} 輪第 ${depth} 層 ／ 金幣 ${run.gold} ／ 牌組 ${run.deck.length} 張</span>` +
    (deathShards > 0 ? ` · ${pxInlineIcon("ui_shard_badge")} 獲得 +${deathShards} 餘燼碎晶` : "");
  const review = document.getElementById("defeat-review");
  if (review && defeatReview) {
    review.classList.remove("hidden");
    document.getElementById("defeat-review-title").textContent = `燈燈戰術復盤｜${defeatReview.title}`;
    document.getElementById("defeat-review-advice").textContent = defeatReview.advice;
  }
  if (typeof renderLampRunReport === "function") renderLampRunReport("end", false);
  const screen = document.getElementById("screen-battle");
  const end = document.getElementById("screen-end");
  if (run.act > 0 || !coreStageMotion() || !screen?.classList.contains("active") || !end) {
    showScreen("end");
    return;
  }
  const wasInert = screen.inert;
  const layer = mountCoreStageEffect("core-defeat-flash");
  const gen = battle.animGen;
  const timer = setTimeout(() => {
    cancelDefeatMotion();
    if (battle.animGen !== gen || !screen.classList.contains("active")) return;
    end.classList.add("core-defeat-result");
    activateScreen("end");
    setTimeout(() => end.classList.remove("core-defeat-result"), 260);
  }, 450);
  defeatMotion = { screen, layer, wasInert, timer };
  screen.inert = true;
  screen.classList.add("core-defeat-fall");
}

/* ============================================================
 * 3. 商店與永久被動
 * ============================================================ */
let shopStock = [];
let shopRemoveCount = 0;
let shopRefreshCount = 0;
let shopRestockBusy = false;

const SERVICE_MODES = { upgrade: "shop-upgrade", star: "shop-star", remove: "shop-remove", merge: "shop-merge" };
const PASSIVE_GOODS = [
  { key: "hand",    icon: "ui_hand_plus",    name: "手牌上限 +1",  desc: "每回合多抽 1 張手牌（戰鬥全程生效）", base: 45 },
  { key: "recover", icon: "ui_battery_heal", name: "戰後恢復 +3", desc: "戰後行動值恢復量 +3（行動值無上限，每場戰勝立即生效）", base: 40 },
  { key: "shield",  icon: "ui_start_shield", name: "開局護盾 +5",  desc: "每場戰鬥開場獲得 5 點護盾，先吸收怪物攻擊", base: 40 },
];

function shopLayerKey() {
  return `${run.cycle}:${run.layer}`;
}

function isShopUpgradeService(kind) {
  return kind === "upgrade" || kind === "star";
}

function shopServicePrice(kind, base) {
  let price = abyssShopPrice(base);
  if (typeof metaTechHas !== "function") return price;
  if ((kind === "remove" || kind === "star") && metaTechHas("econ-apex-b", 25)) price = Math.ceil(price * 0.8);
  if ((kind === "remove" && metaTechHas("econ-base")) ||
      (isShopUpgradeService(kind) && metaTechHas("econ-b") && run.techShopLayer !== shopLayerKey())) price -= 5;
  return Math.max(1, price);
}

function shopUpgradePrice(kind) {
  return shopServicePrice(kind, kind === "star" ? CONFIG.starUpgradePrice : 28);
}

function abyssShopPrice(base) {
  return typeof metaEdictShopPrice === "function" ? metaEdictShopPrice(base) : base;
}

function shopItemLabel(item) {
  if (item.kind === "card") return cardPreviewName(item.tpl);
  if (item.kind === "upgrade") return "升級一張卡";
  if (item.kind === "remove") return "刪除一張卡";
  if (item.kind === "merge") return "熔合兩張卡";
  if (item.kind === "star") return "★+2 直升一張卡";
  return `回復 ${item.amount} 行動值`;
}

function shopCardHtml(tpl, level) {
  const card = { ...tpl, level };
  if (card.type === "number") {
    const face = numberFace(card) === "🪞" ? "🪞" : `${card.min}~${card.max}`;
    const trait = cardTextData("dice", card.dice, cardTrait(card), true);
    const lv = level ? `<span class="lvl">★${level}</span>` : "";
    return `<div class="card number big">${face}${lv}<div class="card-name">${trait ? trait.name : "數字骰"}</div></div>`;
  }
  return cardHtml(card);
}

function shopItemDesc(item) {
  if (item.kind === "card") return cardPreviewDesc({ ...item.tpl, level: item.star || 0 });
  if (item.kind === "upgrade")
    return "⬆️ 升級一張卡：從牌組挑一張升級（數字卡上下限 +2，機制卡效果變強）";
  if (item.kind === "star")
    return "🌟 ★+2 直升：從牌組挑一張卡直接升 2 級（數字卡上下限 +4，機制卡效果連升兩級）——不限次數，錢多就買";
  if (item.kind === "remove")
    return `🗑️ 刪除一張卡：從牌組永久移除一張卡（牌組至少保留 ${CONFIG.minDeckSize} 張）`;
  if (item.kind === "merge")
    return "🔗 熔合兩張卡：適用新星等規則（含 0 星為星等相加 +1；皆非 0 星直接相加），適用同名升級／配方合成／同類通用融合；跨類型奇蹟配方需金幣或行動值";
  return `💊 回復 ${item.amount} 行動值：立即補充（行動值無上限，可直接超過滿格刻度）`;
}

function serviceAvailable(kind) {
  if (kind === "remove") return run.deck.length > CONFIG.minDeckSize;
  if (kind === "merge") return run.deck.length >= 2;
  return true;
}

function shopItemHtml(item) {
  if (item.kind === "card") return shopCardHtml(item.tpl, item.star || 0);
  if (item.kind === "upgrade")
    return `<div class="card mech big">${pxSvg("boost")}<div class="card-name">升級一張卡</div></div>`;
  if (item.kind === "star")
    return `<div class="card mech big">${pxSvg("peak")}<div class="card-name">★+2 直升一張卡</div></div>`;
  if (item.kind === "remove")
    return `<div class="card service remove big">${pxSvg("remove")}<div class="card-name">刪除一張卡</div></div>`;
  if (item.kind === "merge")
    return `<div class="card service merge big">${pxSvg("merge")}<div class="card-name">熔合兩張卡</div></div>`;
  return `<div class="card func big">${pxSvg("heal")}<div class="card-name">回復 ${item.amount} 行動值</div></div>`;
}

function openShop() {
  shopStock = [];
  shopRefreshCount = 0;
  shopRemoveCount = 0;
  rollShopStock();
  selectShopTab(0);
  renderShopItems();
  updateHud();
  sfx.play("mystery");
  showScreen("shop");
}

function rollShopStock() {
  shopStock = [];
  const starChance = typeof runHighStarChance === "function" ? runHighStarChance() : 0;
  shuffle(CARD_POOL).slice(0, 3).forEach(tpl => {
    const star = starChance > 0 && rand(100) < starChance ? 3 + rand(3) : 0;
    shopStock.push({ kind: "card", tpl, star, price: abyssShopPrice(randBetween(22, 30)) });
  });
  shopStock.push({ kind: "heal", amount: 15, price: abyssShopPrice(18) });
  shopStock.push({ kind: "upgrade", price: shopUpgradePrice("upgrade") });
  shopStock.push({ kind: "star", price: shopUpgradePrice("star") });
  shopStock.push({ kind: "remove", price: shopRemovePrice() });
  shopStock.push({ kind: "merge", price: abyssShopPrice(CONFIG.shopMergePrice) });
}

function shopRemovePrice() {
  return shopServicePrice("remove", CONFIG.shopRemovePrice + (CONFIG.shopRemoveStep || 10) * shopRemoveCount);
}

function refreshShopRemovePrice() {
  shopRemoveCount++;
  const it = shopStock.find(x => x.kind === "remove");
  if (it) it.price = shopRemovePrice();
}

function shopRefreshPrice() {
  return abyssShopPrice(CONFIG.shopRefreshBase + CONFIG.shopRefreshStep * shopRefreshCount);
}

function shopStockShelves() {
  return ["shop-items", "shop-service-items"].flatMap(id => Array.from(document.getElementById(id)?.children || []));
}

function buyShopRefresh() {
  const price = shopRefreshPrice();
  if (shopRestockBusy || run.gold < price) return;
  const screen = document.getElementById("screen-shop");
  const cards = shopStockShelves();
  const animate = coreStageMotion() && screen?.classList.contains("active") &&
    cards.length && cards.every(card => typeof card.animate === "function");
  const wasInert = screen?.inert;
  const unlock = () => {
    shopRestockBusy = false;
    screen.inert = wasInert;
  };
  if (animate) {
    shopRestockBusy = true;
    screen.inert = true;
    const refresh = document.getElementById("shop-refresh-btn");
    if (refresh) refresh.disabled = true;
  }
  run.gold -= price;
  shopRefreshCount++;
  rollShopStock();
  log(`🔄 商店重新進貨（花費 ${price} 金幣）`);
  updateHud();
  if (!animate) { renderShopItems(); return; }
  const stock = shopStock;
  cards.forEach(card => card.animate([{}, { transform: "scaleX(.05)", opacity: .2 }],
    { duration: 130, easing: "ease-in", fill: "forwards" }));
  setTimeout(() => {
    if (shopStock !== stock || !screen.classList.contains("active")) { unlock(); return; }
    renderShopItems();
    const newCards = shopStockShelves();
    const refresh = document.getElementById("shop-refresh-btn");
    if (refresh) refresh.disabled = true;
    newCards.forEach((card, i) => card.animate([
      { transform: "scaleX(.05)", opacity: .2 }, { transform: "scaleX(1)", opacity: 1 },
    ], { duration: 180, delay: i * 40, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" }));
    setTimeout(() => {
      unlock();
      if (refresh && shopStock === stock) refresh.disabled = run.gold < shopRefreshPrice();
    }, 180 + Math.max(0, newCards.length - 1) * 40);
  }, 130);
}

function shopPassivePrice(g) {
  return abyssShopPrice(g.base + CONFIG.shopPassiveStep * ((run.passives && run.passives[g.key]) || 0));
}

function buyShopPassive(key) {
  const g = PASSIVE_GOODS.find(x => x.key === key);
  if (!g || run.gold < shopPassivePrice(g)) return;
  const price = shopPassivePrice(g);
  run.gold -= price;
  if (!run.passives) run.passives = { hand: 0, recover: 0, shield: 0 };
  run.passives[key] = (run.passives[key] || 0) + 1;
  log(`💎 永久強化：${g.name}（第 ${run.passives[key]} 次購買，花費 ${price} 金幣）`);
  updateHud();
  renderShopItems();
}

function selectShopTab(index, animate = false) {
  const tabs = Array.from(document.querySelectorAll("#shop-tabs [role=tab]"));
  const previous = tabs.findIndex(tab => tab.getAttribute("aria-selected") === "true");
  if (!tabs[index] || (animate && index === previous)) return;
  const slide = animate && previous >= 0 && coreStageMotion();
  tabs.forEach((tab, i) => {
    const active = i === index;
    const panel = document.getElementById(tab.getAttribute("aria-controls"));
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    panel.hidden = !active;
    panel.classList.remove("shop-slide-left", "shop-slide-right");
    if (!animate) panel.scrollTop = 0;
    if (active && slide) panel.classList.add(index > previous ? "shop-slide-right" : "shop-slide-left");
  });
}

function bindShopTabs() {
  const nav = document.getElementById("shop-tabs");
  if (!nav || nav.__shopTabsBound) return;
  nav.__shopTabsBound = true;
  const tabs = Array.from(nav.querySelectorAll("[role=tab]"));
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => selectShopTab(i, true));
    tab.addEventListener("keydown", event => {
      let next;
      if (event.key === "ArrowLeft") next = (i + tabs.length - 1) % tabs.length;
      else if (event.key === "ArrowRight") next = (i + 1) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      else return;
      event.preventDefault();
      selectShopTab(next, true);
      tabs[next].focus();
    });
  });
}

function renderShopItems() {
  const row = document.getElementById("shop-items");
  const serviceRow = document.getElementById("shop-service-items") || row;
  row.innerHTML = "";
  if (serviceRow !== row) serviceRow.innerHTML = "";
  const addShelf = (host, kind, label) => {
    const shelf = document.createElement("section");
    shelf.className = "shop-shelf";
    const heading = document.createElement("h3");
    heading.className = "shop-shelf-heading shop-head-" + kind;
    heading.textContent = label;
    const grid = document.createElement("div");
    grid.className = "shop-" + kind + "-grid";
    shelf.appendChild(heading);
    shelf.appendChild(grid);
    host.appendChild(shelf);
    return grid;
  };
  const supplyGrid = addShelf(row, "supply", "補給與戰鬥卡牌");
  const serviceGrid = addShelf(serviceRow, "service", "卡組強化與改造服務");
  let serviceStarted = false;
  shopStock.forEach((item, i) => {
    const isService = !!SERVICE_MODES[item.kind];
    const isFirstService = isService && !serviceStarted;
    if (isService) serviceStarted = true;
    const disabled = item.sold || run.gold < item.price ||
      (isService && !serviceAvailable(item.kind));
    const div = document.createElement("div");
    div.className = "shop-item" +
      (isService ? " kind-service" : " kind-supply") +
      (isFirstService ? " is-section-start" : "") +
      (item.sold ? " sold" : "") +
      (disabled && !item.sold ? " is-unaffordable" : "");
    div.innerHTML = shopItemHtml(item);
    const itemEl = div.firstChild;
    if (itemEl && itemEl.setAttribute) itemEl.setAttribute("data-desc", shopItemDesc(item));
    const typeTag = document.createElement("div");
    typeTag.className = "shop-item-type";
    typeTag.textContent = isService ? "改造服務" : (item.kind === "card" ? "卡牌" : "補給");
    div.insertBefore(typeTag, div.firstChild);
    const detail = document.createElement("p");
    detail.className = "shop-item-desc";
    detail.textContent = shopItemDesc(item);
    div.appendChild(detail);
    const foot = document.createElement("div");
    foot.className = "shop-item-foot";
    const price = document.createElement("div");
    price.className = "price";
    price.innerHTML = item.sold ? `${pxInlineIcon("ui_sold_tag")} 已售出` : pxPrice(item.price);
    foot.appendChild(price);
    const btn = document.createElement("button");
    btn.textContent = "購買";
    btn.disabled = disabled;
    const triggerBuy = () => {
      if (item.sold || btn.disabled) return;
      showConfirm(`確定購買「${shopItemLabel(item)}」（${item.price} 金幣）？`, () => buyShopItem(i, btn), "確定購買");
    };
    btn.addEventListener("click", triggerBuy);
    if (itemEl && itemEl.addEventListener) {
      itemEl.addEventListener("click", () => triggerBuy());
    }
    foot.appendChild(btn);
    div.appendChild(foot);
    // 選中商品：金色外框＋底部完整數值詳情欄
    div.addEventListener("click", () => {
      document.querySelectorAll("#shop-items .shop-item, #shop-service-items .shop-item")
        .forEach(el => el.classList.toggle("is-selected", el === div));
      const detailBar = document.getElementById("shop-detail");
      if (detailBar) detailBar.textContent = `${shopItemLabel(item)}｜${shopItemDesc(item)}`;
    });
    (isService ? serviceGrid : supplyGrid).appendChild(div);
  });

  const passRow = document.getElementById("shop-passives");
  if (passRow) {
    passRow.innerHTML = "";
    PASSIVE_GOODS.forEach(g => {
      const price = shopPassivePrice(g);
      const bought = (run.passives && run.passives[g.key]) || 0;
      const div = document.createElement("div");
      div.className = "shop-item passive";
      div.innerHTML = `<div class="shop-item-type">聖物</div>` +
        `<div class="passive-icon">${pxSvg(g.icon)}</div>` +
        `<div class="passive-name"><span>${g.name}</span>${bought ? `<span>（已有 ×${bought}）</span>` : ""}</div>` +
        `<div class="passive-desc shop-item-desc">${g.desc}</div>`;
      const foot = document.createElement("div");
      foot.className = "shop-item-foot";
      const priceTag = document.createElement("div");
      priceTag.className = "price";
      priceTag.innerHTML = pxPrice(price);
      foot.appendChild(priceTag);
      const btn = document.createElement("button");
      btn.textContent = "購買";
      btn.disabled = run.gold < price;
      btn.addEventListener("click", () => {
        showConfirm(`確定購買「${g.name}」（${price} 金幣）？效果永久保留，之後回購會漲價。`,
          () => buyShopPassive(g.key), "確定購買");
      });
      foot.appendChild(btn);
      div.appendChild(foot);
      div.addEventListener("click", () => {
        document.querySelectorAll("#shop-passives .shop-item")
          .forEach(el => el.classList.toggle("is-selected", el === div));
        const detailBar = document.getElementById("shop-detail");
        if (detailBar) detailBar.textContent = `${g.name}｜${g.desc}`;
      });
      passRow.appendChild(div);
    });
  }
  const refreshBtn = document.getElementById("shop-refresh-btn");
  if (refreshBtn) {
    refreshBtn.innerHTML = `<span aria-hidden="true">🔄</span> <span>重新進貨</span> ${pxPrice(shopRefreshPrice())}`;
    refreshBtn.disabled = run.gold < shopRefreshPrice();
  }
  const lampTrade = typeof renderLampTradeOffer === "function" && renderLampTradeOffer("shop");
  bindShopTabs();
  const counts = [supplyGrid.children.length, passRow?.children.length || 0,
    serviceGrid.children.length + Number(!!lampTrade)];
  document.querySelectorAll("#shop-tabs .shop-tab-count").forEach((badge, i) => {
    badge.textContent = String(counts[i]);
  });
}

function buyShopItem(i, btn) {
  const item = shopStock[i];
  if (!item || item.sold || run.gold < item.price) return;
  if (SERVICE_MODES[item.kind]) {
    if (!serviceAvailable(item.kind)) return;
    run.gold -= item.price;
    run.pendingShopItem = i;
    run.pendingShopPaidPrice = item.price;
    updateHud();
    openDeckScreen(SERVICE_MODES[item.kind]);
    return;
  }
  run.gold -= item.price;
  if (item.kind === "card") {
    run.deck.push(makeCard({ ...item.tpl }, item.star || 0));
    log(`🛒 購買了 ${cardName(run.deck[run.deck.length - 1])}`);
  } else {
    run.act += item.amount;
  }
  item.sold = true;
  updateHud();
  openShopRefresh();
}

function openShopRefresh() {
  renderShopItems();
  showScreen("shop");
}

/* ============================================================
 * 4. 戰後商店（卡包抽卡）
 * ============================================================ */
const POST_PACKS = [
  { kind: "blue",    icon: "blue", name: "戰士卡包", desc: "必出特殊骰，有機率超新星／重裝骰", price: 15 },
  { kind: "red",     icon: "red",  name: "機關卡包", desc: "開 3 張紅卡挑 1 張（精準構築）", price: 25 },
  { kind: "green",   icon: "green", name: "秘術卡包",
    desc: "綠色特殊卡（第 2 層起必定上架，每店限購 1）",
    tag: "含回復／護盾／追加傷稀有綠卡",
    price: 25 },
  { kind: "rainbow", icon: "rainbow", name: "奇蹟卡包", desc: "全卡池：含特殊骰與融合產物", price: 60 },
  { kind: "item",    icon: "item", name: "物品卡包",
    desc: "開 3 張白色物品卡挑 1 張（每店限購 1）",
    tag: "回復／護盾／增傷／控制",
    price: 30 },
];

let postShopStock = [];
let postShopBought = new Set();
let postShopChoices = {};
let postPackChoiceEl = null;
let postShopGoldEarned = 0;

function postShopPool(kind) {
  if (kind === "blue") {
    return [
      ...CARD_POOL.filter(t => t.type === "number" && t.dice),
      { type: "number", min: 4, max: 8, dice: "precise" },
      { type: "number", min: 8, max: 16, dice: "heavy" },
      { type: "number", min: 5, max: 10, dice: "supernova" },
    ];
  }
  if (kind === "red") return CARD_POOL.filter(t => t.type === "mech" && !GREEN_MECHS.includes(t.mech));
  if (kind === "item") return CARD_POOL.filter(t => t.type === "func");
  if (kind === "green") return GREEN_MECHS.map(m => ({ type: "mech", mech: m }));
  return [
    ...CARD_POOL,
    ...GREEN_MECHS.map(m => ({ type: "mech", mech: m })),
    ...FUSION_RECIPES.map(r => r.out),
  ];
}

function savePostShopCheckpoint() {
  if (typeof saveActiveRun === "function") saveActiveRun({
    kind: "postShop",
    gold: postShopGoldEarned,
    stock: postShopStock.map(pack => pack.kind),
    bought: [...postShopBought],
    choices: postShopChoices,
  });
}

function openPostShop(goldEarned, saved = null) {
  const panel = document.getElementById("post-shop");
  if (!panel) { finishNode(); return; }
  openDeckDrawerPopup(panel, panel, { backdrop: false });
  if (!saved) sfx.play("mystery");
  postShopStock = saved ? saved.stock.map(kind => POST_PACKS.find(pack => pack.kind === kind)) : POST_PACKS.filter(p =>
    p.kind !== "green" || run.layer >= (CONFIG.greenPackFromLayer || 1) || rand(100) < CONFIG.greenPackChance);
  postShopBought = new Set(saved ? saved.bought : []);
  postShopChoices = {};
  if (saved && saved.choices && typeof saved.choices === "object") {
    for (const [kind, list] of Object.entries(saved.choices)) {
      if (Array.isArray(list)) postShopChoices[kind] = list.map(card => ({ ...card }));
    }
  }
  postShopGoldEarned = goldEarned || 0;
  clearPostPackChoice();
  document.getElementById("post-shop-earned").textContent = postShopGoldEarned;
  document.getElementById("post-shop-result").textContent = "挑一個卡包試試手氣（第 2 層起秘術包必定上架）";
  renderPostPacks();
  savePostShopCheckpoint();
}

function postPackText(pack) {
  return (typeof I18N !== "undefined" && I18N.sourceData("packs", pack.kind)) || pack;
}

function showPostPackResult(pack, card, action) {
  const result = document.getElementById("post-shop-result");
  if (result) result.textContent = `${postPackText(pack).name}${action}：${cardPreviewDesc(card)}`;
}

function renderPostPacks() {
  const row = document.getElementById("post-packs");
  if (!row) return;
  row.innerHTML = "";
  const goldEl = document.getElementById("post-shop-gold");
  if (goldEl) goldEl.textContent = run.gold;
  const stock = postShopStock.length ? postShopStock : POST_PACKS;
  stock.forEach(base => {
    const p = { ...postPackText(base), price: abyssShopPrice(base.price) };
    const div = document.createElement("div");
    div.className = "pack " + p.kind + (run.gold < p.price ? " disabled" : "");
    div.innerHTML =
      `<div class="pack-icon"><span class="px-inline-icon" aria-hidden="true">${getPackIconSvg(p.kind || p.icon)}</span></div><div class="pack-name">${p.name}</div>` +
      `<div class="pack-desc">${p.desc}</div>` +
      (p.tag ? `<div class="pack-tag">${p.tag}</div>` : "") +
      `<div class="pack-price">${pxPrice(p.price)}</div>`;
    div.addEventListener("pointerdown", (e) => { e.preventDefault(); buyPostPack(base, div); });
    if (base.kind === "red" || base.kind === "item") {
      div.setAttribute("role", "button");
      div.setAttribute("aria-expanded", "false");
      div.tabIndex = 0;
      div.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        if (!e.repeat) buyPostPack(base, div);
      });
    }
    row.appendChild(div);
  });
}

function buyPostPack(base, trigger) {
  const p = { ...base, price: abyssShopPrice(base.price) };
  if (p.kind === "green" && postShopBought.has("green")) {
    const res = document.getElementById("post-shop-result");
    if (res) res.textContent = "本店秘術卡包限購 1 包，下間店再碰運氣吧";
    return;
  }
  if (p.kind === "red" && postShopBought.has("red")) {
    const res = document.getElementById("post-shop-result");
    if (res) res.textContent = "機關卡包每店限購 1 包，下間店再進貨";
    return;
  }
  if (p.kind === "item" && postShopBought.has("item")) {
    const res = document.getElementById("post-shop-result");
    if (res) res.textContent = "物品卡包每店限購 1 包，下間店再補貨";
    return;
  }
  if (run.gold < p.price) {
    const res = document.getElementById("post-shop-result");
    if (res) res.textContent = `金幣不夠（需要 ${p.price}，持有 ${run.gold}）`;
    return;
  }
  if (p.kind === "red" || p.kind === "item") {
    if (!Array.isArray(postShopChoices[p.kind]) || !postShopChoices[p.kind].length) {
      postShopChoices[p.kind] = shuffle(postShopPool(p.kind)).slice(0, 3);
      savePostShopCheckpoint();
    }
    showPostPackChoice(p, postShopChoices[p.kind], trigger);
    return;
  }
  run.gold -= p.price;
  postShopBought.add(p.kind);
  if (p.kind === "green") postShopStock = postShopStock.filter(q => q.kind !== "green");
  let pool = postShopPool(p.kind);
  if (p.kind === "rainbow" && rand(100) < (CONFIG.rainbowGreenChance || 50)) {
    pool = [
      ...GREEN_MECHS.map(m => ({ type: "mech", mech: m })),
      ...FUSION_RECIPES.map(r => r.out),
    ];
  }
  const tpl = pool[rand(pool.length)];
  const card = makeCard({ ...tpl });
  run.deck.push(card);
  updateHud();
  sfx.play("pickup");
  log(`${postPackText(p).name}開出：「${cardName(card, { source: true })}」`);
  showPostPackResult(p, card, "開出");
  renderPostPacks();
  savePostShopCheckpoint();
  showCardPopup(card, "獲得卡牌", null, "收下");
}

function showPostPackChoice(pack, picks, trigger) {
  clearPostPackChoice();
  const row = document.getElementById("post-packs");
  if (!row) return;
  const choiceEl = document.createElement("div");
  choiceEl.className = "ui-fold-drawer";
  choiceEl.id = "post-pack-choice-drawer";
  choiceEl.__foldTrigger = trigger;
  setUiFoldOpen(choiceEl, false, trigger);
  const clip = document.createElement("div");
  clip.className = "ui-fold-clip";
  const body = document.createElement("div");
  body.className = "post-pack-choice";
  clip.appendChild(body);
  choiceEl.appendChild(clip);
  postPackChoiceEl = choiceEl;
  const label = document.createElement("div");
  label.className = "choice-label";
  label.textContent = `${postPackText(pack).name}進貨了：挑 1 張帶走（${pack.price} 金幣，點卡結帳）`;
  body.appendChild(label);
  picks.forEach((tpl, idx) => {
    const card = makeCard({ ...tpl });
    const wrap = document.createElement("div");
    wrap.innerHTML = cardPreviewHtml(card);
    const el = wrap.firstChild;
    el.setAttribute("data-desc", cardPreviewDesc(card) + " ／ 點擊結帳購買");
    const buy = (e) => {
      e.preventDefault();
      if (run.gold < pack.price) {
        const res = document.getElementById("post-shop-result");
        if (res) res.textContent = `金幣不夠（需要 ${pack.price}，持有 ${run.gold}）`;
        return;
      }
      run.gold -= pack.price;
      postShopBought.add(pack.kind);
      delete postShopChoices[pack.kind];
      postShopStock = postShopStock.filter(q => q.kind !== pack.kind);
      const got = makeCard({ ...tpl });
      run.deck.push(got);
      updateHud();
      sfx.play("pickup");
      log(`${postPackText(pack).name}選購：「${cardName(got, { source: true })}」`);
      showPostPackResult(pack, got, "選購");
      clearPostPackChoice();
      renderPostPacks();
      savePostShopCheckpoint();
      showCardPopup(got, "獲得卡牌", null, "收下");
    };
    el.setAttribute("role", "button");
    el.tabIndex = 0;
    el.addEventListener("pointerdown", buy);
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (!e.repeat) buy(e);
    });
    const stamp = document.createElement("div");
    stamp.className = "ui-fold-stamp";
    stamp.style.setProperty("--tile-idx", String(idx));
    stamp.appendChild(el);
    body.appendChild(stamp);
  });
  row.appendChild(choiceEl);
  if (trigger) trigger.setAttribute("aria-controls", choiceEl.id);
  const expand = () => {
    if (postPackChoiceEl !== choiceEl || choiceEl.isConnected === false) return;
    setUiFoldOpen(choiceEl, true, trigger);
  };
  if (!choiceEl.classList.contains("ui-fold-static") && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      if (postPackChoiceEl !== choiceEl || choiceEl.isConnected === false) return;
      void choiceEl.offsetHeight;
      expand();
    });
  } else {
    expand();
  }
}

function clearPostPackChoice() {
  if (!postPackChoiceEl) return;
  const trigger = postPackChoiceEl.__foldTrigger;
  if (trigger) {
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");
  }
  postPackChoiceEl.remove();
  postPackChoiceEl = null;
}

function closePostShop() {
  const panel = document.getElementById("post-shop");
  clearPostPackChoice();
  postShopChoices = {};
  if (panel) closeDeckDrawerPopup(panel, panel, finishNode);
  else finishNode();
}

/* ============================================================
 * 5. 休息點、鍛造與聖泉
 * ============================================================ */
function openRest() {
  run.restVisits = (run.restVisits || 0) + 1;
  run.restUsed = { heal: false, forge: false, purify: false };
  sfx.play("inn");
  renderRest();
}

function renderRest() {
  const used = run.restUsed || {};
  const anyUsed = !!(used.heal || used.forge || used.purify);
  const apEl = document.getElementById("rest-ap");
  if (apEl) apEl.innerHTML = anyUsed
    ? "營火已熄：本次已擇一執行，按「出發」繼續旅程"
    : "🔥 營火燒得正旺：本次休息只能擇一行動";

  const healDetail = document.getElementById("rest-heal-detail");
  if (healDetail) {
    const base = run.maxAct || CONFIG.playerMaxAct || 50;
    healDetail.textContent = run.act >= base ? "最大行動值 +5" : "回復 " + Math.max(1, Math.round(base * 0.4)) + " 行動值";
  }
  const healBtn = document.getElementById("rest-heal-btn");
  if (healBtn) {
    healBtn.disabled = anyUsed;
    healBtn.onclick = () => restChoose("heal");
  }
  const forgeBtn = document.getElementById("rest-forge-btn");
  if (forgeBtn) {
    forgeBtn.disabled = anyUsed;
    forgeBtn.onclick = () => restChoose("forge");
  }
  const purifyBtn = document.getElementById("rest-purify-btn");
  if (purifyBtn) {
    purifyBtn.disabled = anyUsed || run.deck.length <= CONFIG.minDeckSize;
    purifyBtn.onclick = () => restChoose("purify");
  }
  const dpBtn = document.getElementById("rest-depart-btn");
  if (dpBtn) dpBtn.onclick = () => finishNode();
  if (typeof renderLampTradeOffer === "function") renderLampTradeOffer("rest");
  const restScreen = document.getElementById("screen-rest");
  if (restScreen && restScreen.classList && !restScreen.classList.contains("active")) showScreen("rest");
  else activateScreen("rest");
}

function restChoose(kind) {
  const used = run.restUsed || (run.restUsed = {});
  if (used.heal || used.forge || used.purify) return;
  if (kind === "purify" && run.deck.length <= CONFIG.minDeckSize) return;
  if (kind === "heal") {
    const base = run.maxAct || CONFIG.playerMaxAct || 50;
    if (run.act >= base) {
      run.maxAct = base + 5;
      log(`🔥 營火休整：行動值已滿，最大行動值 +5（${base} → ${run.maxAct}）`);
    } else {
      const gain = Math.max(1, Math.round(base * 0.4));
      run.act += gain;
      flashHpGreen();
      log(`🔥 營火休整：回復 ${gain} 行動值（目前 ${run.act}）`);
    }
    updateHud();
    used.heal = true;
    renderRest();
  } else if (kind === "forge") {
    used.forge = true;
    openDeckScreen("rest");
  } else if (kind === "purify") {
    used.purify = true;
    openDeckScreen("rest-remove");
  }
}

function openForgeNode() {
  if (typeof saveActiveRun === "function") saveActiveRun({ kind: "forge" });
  openDeckScreen("forge");
}

function shrineOfferPreview(power) {
  const p = Math.max(1, Math.min(5, Math.floor(Number(power) || 1)));
  return {
    power: p,
    healing: 4 + p * 5,
    shield: 2 + p * 2,
    retainedFusions: Math.min(2, Math.ceil(p / 2)),
    fusionJump: p,
    weaken: Math.min(0.25, p * 0.04),
    backlashChance: 12 + p * 9,
    trialDamage: 4 + p * 2,
    trialReward: 10 + p * 5,
  };
}

function applyShrineOffering(power) {
  const offer = shrineOfferPreview(power);
  const pending = run.shrineNextBattle || (run.shrineNextBattle = createShrinePending());
  const backlash = Math.random() * 100 < offer.backlashChance;
  run.act += offer.healing;
  pending.shield += offer.shield;
  pending.retainedFusions = Math.min(4, pending.retainedFusions + offer.retainedFusions);
  pending.fusionJump = Math.min(10, pending.fusionJump + offer.fusionJump);
  pending.weaken = Math.min(CONFIG.shrineMaxWeaken, pending.weaken + offer.weaken);
  if (backlash) {
    pending.trialDamage = Math.min(30, pending.trialDamage + offer.trialDamage);
    pending.trialReward += offer.trialReward;
  }
  flashHpGreen();
  updateHud();
  return { ...offer, backlash };
}

function commitShrineOffering(mode, options) {
  const opts = options || {};
  let power = 0, goldSpent = 0, removed = [];
  if (mode === "gold") {
    if (opts.tier === "10" && run.gold >= 10) { goldSpent = 10; power = 1; }
    else if (opts.tier === "25" && run.gold >= 25) { goldSpent = 25; power = 2; }
    else if (opts.tier === "all" && run.gold >= 1) {
      goldSpent = run.gold;
      power = Math.max(1, Math.min(5, Math.ceil(goldSpent / 20)));
    } else {
      return { ok: false, message: "金幣不足，無法完成這項供奉。" };
    }
  } else if (mode === "deck") {
    const indices = Array.isArray(opts.indices) ? opts.indices : [];
    const unique = Array.from(new Set(indices));
    const minDeck = CONFIG.minDeckSize || 0;
    if (unique.length < 1 || unique.length > 3 ||
        unique.some(i => !Number.isInteger(i) || i < 0 || i >= run.deck.length) ||
        run.deck.length - unique.length < minDeck) {
      return { ok: false, message: `請選 1～3 張牌，且牌組至少保留 ${minDeck} 張。` };
    }
    power = unique.length;
    removed = unique.map(i => run.deck[i]);
    unique.sort((a, b) => b - a).forEach(i => run.deck.splice(i, 1));
  } else {
    return { ok: false, message: "無效的供奉方式。" };
  }
  if (goldSpent) run.gold -= goldSpent;
  const outcome = applyShrineOffering(power);
  updateHud();
  return { ok: true, mode, power, goldSpent, removed, outcome };
}

function _buildShrineModalDom(maxSacrifice) {
  const overlay = document.createElement("div");
  overlay.id = "shrine-offer";
  overlay.className = "shrine-offer-overlay shrine-page";
  overlay.setAttribute("role", "region");
  overlay.setAttribute("aria-label", "聖泉雙路線獻祭");

  // 獨立頁面頂部狀態列（與休息點／鍛造爐一致的關卡資訊）
  const statusBar = document.createElement("div");
  statusBar.className = "shrine-page-status";
  statusBar.innerHTML = `${pxInlineIcon("ui_fountain")}` +
    `<span>樓層 ${(run.layer || 0) + 1}</span>` +
    `<span>AP ${run.act ?? 0} / ${run.maxAct || CONFIG.playerMaxAct || 50}</span>` +
    `<span>金幣 ${run.gold || 0} G</span>` +
    `<span>牌組 ${run.deck.length} 張</span>`;
  overlay.appendChild(statusBar);

  const panel = document.createElement("div");
  panel.className = "shrine-offer-panel";
  const title = document.createElement("h2");
  title.id = "shrine-offer-title";
  title.className = "shrine-offer-title";
  title.innerHTML = `${pxInlineIcon("ui_fountain")} 聖泉雙路線獻祭`;
  panel.appendChild(title);

  const modes = document.createElement("div");
  modes.className = "shrine-mode-switch";
  const goldMode = document.createElement("button");
  goldMode.textContent = "投擲 GOLD";
  const deckMode = document.createElement("button");
  deckMode.textContent = "獻祭 DECK";
  deckMode.disabled = maxSacrifice < 1;
  modes.appendChild(goldMode);
  modes.appendChild(deckMode);
  panel.appendChild(modes);

  const options = document.createElement("div");
  options.className = "shrine-offer-options";
  const preview = document.createElement("p");
  preview.className = "shrine-offer-preview";
  const status = document.createElement("p");
  status.className = "shrine-offer-status";
  panel.appendChild(options);
  panel.appendChild(preview);
  panel.appendChild(status);

  const actions = document.createElement("div");
  actions.className = "shrine-offer-actions";
  const commit = document.createElement("button");
  commit.className = "shrine-commit";
  const leave = document.createElement("button");
  leave.className = "shrine-leave";
  leave.textContent = "離開，不獻祭";
  actions.appendChild(commit);
  actions.appendChild(leave);
  panel.appendChild(actions);
  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  openDeckDrawerPopup(overlay, panel);
  return { overlay, panel, modes, goldMode, deckMode, options, preview, status, commit, leave };
}

function openShrineNode() {
  if (typeof sfx !== "undefined" && sfx.setAmbience) sfx.setAmbience("creek");
  const old = document.getElementById("shrine-offer");
  if (old) discardDeckDrawerPopup(old);
  const maxSacrifice = Math.min(3, Math.max(0, run.deck.length - (CONFIG.minDeckSize || 0)));
  let mode = run.gold > 0 || maxSacrifice === 0 ? "gold" : "deck";
  let goldTier = run.gold >= 25 ? "25" : (run.gold >= 10 ? "10" : "all");
  const selected = new Set();
  let committed = false;
  const ui = _buildShrineModalDom(maxSacrifice);

  const renderOffer = () => {
    ui.options.innerHTML = "";
    ui.options.className = "shrine-offer-options" + (mode === "deck" ? " deck" : "");
    ui.goldMode.className = mode === "gold" ? "selected" : "";
    ui.goldMode.disabled = run.gold < 1;
    ui.deckMode.className = mode === "deck" ? "selected" : "";
    if (mode === "gold") {
      [
        { tier: "10", text: "10 GOLD", amount: 10 },
        { tier: "25", text: "25 GOLD", amount: 25 },
        { tier: "all", text: `全押 ${run.gold} GOLD`, amount: run.gold },
      ].forEach(item => {
        const button = document.createElement("button");
        button.textContent = item.text;
        button.className = goldTier === item.tier ? "selected" : "";
        button.disabled = run.gold < item.amount || item.amount < 1;
        button.onclick = () => { goldTier = item.tier; renderOffer(); };
        ui.options.appendChild(button);
      });
    } else {
      run.deck.forEach((card, index) => {
        const button = document.createElement("button");
        const selectedCard = selected.has(index);
        button.className = "shrine-card-choice" + (selectedCard ? " selected" : "");
        button.setAttribute("aria-pressed", selectedCard ? "true" : "false");
        button.textContent = `${index + 1}. ${cardName(card, { source: true })}`;
        button.setAttribute("data-desc", cardPreviewDesc(card));
        button.onclick = () => {
          if (selected.has(index)) selected.delete(index);
          else if (selected.size < maxSacrifice) selected.add(index);
          ui.status.textContent = selected.size >= maxSacrifice ? `最多獻祭 ${maxSacrifice} 張牌。` : "";
          renderOffer();
        };
        ui.options.appendChild(button);
      });
    }
    const power = mode === "gold"
      ? (goldTier === "10" ? 1 : goldTier === "25" ? 2 : Math.max(1, Math.min(5, Math.ceil(run.gold / 20))))
      : selected.size;
    const stats = shrineOfferPreview(power);
    ui.preview.textContent =
      `供奉強度 ${stats.power}｜即時回復 +${stats.healing} 行動值\n` +
      `下戰護盾 +${stats.shield}；前 ${stats.retainedFusions} 次融合保留材料；` +
      `首次數字融合產物 +${stats.fusionJump} 點；敵人 HP／攻擊 -${Math.round(stats.weaken * 100)}%\n` +
      `雙面反噬機率 ${stats.backlashChance}%：若觸發，開局先受 ${stats.trialDamage} 點，戰勝獲得 ${stats.trialReward} 金幣。`;
    ui.commit.textContent = "供奉並啟程";
    ui.commit.disabled = mode === "gold"
      ? run.gold < (goldTier === "10" ? 10 : goldTier === "25" ? 25 : 1)
      : selected.size < 1 || selected.size > maxSacrifice;
  };

  const setMode = next => {
    if (next === "deck" && maxSacrifice < 1) return;
    mode = next;
    ui.status.textContent = "";
    renderOffer();
  };
  ui.goldMode.onclick = () => setMode("gold");
  ui.deckMode.onclick = () => setMode("deck");
  ui.leave.onclick = () => closeDeckDrawerPopup(ui.overlay, ui.panel, finishNode, { remove: true });
  ui.commit.onclick = () => {
    if (committed) {
      closeDeckDrawerPopup(ui.overlay, ui.panel, finishNode, { remove: true });
      return;
    }
    const result = mode === "gold"
      ? commitShrineOffering("gold", { tier: goldTier })
      : commitShrineOffering("deck", { indices: Array.from(selected) });
    if (!result.ok) { ui.status.textContent = result.message; return; }
    committed = true;
    const stats = result.outcome;
    ui.status.textContent = [
      `即時回復 ${stats.healing} 行動值`,
      `下戰開局護盾 +${stats.shield}、前 ${stats.retainedFusions} 次融合保留材料`,
      `首次數字融合產物 +${stats.fusionJump} 點；下戰敵人 HP／攻擊 -${Math.round(stats.weaken * 100)}%`,
      stats.backlash
        ? `反噬觸發：開局先受 ${stats.trialDamage} 點，戰勝獲得 ${stats.trialReward} 金幣`
        : `反噬機率 ${stats.backlashChance}%：本次未觸發`,
    ].join("\n");
    ui.options.innerHTML = "";
    ui.modes.style.display = "none";
    ui.preview.textContent = result.mode === "gold"
      ? `已投入 ${result.goldSpent} GOLD。`
      : `已獻祭 ${result.removed.length} 張牌，永久移出牌組。`;
    ui.commit.textContent = "前往下一段";
    ui.leave.style.display = "none";
  };
  renderOffer();
}

/* ============================================================
 * 6. 牌組操作畫面（升級／刪牌／熔合預覽／配方一覽）
 * ============================================================ */
let deckPickIndex = -1;
let deckBusy = false;
let mergePreviewEl = null;
let mergeHoverEl = null;
let recipeModalEl = null;

function isRemoveMode(mode) { return typeof mode === "string" && mode.indexOf("remove") >= 0; }
function isMergeMode(mode) { return typeof mode === "string" && mode.indexOf("merge") >= 0; }

function deckMsg(text) {
  const m = document.getElementById("deck-msg");
  if (m) {
    delete m.__zh;
    m.textContent = text || "";
    if (typeof I18N !== "undefined" && I18N.active()) I18N.apply(m);
  }
}

function deckCardEl(i) {
  const list = document.getElementById("deck-list");
  const wrap = list && list.children ? list.children[i] : null;
  return wrap && wrap.firstChild ? wrap.firstChild : null;
}

function forgeEffectValues(card) {
  const lv = card.level || 0;
  if (card.type === "number" && Number.isFinite(card.min) && Number.isFinite(card.max)) {
    return { "擲骰點數": card.min === card.max ? String(card.min) : card.min + "–" + card.max };
  }
  if (card.type === "mech") {
    const p = mechParams(card);
    const format = (n, prefix = "+", suffix = "") => Number.isFinite(n)
      ? prefix + Number(n.toFixed(2)) + suffix : "";
    return {
      "數字加值": format(p.add),
      "倍率": format(p.mult, "×"),
      "額外加值": format(p.plus),
      "回復比例": format(p.healRate * 100, "", "%"),
      "護盾比例": format(p.shieldRate * 100, "", "%"),
      "回復行動值": format(p.healFlat),
      "每張加值": format(p.perCard),
      "固定追加": format(p.flat),
      "直行每張": format(p.colPer),
      "單張倍率": format(p.singleMult, "×"),
      "滿列倍率": format(p.rowFillMult, "×"),
    };
  }
  // 消耗品未進入戰鬥，只顯示等級影響的基礎數值，不計回合加成。
  switch (card.func) {
    case "heal": return { "基礎回復": String(15 + 8 * lv) };
    case "pierce": return { "傷害倍率": "×" + (Math.round((1.5 + 0.2 * lv) * 10) / 10) };
    case "reroll": return { "額外抽牌": String(Math.min(3, 1 + lv)) };
    case "warp": return { "全場數字": "+" + 2 * lv };
    case "alchemy": return { "金幣倍率": "×" + (4 + lv) };
    default: return {};
  }
}

function renderForgePreview(card) {
  const panel = document.getElementById("forge-preview");
  if (!panel) return;
  panel.hidden = !card;
  if (!card) return;
  const upgraded = { ...card };
  upgradeCard(upgraded);
  panel.querySelector(".forge-preview-name").textContent = cardPreviewName(card);
  panel.querySelector(".forge-stat-before").textContent = "★" + (card.level || 0);
  panel.querySelector(".forge-stat-after").textContent = "★" + (upgraded.level || 0);
  const versions = [card, upgraded];
  const values = versions.map(forgeEffectValues);
  const changed = Object.keys(values[1]).filter(label => values[1][label] && values[0][label] !== values[1][label]);
  const rules = versions.map(version => [...new Set(cardPreviewDesc(version).split(" ／ ")
    .slice(version.type === "curse" ? 0 : 1).map(rule => rule.trim()).filter(Boolean))]);
  panel.querySelectorAll(".forge-preview-step").forEach((step, i) => {
    // 共用說明只留在目前效果；升級後只列出新規則與變動數值。
    const lines = i ? rules[1].filter(rule => !rules[0].includes(rule)) : rules[0];
    if (i && !lines.length && !changed.length) lines.push("效果不變");
    const desc = step.querySelector(".forge-effect-desc");
    desc.textContent = "";
    lines.forEach((rule, index) => {
      if (index) desc.append(" / ");
      const text = document.createElement("span");
      text.textContent = rule;
      desc.appendChild(text);
    });
    const details = step.querySelector(".forge-effect-values");
    details.textContent = "";
    const labels = i || changed.length ? changed : Object.keys(values[0]).filter(label => values[0][label]);
    labels.forEach(label => {
      if (!values[i][label]) return;
      const item = document.createElement("span");
      item.textContent = label + " ";
      const number = document.createElement(i ? "mark" : "b");
      number.textContent = values[i][label];
      item.appendChild(number);
      details.appendChild(item);
    });
  });
  if (typeof I18N !== "undefined") I18N.apply(panel);
}

function usesUpgradePreview(mode) {
  return mode === "forge" || mode === "rest" || mode === "reward";
}

function openDeckScreen(mode) {
  run.deckScreenMode = mode;
  deckPickIndex = -1;
  deckBusy = false;
  // 休息節點的「升級一張卡」直接複用鍛造爐的版面（is-forge）與升級前後預覽
  const isForge = mode === "forge" || mode === "rest";
  const withPreview = usesUpgradePreview(mode);
  const screen = document.getElementById("screen-deck");
  screen.classList.toggle("is-forge", isForge);
  screen.classList.toggle("is-upgrade-preview", withPreview);
  document.getElementById("deck-cancel-btn").textContent = mode === "forge" ? "離開" : "取消";
  const forgeConfirm = document.getElementById("forge-confirm");
  if (forgeConfirm) forgeConfirm.textContent = "";
  renderForgePreview(withPreview ? run.deck[0] : null);
  const title = document.getElementById("deck-title");
  if (isRemoveMode(mode)) title.textContent = "選擇要刪除的卡";
  else if (isMergeMode(mode)) title.textContent = "選擇要熔合的兩張卡";
  else if (mode === "forge") title.textContent = "鍛造爐：免費升級一張卡";
  else if (mode === "rest") title.textContent = "營火升級：免費升級一張卡";
  else title.textContent = "選擇要升級的卡";
  if (mode === "lamp-trade-remove")
    deckMsg("選 1 張非核心牌：點第一次選取，再點同一張確認交給燈燈");
  else if (isRemoveMode(mode)) deckMsg("點第一次選取（紅框），再點同一張確認刪除");
  else if (isMergeMode(mode)) deckMsg("先點第一張＝主材料（金框），再點第二張＝副材料；點第二張後可先預覽產物");
  else deckMsg("");
  if (isMergeMode(mode)) ensureRecipeButton();
  else hideRecipeButton();
  renderDeckList();
  showScreen("deck");
}

function renderDeckList() {
  const mode = run.deckScreenMode || "";
  const list = document.getElementById("deck-list");
  list.innerHTML = "";
  const lockNumbers = isRemoveMode(mode) &&
    run.deck.filter(c => c && c.type === "number").length <= (CONFIG.minNumberCards || 3);
  run.deck.forEach((card, i) => {
    const div = document.createElement("div");
    div.innerHTML = cardPreviewHtml(card);
    const el = div.firstChild;
    let desc = cardPreviewDesc(card);
    const coreLocked = lockNumbers && card.type === "number";
    if (isRemoveMode(mode)) {
      desc += coreLocked ? " ／ 🛡 核心底牌（不可移除：數字牌已達保底數量）"
        : deckPickIndex === i ? " ／ 再點一次確認刪除！" : " ／ 點擊選取要刪除的卡";
    } else if (isMergeMode(mode)) {
      desc += deckPickIndex === i ? " ／ 已選為主材料，再點一張當副材料" : " ／ 點擊選為熔合材料";
    } else {
      desc += " ／ 點擊升級";
    }
    el.setAttribute("data-desc", desc);
    if (coreLocked && el.classList) el.classList.add("core-locked");
    if (isRemoveMode(mode) && deckPickIndex === i && el.classList) el.classList.add("remove-pick");
    if (isMergeMode(mode) && deckPickIndex === i && el.classList) el.classList.add("merge-pick");
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); deckCardClick(i); });
    if (isMergeMode(mode)) {
      el.addEventListener("mouseenter", () => showMergeHoverPreview(i));
      el.addEventListener("mouseleave", hideMergeHoverPreview);
    }
    list.appendChild(div);
  });
}

function isCoreLockedCard(i) {
  const mode = run.deckScreenMode || "";
  if (!isRemoveMode(mode)) return false;
  const card = run.deck[i];
  if (!card || card.type !== "number") return false;
  return run.deck.filter(c => c && c.type === "number").length <= (CONFIG.minNumberCards || 3);
}

function deckCardClick(i) {
  if (deckBusy) return;
  const mode = run.deckScreenMode || "";
  if (!mode) return;
  if (mode === "shop-star") {
    showConfirm(`確定把「${cardPreviewName(run.deck[i])}」直升 ★+2？（一次跳兩級）`,
      () => starUpgradeDeckCard(i), "確定直升");
    return;
  }
  if (!isRemoveMode(mode) && !isMergeMode(mode)) {
    const withPreview = usesUpgradePreview(mode);
    const host = withPreview ? document.getElementById("forge-confirm") : null;
    if (withPreview) {
      document.querySelector("#deck-list .forge-pick")?.classList.remove("forge-pick");
      deckCardEl(i)?.classList.add("forge-pick");
      renderForgePreview(run.deck[i]);
    }
    showConfirm(`確定升級「${cardPreviewName(run.deck[i])}」？`, () => upgradeDeckCard(i), "確定升級", host);
    return;
  }
  if (isRemoveMode(mode)) {
    if (isCoreLockedCard(i)) {
      deckMsg(`🛡「${cardPreviewName(run.deck[i])}」是核心底牌：牌組數字牌僅剩 ${run.deck.filter(c => c && c.type === "number").length} 張（保底 ${CONFIG.minNumberCards || 3} 張），不可移除`);
      const el = deckCardEl(i);
      if (el) errorShake(el);
      return;
    }
    if (deckPickIndex === i) removeDeckCard(i);
    else {
      deckPickIndex = i;
      deckMsg(`已選取「${cardPreviewName(run.deck[i])}」——再點一次確認刪除`);
      renderDeckList();
    }
    return;
  }
  if (deckPickIndex < 0 || deckPickIndex === i) {
    deckPickIndex = (deckPickIndex === i) ? -1 : i;
    deckMsg(deckPickIndex === i
      ? `已選主材料「${cardPreviewName(run.deck[i])}」——順序會影響產物，再點一張當副材料`
      : "");
    renderDeckList();
    return;
  }
  const a = deckPickIndex, b = i;
  const res = findMerge(run.deck[a], run.deck[b]);
  if (!res.ok) {
    deckMsg(`「${cardName(run.deck[a], { source: true })}」與「${cardName(run.deck[b], { source: true })}」無法熔合：${res.reason || "需配方材料或同種卡"}`);
    deckPickIndex = i;
    renderDeckList();
    const el = deckCardEl(i);
    if (el) errorShake(el);
    return;
  }
  showMergePreview(a, b, res);
}

function finishDeckAction(mode) {
  deckPickIndex = -1;
  deckBusy = false;
  if (mode === "lamp-trade-remove") {
    if (typeof finishLampTrade === "function") finishLampTrade();
  } else if (typeof mode === "string" && mode.indexOf("shop-") === 0) {
    if (typeof run.pendingShopItem === "number") {
      const bought = shopStock[run.pendingShopItem];
      if (bought && mode !== "shop-star" && mode !== "shop-remove") bought.sold = true;
      if (bought && mode === "shop-remove") refreshShopRemovePrice();
      if (bought && isShopUpgradeService(bought.kind) && typeof metaTechHas === "function" && metaTechHas("econ-b")) {
        run.techShopLayer = shopLayerKey();
        for (const item of shopStock) if (isShopUpgradeService(item.kind) && !item.sold) item.price = shopUpgradePrice(item.kind);
      }
    }
    run.pendingShopItem = null;
    delete run.pendingShopPaidPrice;
    openShopRefresh();
  } else if (mode === "cycle") {
    nextCycle();
  } else if (typeof mode === "string" && mode.indexOf("rest") === 0) {
    if (mode === "rest-remove") {
      run.gold += 10;
      log("✨ 營火淨化：獲得 10 金幣");
    }
    updateHud();
    renderRest();
  } else {
    finishNode();
  }
}

function removeDeckCard(i) {
  const card = run.deck[i];
  if (!card) return;
  if (isCoreLockedCard(i)) {
    deckMsg(`🛡「${cardName(card, { source: true })}」是核心底牌：牌組數字牌已達保底 ${CONFIG.minNumberCards || 3} 張，不可移除`);
    return;
  }
  deckBusy = true;
  const el = deckCardEl(i);
  if (el && el.classList) el.classList.add("burn-out");
  run.deck.splice(i, 1);
  log(`🗑️ 刪除了一張卡：${cardName(card)}（牌組剩 ${run.deck.length} 張）`);
  updateHud();
  const mode = run.deckScreenMode;
  run.deckScreenMode = null;
  deckPickIndex = -1;
  setTimeout(() => {
    showCardPopup(card, "失去卡牌", () => finishDeckAction(mode), "確定");
  }, 380);
}

function mergeDeckCards(a, b, merged) {
  deckBusy = true;
  const hi = Math.max(a, b), lo = Math.min(a, b);
  const elA = deckCardEl(lo), elB = deckCardEl(hi);
  run.deck.splice(hi, 1);
  run.deck.splice(lo, 1);
  run.deck.push(merged);
  log(`🔗 熔合成功：${cardName(merged)}（牌組剩 ${run.deck.length} 張）`);
  relicsOnFusionSuccess();
  updateHud();
  if (elA && elA.classList) elA.classList.add("merge-flash");
  if (elB && elB.classList) elB.classList.add("merge-flash");
  const list = document.getElementById("deck-list");
  if (list) fxMergeBurst(list);
  deckMsg(`熔合成功：${cardName(merged, { source: true })}`);
  const mode = run.deckScreenMode;
  run.deckScreenMode = null;
  deckPickIndex = -1;
  setTimeout(() => finishDeckAction(mode), 560);
}

function upgradeDeckCard(i) {
  const card = run.deck[i];
  if (!card) return;
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("forge");
  upgradeCard(card);
  log(`⬆️ 升級了 ${cardName(card)}（★${card.level}）`);
  const mode = run.deckScreenMode;
  run.deckScreenMode = null;
  updateHud();
  finishDeckAction(mode);
}

function starUpgradeDeckCard(i) {
  const card = run.deck[i];
  if (!card) return;
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("forge");
  upgradeCard(card);
  upgradeCard(card);
  log(`🌟 直升了 ${cardName(card)}（★${card.level}）`);
  const mode = run.deckScreenMode;
  run.deckScreenMode = null;
  updateHud();
  finishDeckAction(mode);
}

function mergeCostText(cost) {
  if (!cost) return "";
  const parts = [];
  if (cost.gold) parts.push(cost.gold + " 金幣");
  if (cost.act) parts.push(cost.act + " 行動值");
  return parts.length ? `（消耗 ${parts.join("＋")}）` : "";
}

function hideMergeHoverPreview() {
  if (mergeHoverEl && mergeHoverEl.remove) mergeHoverEl.remove();
  mergeHoverEl = null;
}

function showMergeHoverPreview(i) {
  hideMergeHoverPreview();
  if (deckBusy || !isMergeMode(run.deckScreenMode || "")) return;
  if (deckPickIndex < 0 || deckPickIndex === i) return;
  const res = findMerge(run.deck[deckPickIndex], run.deck[i]);
  if (!res.ok || (res.kind !== "recipe" && res.kind !== "upgrade")) return;
  showMergePreview(deckPickIndex, i, res, { hover: true });
}

function _buildMergePreviewRow(cardA, cardB, productCard) {
  const row = document.createElement("div");
  row.className = "mp-row";
  const mkCard = card => {
    const box = document.createElement("div");
    box.innerHTML = cardPreviewHtml(card);
    box.firstChild.setAttribute("data-desc", cardPreviewDesc(card));
    return box;
  };
  const mkSlot = (card, tag) => {
    const slot = document.createElement("div");
    slot.className = "mp-slot";
    const tagEl = document.createElement("div");
    tagEl.className = "mp-tag" + (tag === "主材料" ? " main" : "");
    tagEl.textContent = tag;
    slot.appendChild(tagEl);
    slot.appendChild(mkCard(card));
    return slot;
  };
  row.appendChild(mkSlot(cardA, "主材料"));
  const plus = document.createElement("div");
  plus.className = "mp-op";
  plus.textContent = "＋";
  row.appendChild(plus);
  row.appendChild(mkSlot(cardB, "副材料"));
  const arrow = document.createElement("div");
  arrow.className = "mp-op";
  arrow.textContent = "→";
  row.appendChild(arrow);
  const out = mkCard(productCard);
  out.className = "mp-out";
  row.appendChild(out);
  return row;
}

function showMergePreview(a, b, res, opts) {
  const hover = !!(opts && opts.hover);
  hideMergeHoverPreview();
  if (mergePreviewEl) discardDeckDrawerPopup(mergePreviewEl);
  mergePreviewEl = null;
  const cardA = run.deck[a], cardB = run.deck[b];
  const rev = findMerge(cardB, cardA);
  const canSwap = rev.ok && (rev.kind === "recipe" || rev.kind === "upgrade") &&
    cardName(rev.card) !== cardName(res.card);
  const cost = res.cost || {};
  const affordable = (!cost.gold || run.gold >= cost.gold) && (!cost.act || run.act > cost.act);

  const panel = document.createElement("div");
  panel.id = hover ? "merge-hover-preview" : "merge-preview";
  panel.className = "merge-preview";
  const title = document.createElement("p");
  title.className = "mp-title";
  title.textContent = hover
    ? "即時預覽（點擊副材料以確認熔合）"
    : "熔合預覽（左＝主材料，順序決定產物）";
  panel.appendChild(title);
  panel.appendChild(_buildMergePreviewRow(cardA, cardB, res.card));

  const note = document.createElement("p");
  note.className = "mp-note";
  note.textContent = [
    res.kind === "generic" ? "通用融合：留下較強的一張。" : "",
    mergeCostText(res.cost),
    !affordable ? "（代價不足，無法確認）" : "",
    canSwap ? "⇄ 順序敏感：交換順序會合出不同的卡！" : "",
  ].filter(Boolean).join(" ／ ");
  panel.appendChild(note);

  if (!hover) {
    const btns = document.createElement("div");
    btns.className = "mp-btns";
    if (canSwap) {
      const swap = document.createElement("button");
      swap.id = "merge-swap-btn";
      swap.textContent = "↻ 交換順序";
      swap.onclick = () => closeDeckDrawerPopup(panel, panel, () => showMergePreview(b, a, rev), { remove: true });
      btns.appendChild(swap);
    }
    const okBtn = document.createElement("button");
    okBtn.id = "merge-ok-btn";
    okBtn.textContent = "確定熔合";
    okBtn.disabled = !affordable;
    okBtn.onclick = () => {
      if (!affordable) return;
      closeDeckDrawerPopup(panel, panel, () => commitMerge(a, b, res), { remove: true });
    };
    btns.appendChild(okBtn);
    const noBtn = document.createElement("button");
    noBtn.textContent = "取消";
    noBtn.onclick = () => closeDeckDrawerPopup(panel, panel, null, { remove: true });
    btns.appendChild(noBtn);
    panel.appendChild(btns);
  }
  document.body.appendChild(panel);
  if (hover) mergeHoverEl = panel;
  else {
    mergePreviewEl = panel;
    openDeckDrawerPopup(panel, panel, { backdrop: false });
  }
}

function commitMerge(a, b, res) {
  const cost = res.cost || {};
  if (cost.gold) run.gold -= cost.gold;
  if (cost.act) run.act = Math.max(1, run.act - cost.act);
  if (cost.gold || cost.act) updateHud();
  mergeDeckCards(a, b, res.card);
}

function materialLabel(m) {
  if (!m) return "?";
  if (m.type === "number") {
    if (m.dice) return cardTextData("dice", m.dice, DICE_TRAITS[m.dice], true)?.name || "特殊骰";
    if (m.basic) return `任意純骰（下限≥${m.minAtLeast || 0}）`;
    return `骰子 ${m.min}~${m.max}`;
  }
  if (m.type === "mech") return cardTextData("cards", m.mech, MECHANISMS[m.mech], true)?.name || "?";
  if (m.type === "func") return cardTextData("funcs", m.func, FUNC_CARDS[m.func], true)?.name || "?";
  return "?";
}

function recipeOrderSensitive(r) {
  const outName = cardName(makeCard({ ...r.out }));
  for (const r2 of FUSION_RECIPES) {
    if (r2 === r) continue;
    if (materialLabel(r2.a) === materialLabel(r.b) && materialLabel(r2.b) === materialLabel(r.a)) {
      if (cardName(makeCard({ ...r2.out })) !== outName) return true;
    }
  }
  return false;
}

function recipeIsGreen(r) {
  return !!(r && r.out && r.out.type === "mech" &&
    typeof GREEN_MECHS !== "undefined" && GREEN_MECHS.includes(r.out.mech));
}

function ensureRecipeButton() {
  let btn = document.getElementById("recipe-btn");
  if (!btn || !btn.appendChild) {
    btn = document.createElement("button");
    btn.id = "recipe-btn";
    btn.className = "recipe-btn";
    const host = document.getElementById("deck-msg");
    if (host && host.parent) host.parent.appendChild(btn);
    else if (document.body && document.body.appendChild) document.body.appendChild(btn);
  }
  btn.innerHTML = `${pxInlineIcon("ui_grimoire")} 配方一覽`;
  if (btn.classList) btn.classList.remove("hidden");
  btn.onclick = showRecipeList;
  return btn;
}

function hideRecipeButton() {
  const btn = document.getElementById("recipe-btn");
  if (btn && btn.classList) btn.classList.add("hidden");
}

function showRecipeList() {
  if (recipeModalEl) discardDeckDrawerPopup(recipeModalEl);
  recipeModalEl = null;
  const modal = document.createElement("div");
  modal.id = "recipe-modal";
  modal.className = "recipe-modal";
  const box = document.createElement("div");
  box.className = "rm-box";
  const title = document.createElement("p");
  title.className = "rm-title";
  title.textContent = "融合配方一覽（含 0 星：a+b+1／皆非 0 星：a+b）";
  box.appendChild(title);
  const list = document.createElement("div");
  list.className = "rm-list";
  const greenCount = FUSION_RECIPES.filter(recipeIsGreen).length;
  if (greenCount > 0) {
    const legend = document.createElement("p");
    legend.className = "rm-legend";
    legend.innerHTML = `${pxInlineIcon("verdant")} 綠框＝秘術卡（綠色特殊卡）配方，共 ${greenCount} 組`;
    box.appendChild(legend);
  }
  const ordered = FUSION_RECIPES.slice()
    .sort((a, b) => (recipeIsGreen(a) ? 1 : 0) - (recipeIsGreen(b) ? 1 : 0));
  ordered.forEach(r => {
    const line = document.createElement("div");
    const sens = recipeOrderSensitive(r);
    const green = recipeIsGreen(r);
    line.className = "rm-line" + (green ? " green" : "") + (sens ? " order-sensitive" : "");
    line.innerHTML = (green ? `${pxInlineIcon("verdant")} ` : "") +
      `<span>${materialLabel(r.a)}</span> ＋ <span>${materialLabel(r.b)}</span> → <span>${cardName(r.out, { source: true })}</span>` +
      (r.cost ? `<span>${mergeCostText(r.cost)}</span>` : "") +
      (sens ? "　⇄ <span>順序敏感</span>" : "");
    list.appendChild(line);
  });
  box.appendChild(list);
  const close = document.createElement("button");
  close.textContent = "關閉";
  close.onclick = () => {
    closeDeckDrawerPopup(modal, box, () => {
      if (recipeModalEl === modal) recipeModalEl = null;
    }, { remove: true });
  };
  box.appendChild(close);
  modal.appendChild(box);
  document.body.appendChild(modal);
  recipeModalEl = modal;
  openDeckDrawerPopup(modal, box);
}

/* ============================================================
 * 7. 卡牌與聖物獎勵彈窗
 * ============================================================ */
function showCardPopup(cards, title, onClose, btnText) {
  const modal = document.getElementById("card-popup");
  if (!modal) { if (typeof onClose === "function") onClose(); return; }
  const list = Array.isArray(cards) ? cards : [cards];
  document.getElementById("card-popup-title").textContent = title || "";
  const host = document.getElementById("card-popup-cards");
  const desc = document.getElementById("card-popup-desc");
  host.innerHTML = "";
  desc.textContent = "";
  list.forEach((card, i) => {
    const div = document.createElement("div");
    div.innerHTML = cardPreviewHtml(card);
    host.appendChild(div.firstChild);
    if (i) desc.appendChild(document.createElement("br"));
    const text = document.createElement("span");
    text.textContent = cardPreviewDesc(card);
    desc.appendChild(text);
  });
  const btn = document.getElementById("card-popup-btn");
  btn.textContent = btnText || "收下";
  btn.onclick = () => {
    closeDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"), onClose);
  };
  openDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"));
}

function showRelicChoice(ids, onDone) {
  const modal = document.getElementById("relic-popup");
  if (!modal) { if (typeof onDone === "function") onDone(); return; }
  const list = document.getElementById("relic-popup-cards");
  if (list) list.innerHTML = "";
  const sub = document.getElementById("relic-popup-sub");
  if (sub) {
    const owned = typeof getRunRelics === "function" ? getRunRelics().length : 0;
    const cap = typeof MAX_RELICS !== "undefined" ? MAX_RELICS : 5;
    const countText = (ids || []).length >= 3
      ? "先點選 1 個聖物，再按下方確認（也可跳過）"
      : `可用聖物剩 ${(ids || []).length} 個——點選後按下方確認（也可跳過）`;
    sub.textContent = `已裝備聖物 ${owned}/${cap} · ${countText}`;
  }
  let selectedId = null;
  const confirmBtn = document.getElementById("relic-popup-confirm");
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.onclick = () => {
      if (selectedId) pickRelicChoice(selectedId, onDone);
    };
  }
  const selectRelicCard = (id, targetEl) => {
    selectedId = id;
    if (list && list.children) {
      Array.prototype.forEach.call(list.children, el => {
        const active = el === targetEl;
        if (el.classList) el.classList.toggle("selected", active);
        if (el.setAttribute) el.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }
    if (confirmBtn) confirmBtn.disabled = false;
  };
  (ids || []).forEach(id => {
    const r = RELICS[id] || STARTER_RELICS[id];
    if (!r) return;
    const div = document.createElement("div");
    div.className = "relic-choice";
    div.setAttribute("role", "button");
    div.setAttribute("tabindex", "0");
    div.setAttribute("aria-pressed", "false");
    div.setAttribute("data-relic", id);
    div.setAttribute("data-desc", `${r.name} ／ ${r.desc} ／ 點擊選取`);
    div.innerHTML = `<div class="relic-choice-icon"><span class="px-inline-icon" aria-hidden="true">${getRelicIconSvg(id)}</span></div>` +
      `<div class="relic-choice-name">${r.name}</div>` +
      `<div class="relic-choice-desc">${r.desc}</div>`;
    div.addEventListener("pointerdown", (e) => { e.preventDefault(); selectRelicCard(id, div); });
    div.addEventListener("keydown", (e) => {
      if (e && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); selectRelicCard(id, div); }
    });
    if (list) list.appendChild(div);
  });
  const skip = document.getElementById("relic-popup-skip");
  if (skip) skip.onclick = () => skipRelicChoice(onDone);
  openDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"));
}

function pickRelicChoice(id, onDone) {
  const modal = document.getElementById("relic-popup");
  if (isDeckDrawerPopupClosing(modal)) return;
  if (grantRelic(id)) {
    const r = RELICS[id];
    log(`拾獲聖物：${r.name}——${r.desc}`);
  }
  if (typeof renderBattleSide === "function") renderBattleSide();
  updateHud();
  if (modal) closeDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"), onDone);
  else if (typeof onDone === "function") onDone();
}

function skipRelicChoice(onDone) {
  const modal = document.getElementById("relic-popup");
  if (isDeckDrawerPopupClosing(modal)) return;
  log("💎 棄掉這次的聖物戰利品。");
  if (modal) closeDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"), onDone);
  else if (typeof onDone === "function") onDone();
}

/* ============================================================
 * 8. 無盡模式與輪次結算
 * ============================================================ */
function scaledMonsterHp(nodeType, cycle, k) {
  const bossHp = bossBaseHpFor(cycle); // 開戰時另外套用現有的 BOSS RDI 倍率。
  if (nodeType === "boss") return bossHp;

  const minShrineFactor = 1 - CONFIG.shrineMaxWeaken;
  const roundingGap = 1; // 主版敵棋分配保留總血量，只需避免最終取整後同值。
  const hpMuls = type => MONSTER_POOLS[type].map(id => MONSTER_TYPES[id].hpMul || 1);
  const capBelow = (lowerType, upperType, upperHp) => {
    // 比較未弱化的最厚下級與已最大弱化的最薄上級，並沿用開戰時的弱化取整順序。
    // 深淵戒律與 RDI 給上級至少相同的增幅，不會縮小這段間距。
    const minUpperHp = Math.round(upperHp * minShrineFactor) * Math.min(...hpMuls(upperType));
    return Math.floor((minUpperHp - roundingGap) / Math.max(...hpMuls(lowerType)));
  };
  const eliteHp = Math.min(Math.round(MONSTER_CONFIGS.elite.hp * Math.pow(1.52, k)), capBelow("elite", "boss", bossHp));
  if (nodeType === "elite") return eliteHp;
  return Math.min(Math.round(MONSTER_CONFIGS.normal.hp * Math.pow(1.45, k)), capBelow("normal", "elite", eliteHp));
}

function scaledMonsterConfig(nodeType, cycle) {
  const base = MONSTER_CONFIGS[nodeType];
  const k = Math.max(0, (cycle || 1) - 1);
  return {
    hp: scaledMonsterHp(nodeType, cycle, k),
    powerMul: Math.max(0.5, (1 + 0.55 * k) * randFloat(0.8, 1.2)),
    cardsMin: base.cardsMin,
    cardsMax: base.cardsMax + Math.floor(k / CONFIG.endlessCardGrowth),
    mechChance: Math.min(0.85, base.mechChance + 0.05 * k),
    goldMin: Math.round(base.goldMin * (1 + CONFIG.endlessGoldGrowth * k)),
    goldMax: Math.round(base.goldMax * (1 + CONFIG.endlessGoldGrowth * k)),
    diceMax: base.diceMax + CONFIG.endlessDiceGrowth * k,
  };
}

/** 鎖定並發放第 5 層標準通關餘燼碎晶，防止凱旋或無盡途中陣亡重複/遺失獎勵。 */
function lockStandardClearReward(outcome) {
  if (run.standardCleared) return run.awardedShards || 0;
  run.standardCleared = true;
  const base = CONFIG.standardClearShardsBase || 40;
  const gained = (typeof metaAwardClear === "function") ? metaAwardClear(base, outcome) : 0;
  run.awardedShards = Math.max(run.awardedShards || 0, gained);
  return gained;
}

/** 無盡模式（第 6 層＋）每推進一層額外追加餘燼碎晶並寫入存檔。 */
function awardEndlessLayerShards() {
  if (!run.isEndless || typeof metaProgression === "undefined") return 0;
  const base = CONFIG.endlessLayerBonusShards || 20;
  const bonus = typeof metaAwardEndlessNode === "function" ? metaAwardEndlessNode(base) : base;
  if (typeof metaAwardEndlessNode !== "function") {
    metaProgression.shards += base;
    run.awardedShards = (run.awardedShards || 0) + base;
    if (typeof saveMetaProgression === "function") saveMetaProgression();
  }
  if (!bonus) return 0;
  log(`♾️ 無盡深淵推進獎勵：+${bonus} 💠 餘燼碎晶`);
  return bonus;
}

/** 擊敗第 5 層（第 5 輪）最終首領時，彈出「榮耀凱旋／踏入無盡深淵」雙軌抉擇彈窗。 */
function showVictoryChoice() {
  battle.active = false;
  if (!run.standardCleared && typeof metaRunReceipt === "function" && metaRunReceipt()?.standardOutcome === "endless") {
    chooseEndlessMode();
    return;
  }
  if (typeof saveActiveRun === "function") saveActiveRun({ kind: "victory" });
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("victory");
  const base = CONFIG.standardClearShardsBase || 40;
  const depth = Math.max(0, Math.min(33, Number(run.metaDepth) || 0));
  const firstBonus = (depth > 0 && typeof metaProgression !== "undefined" && !metaProgression.firstEdictClear) ? 25 : 0;
  const preview = Math.round(base * (1 + depth * 0.25)) + firstBonus;
  const modal = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("victory-modal") : null;
  const summary = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("victory-modal-summary") : null;
  if (summary) {
    summary.innerHTML =
      `<div><div style="color:#f5b942;font-weight:bold;">已達成第 ${CONFIG.standardClearCycle} 層標準通關（深淵 ${depth} 階）</div>` +
      `<div style="font-size:12px;color:#cbd5e1;">最高通關深度紀錄將刷新並解鎖高階戒律</div></div>` +
      `<div style="font-size:16px;font-weight:bold;color:#38bdf8;">${pxInlineIcon("ui_shard_badge")} +${preview} 餘燼碎晶</div>`;
  }
  if (modal && modal.classList) {
    const card = modal.querySelector ? modal.querySelector(".victory-card") : null;
    if (typeof openDeckDrawerPopup === "function") openDeckDrawerPopup(modal, card);
    else modal.classList.remove("hidden");
  }
}

function chooseVictoryExit() {
  const modal = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("victory-modal") : null;
  if (typeof isDeckDrawerPopupClosing === "function" && isDeckDrawerPopupClosing(modal)) return;
  const finish = () => {
    const gained = lockStandardClearReward("exit");
    if (typeof metaMarkRunEnded === "function") metaMarkRunEnded();
    if (typeof clearActiveRun === "function") clearActiveRun();
    if (typeof sfx !== "undefined" && sfx.play) sfx.play("victory");
    const titleEl = document.getElementById("end-title");
    const detailEl = document.getElementById("end-detail");
    const defeatReview = document.getElementById("defeat-review");
    if (defeatReview) defeatReview.classList.add("hidden");
    if (titleEl) titleEl.innerHTML = `${pxInlineIcon("ui_trophy")} 榮耀凱旋！5 層標準通關勝利`;
    if (detailEl) {
      detailEl.innerHTML =
        `<span>通關第 ${run.cycle} 輪（深淵 ${run.metaDepth || 0} 階） ／ 金幣 ${run.gold} ／ 牌組 ${run.deck.length} 張</span>` +
        ` · ${pxInlineIcon("ui_shard_badge")} 獲得 +${gained} 餘燼碎晶`;
    }
    if (typeof renderLampRunReport === "function") renderLampRunReport("end", true);
    showScreen("end");
  };
  if (modal && typeof closeDeckDrawerPopup === "function") {
    closeDeckDrawerPopup(modal, modal.querySelector ? modal.querySelector(".victory-card") : null, finish);
  } else {
    if (modal && modal.classList) modal.classList.add("hidden");
    finish();
  }
}

function chooseEndlessMode() {
  const modal = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("victory-modal") : null;
  if (typeof isDeckDrawerPopupClosing === "function" && isDeckDrawerPopupClosing(modal)) return;
  const finish = () => {
    const gained = lockStandardClearReward("endless");
    run.isEndless = true;
    log(`♾️ 已將 +${gained} 💠 通關碎晶保底入袋，踏入第 6 層起無盡深淵！`);
    showCycleClear();
  };
  if (modal && typeof closeDeckDrawerPopup === "function") {
    closeDeckDrawerPopup(modal, modal.querySelector ? modal.querySelector(".victory-card") : null, finish);
  } else {
    if (modal && modal.classList) modal.classList.add("hidden");
    finish();
  }
}

function showCycleClear() {
  battle.active = false;
  if (typeof saveActiveRun === "function") saveActiveRun({ kind: "cycle" });
  document.getElementById("cycle-title").innerHTML = run.isEndless
    ? `${pxInlineIcon("ui_infinity")} 第 ${run.cycle} 輪完成（無盡深淵）！`
    : `${pxInlineIcon("ui_trophy")} 第 ${run.cycle} 輪完成！`;
  document.getElementById("cycle-detail").textContent =
    `行動值 ${run.act} ／ 金幣 ${run.gold} ／ 牌組 ${run.deck.length} 張` +
    ` ／ 下一輪血量：普怪／菁英固定成長，首領依輪次與 RDI；攻擊力 +0.55 倍／輪、骰子 +${CONFIG.endlessDiceGrowth}` +
    (run.cycle >= 2 ? ` ／ 第 ${run.cycle + 1} 輪起怪物帶雙特性` : "");
  if (typeof renderLampRunReport === "function") renderLampRunReport("cycle", true);
  showScreen("cycle");
}

function applyCycleGrowth(choice) {
  if (choice === "hp") {
    run.act += 15;
    log("💗 永久成長：行動值 +15");
    nextCycle();
  } else if (choice === "upgrade") {
    openDeckScreen("cycle");
  } else if (choice === "cards") {
    const gained = [];
    for (let i = 0; i < 2; i++) {
      const card = makeCard({ ...CARD_POOL[rand(CARD_POOL.length)] });
      gained.push(card);
      run.deck.push(card);
    }
    log("🃏 永久成長：獲得 2 張隨機卡");
    showCardPopup(gained, "獲得卡牌 ×2", () => nextCycle(), "收下");
  }
}

function nextCycle() {
  run.cycle = (run.cycle || 1) + 1;
  run.layer = -1;
  run.nodeIndex = -1;
  run.path = [];
  run.map = generateMap();
  run.reachable = run.map[0].map((_, i) => ({ layer: 0, index: i }));
  updateHud();
  renderMap();
  if (typeof saveActiveRun === "function") saveActiveRun({ kind: "map" });
  showScreen("map");
}

/* ============================================================
 * 9. 戰報日誌
 * ============================================================ */
const LOG_MAX_LINES = 40;
let logScrollRaf = 0;

function trimLog(logEl) {
  const kids = logEl.childNodes;
  if (!kids || typeof logEl.removeChild !== "function") return;
  let lines = 0;
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].nodeName === "BR") lines++;
  }
  let guard = 200;
  while (lines > LOG_MAX_LINES && guard-- > 0 && kids.length) {
    if (kids[0].nodeName === "BR") { logEl.removeChild(kids[0]); lines--; continue; }
    logEl.removeChild(kids[0]);
  }
}

function scheduleLogScroll(logEl) {
  if (typeof __test !== "undefined" || typeof requestAnimationFrame !== "function") {
    logEl.scrollTop = logEl.scrollHeight;
    return;
  }
  if (logScrollRaf) return;
  logScrollRaf = requestAnimationFrame(() => {
    logScrollRaf = 0;
    const el = document.getElementById("log");
    if (el) el.scrollTop = el.scrollHeight;
  });
}

function log(msg) {
  const logEl = document.getElementById("log");
  if (!logEl) return;
  if (typeof logEl.insertAdjacentHTML === "function") {
    logEl.insertAdjacentHTML("beforeend", msg + "<br>");
    trimLog(logEl);
  } else {
    logEl.innerHTML += msg + "<br>";
  }
  scheduleLogScroll(logEl);
  const btn = document.getElementById("log-btn");
  if (btn && btn.classList && !btn.classList.contains("ping")) {
    btn.classList.add("ping");
    setTimeout(() => { if (btn.classList) btn.classList.remove("ping"); }, 650);
  }
}
