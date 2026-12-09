"use strict";


/* ============================================================
 * 【商店】
 * ============================================================ */
let shopStock = [];

/* ============================================================
 * 【通用確認列】不可逆動作（購買、升級、熔合、領獎）先彈出確認
 * 掛在 body 底部，顯示訊息與「確定／取消」；確定才執行 onConfirm
 * ============================================================ */
function showConfirm(message, onConfirm, okText) {
  const old = document.getElementById("confirm-bar");
  if (old) discardDeckDrawerPopup(old);
  const bar = document.createElement("div");
  bar.id = "confirm-bar";
  const msg = document.createElement("span");
  msg.className = "cb-msg";
  msg.textContent = String(message ?? "").replace(/（🪙\s*(\d+)）/g, "（$1 金幣）");
  bar.appendChild(msg);
  const ok = document.createElement("button");
  ok.textContent = okText || "確定";
  ok.onclick = () => closeDeckDrawerPopup(bar, bar, onConfirm, { remove: true });
  bar.appendChild(ok);
  const no = document.createElement("button");
  no.textContent = "取消";
  no.onclick = () => closeDeckDrawerPopup(bar, bar, null, { remove: true });
  bar.appendChild(no);
  document.body.appendChild(bar);
  openDeckDrawerPopup(bar, bar, { backdrop: false });
}

// 商店商品的名稱（確認列訊息用）
function shopItemLabel(item) {
  if (item.kind === "card") {
    const c = makeCard({ ...item.tpl });
    return c.type === "number" ? `骰子 ${c.min}~${c.max}` : cardName(c);
  }
  if (item.kind === "upgrade") return "升級一張卡";
  if (item.kind === "remove") return "刪除一張卡";
  if (item.kind === "merge") return "熔合兩張卡";
  if (item.kind === "star") return "★+2 直升一張卡";
  return `回復 ${item.amount} 行動值`;
}

// 商店的卡：數字卡顯示骰子範圍（cardHtml 需要已擲出的 value）
function shopCardHtml(tpl) {
  const card = makeCard({ ...tpl });
  if (card.type === "number") {
    return `<div class="card number big">${card.dice === "mirror" ? "🪞" : `${card.min}~${card.max}`}</div>`;
  }
  return cardHtml(card);
}

// 商店商品的懸浮說明
function shopItemDesc(item) {
  if (item.kind === "card") {
    const card = makeCard({ ...item.tpl });
    if (card.type === "number") return `🎲 骰子 ${card.min}~${card.max}：每回合抽到時重新擲出數值`;
    return cardDesc(card);
  }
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

// 服務類商品（升級／★+2 直升／刪牌／熔合）：購買後進牌組畫面選卡，取消退款
const SERVICE_MODES = { upgrade: "shop-upgrade", star: "shop-star", remove: "shop-remove", merge: "shop-merge" };

// 服務是否可用（刪牌要保底牌數、熔合至少要 2 張）
function serviceAvailable(kind) {
  if (kind === "remove") return run.deck.length > CONFIG.minDeckSize;
  if (kind === "merge") return run.deck.length >= 2;
  return true;
}

// 商品卡面
function shopItemHtml(item) {
  if (item.kind === "card") return shopCardHtml(item.tpl);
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
  shopRefreshCount = 0;   // 重新進貨的遞增價從本店初始值起跳
  shopRemoveCount = 0;    // 刪牌的遞增價同樣從本店初始值起跳
  rollShopStock();
  renderShopItems();
  updateHud();
  sfx.play("mystery");   // 商店懸疑音
  showScreen("shop");
}

// 金幣報價只加價一次；貨架、結帳、待處理服務均保留同一實扣價。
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

// 商店進貨（首次與「重新進貨」共用）：3 張卡＋4 種服務
function rollShopStock() {
  shopStock = [];
  const starChance = typeof runHighStarChance === "function" ? runHighStarChance() : 0;
  shuffle(CARD_POOL).slice(0, 3).forEach(tpl => {
    const star = starChance > 0 && rand(100) < starChance ? 3 + rand(3) : 0;
    shopStock.push({ kind: "card", tpl, star, price: abyssShopPrice(randBetween(22, 30)) });
  });
  shopStock.push({ kind: "upgrade", price: shopUpgradePrice("upgrade") });
  shopStock.push({ kind: "star", price: shopUpgradePrice("star") });   // 金幣回收站：不限次數
  shopStock.push({ kind: "heal", amount: 15, price: abyssShopPrice(18) });
  shopStock.push({ kind: "remove", price: shopRemovePrice() });
  shopStock.push({ kind: "merge", price: abyssShopPrice(CONFIG.shopMergePrice) });
}

/* ----- 刪牌服務的每店遞增價（v1.6.1）：本店第 N 次刪牌 = 基礎價 + 遞增 ×N，
 *       次數上限由牌組保底（serviceAvailable → minDeckSize）把關 ----- */
let shopRemoveCount = 0;
function shopRemovePrice() {
  return shopServicePrice("remove", CONFIG.shopRemovePrice + (CONFIG.shopRemoveStep || 10) * shopRemoveCount);
}
// 完成一次刪牌後：本店次數 +1，並把貨架上（含重新進貨後重新上架的）刪牌商品套用新價
function refreshShopRemovePrice() {
  shopRemoveCount++;
  const it = shopStock.find(x => x.kind === "remove");
  if (it) it.price = shopRemovePrice();
}

/* ----- 金幣回收站 1：重新進貨（本店每次 +10 遞增，無上限） ----- */
let shopRefreshCount = 0;
let shopRestockBusy = false;
function shopRefreshPrice() {
  return abyssShopPrice(CONFIG.shopRefreshBase + CONFIG.shopRefreshStep * shopRefreshCount);
}
function buyShopRefresh() {
  const price = shopRefreshPrice();
  if (shopRestockBusy || run.gold < price) return;
  const screen = document.getElementById("screen-shop");
  const row = document.getElementById("shop-items");
  const cards = Array.from(row?.children || []);
  const animate = coreStageMotion() && screen?.classList.contains("active") &&
    cards.length && cards.every(card => typeof card.animate === "function");
  const unlock = () => {
    shopRestockBusy = false;
    screen.inert = wasInert;
  };
  const wasInert = screen?.inert;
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
    const newCards = Array.from(row.children);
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

/* ----- 金幣回收站 2：永久被動（每次回購 +25 遞增，效果終局保留） ----- */
const PASSIVE_GOODS = [
  { key: "hand",    icon: "ui_hand_plus",    name: "手牌上限 +1",  desc: "每回合多抽 1 張手牌（戰鬥全程生效）", base: 45 },
  { key: "recover", icon: "ui_battery_heal", name: "戰後恢復 +3", desc: "戰後行動值恢復量 +3（行動值無上限，每場戰勝立即生效）", base: 40 },
  { key: "shield",  icon: "ui_start_shield", name: "開局護盾 +5",  desc: "每場戰鬥開場獲得 5 點護盾，先吸收怪物攻擊", base: 40 },
];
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

// 繪製商店商品列（openShop / openShopRefresh 共用）
function renderShopItems() {
  const row = document.getElementById("shop-items");
  row.innerHTML = "";
  shopStock.forEach((item, i) => {
    const div = document.createElement("div");
    div.className = "shop-item" + (item.sold ? " sold" : "");
    div.innerHTML = shopItemHtml(item);
    // 懸浮顯示商品說明
    const itemEl = div.firstChild;
    if (itemEl && itemEl.setAttribute) itemEl.setAttribute("data-desc", shopItemDesc(item));
    const price = document.createElement("div");
    price.className = "price";
    if (item.sold) price.innerHTML = `${pxInlineIcon("ui_sold_tag")} 已售出`;
    else price.innerHTML = pxPrice(item.price);
    div.appendChild(price);
    const btn = document.createElement("button");
    btn.textContent = "購買";
    btn.disabled = item.sold || run.gold < item.price ||
      (SERVICE_MODES[item.kind] && !serviceAvailable(item.kind));
    btn.addEventListener("click", () => {
      if (item.sold) return;   // 已售出：不可再買
      showConfirm(`確定購買「${shopItemLabel(item)}」（${item.price} 金幣）？`, () => buyShopItem(i, btn), "確定購買");
    });
    div.appendChild(btn);
    row.appendChild(div);
  });

  // 永久強化區（金幣回收站）：效果終局保留，每次回購 +25 漲價
  const passRow = document.getElementById("shop-passives");
  if (passRow) {
    passRow.innerHTML = "";
    PASSIVE_GOODS.forEach(g => {
      const price = shopPassivePrice(g);
      const bought = (run.passives && run.passives[g.key]) || 0;
      const div = document.createElement("div");
      div.className = "shop-item passive";
      div.innerHTML = `<div class="passive-icon">${pxSvg(g.icon)}</div>` +
        `<div class="passive-name">${g.name}${bought ? `（已有 ×${bought}）` : ""}</div>` +
        `<div class="passive-desc">${g.desc}</div>`;
      const btn = document.createElement("button");
      btn.innerHTML = pxPrice(price);
      btn.disabled = run.gold < price;
      btn.addEventListener("click", () => {
        showConfirm(`確定購買「${g.name}」（${price} 金幣）？效果永久保留，之後回購會漲價。`,
          () => buyShopPassive(g.key), "確定購買");
      });
      div.appendChild(btn);
      passRow.appendChild(div);
    });
  }
  // 重新進貨按鈕（本店遞增價）
  const refreshBtn = document.getElementById("shop-refresh-btn");
  if (refreshBtn) {
    refreshBtn.innerHTML = `<span>重新進貨</span> ${pxPrice(shopRefreshPrice())}`;
    refreshBtn.disabled = run.gold < shopRefreshPrice();
  }
  if (typeof renderLampTradeOffer === "function") renderLampTradeOffer("shop");
}

function buyShopItem(i, btn) {
  const item = shopStock[i];
  if (!item || item.sold || run.gold < item.price) return;
  // v1.4.6：行動值無上限 → 治療類商品不再因「滿血」被擋

  if (SERVICE_MODES[item.kind]) {
    // 服務類：可用性再擋一次，先扣錢，選完卡才算完成；取消會退款
    // （★+2 直升與刪牌例外：desc／CONFIG 明載可重複購買，完成後不下架）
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
    run.act += item.amount;   // v1.4.6：行動值無上限，治療商品不再封頂
  }
  item.sold = true;   // 已售出：留在貨架灰化標記，防止重複免費領取
  updateHud();
  openShopRefresh();
}

function openShopRefresh() {
  // 重建商店畫面（保留剩餘庫存）
  renderShopItems();
  showScreen("shop");
}

/* ============================================================
 * 【休息點】營火三選一（v1.4.12）：戰地熔合已全盤同步化，不再需要手動
 *   熔合服務——每次造訪只能擇一執行：① 休整（回復 40% 最大行動值，
 *   滿血改最大行動值 +5）② 鍛造（任一張卡 ★+1）③ 淨化（刪 1 張＋10 金幣）。
 * ============================================================ */
function openRest() {
  run.restVisits = (run.restVisits || 0) + 1;
  run.restUsed = { heal: false, forge: false, purify: false };
  sfx.play("inn");     // 休息點客棧音
  renderRest();
}

function renderRest() {
  const used = run.restUsed || {};
  const anyUsed = !!(used.heal || used.forge || used.purify);
  const apEl = document.getElementById("rest-ap");
  if (apEl) apEl.innerHTML = anyUsed
    ? "營火已熄：本次已擇一執行，按「出發」繼續旅程"
    : "🔥 營火燒得正旺：本次休息只能擇一行動";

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
  else activateScreen("rest");   // 已在休息點時同步更新按鈕，不重播轉場
}

// 營火擇一：已選過（防連點）或條件不符直接擋下；鍛造／淨化借既有選卡流程
function restChoose(kind) {
  const used = run.restUsed || (run.restUsed = {});
  if (used.heal || used.forge || used.purify) return;
  if (kind === "purify" && run.deck.length <= CONFIG.minDeckSize) return;
  if (kind === "heal") {
    const base = run.maxAct || CONFIG.playerMaxAct || 50;
    if (run.act >= base) {
      run.maxAct = base + 5;   // 滿血：最大行動值 +5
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
    openDeckScreen("rest");        // 既有升星選卡流程（免費 ★+1）
  } else if (kind === "purify") {
    used.purify = true;
    openDeckScreen("rest-remove"); // 既有刪牌選卡流程（完成時 +10 金幣）
  }
}

/* ===== 地圖特殊節點 ===== */
// 鍛造爐：免費升級一張卡（不扣行動點，選完離開）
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
  let power = 0;
  let goldSpent = 0;
  let removed = [];

  if (mode === "gold") {
    if (opts.tier === "10" && run.gold >= 10) {
      goldSpent = 10;
      power = 1;
    } else if (opts.tier === "25" && run.gold >= 25) {
      goldSpent = 25;
      power = 2;
    } else if (opts.tier === "all" && run.gold >= 1) {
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

// 聖泉：選擇投入金幣或獻祭卡牌，風險與下戰祝福隨投入提升。
function openShrineNode() {
  const old = document.getElementById("shrine-offer");
  if (old) discardDeckDrawerPopup(old);

  const maxSacrifice = Math.min(3, Math.max(0, run.deck.length - (CONFIG.minDeckSize || 0)));
  let mode = run.gold > 0 || maxSacrifice === 0 ? "gold" : "deck";
  let goldTier = run.gold >= 25 ? "25" : (run.gold >= 10 ? "10" : "all");
  const selected = new Set();
  let committed = false;

  const overlay = document.createElement("div");
  overlay.id = "shrine-offer";
  overlay.className = "shrine-offer-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "shrine-offer-title");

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
  panel.appendChild(options);
  const preview = document.createElement("p");
  preview.className = "shrine-offer-preview";
  panel.appendChild(preview);
  const status = document.createElement("p");
  status.className = "shrine-offer-status";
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

  const setMode = next => {
    if (next === "deck" && maxSacrifice < 1) return;
    mode = next;
    status.textContent = "";
    renderOffer();
  };
  goldMode.onclick = () => setMode("gold");
  deckMode.onclick = () => setMode("deck");
  leave.onclick = () => {
    closeDeckDrawerPopup(overlay, panel, finishNode, { remove: true });
  };
  commit.onclick = () => {
    if (committed) {
      closeDeckDrawerPopup(overlay, panel, finishNode, { remove: true });
      return;
    }
    let result;
    if (mode === "gold") {
      result = commitShrineOffering("gold", { tier: goldTier });
    } else {
      result = commitShrineOffering("deck", { indices: Array.from(selected) });
    }
    if (!result.ok) {
      status.textContent = result.message;
      return;
    }
    committed = true;
    const outcome = result.outcome;
    const stats = outcome;
    const effectLines = [
      `即時回復 ${stats.healing} 行動值`,
      `下戰開局護盾 +${stats.shield}、前 ${stats.retainedFusions} 次融合保留材料`,
      `首次數字融合產物 +${stats.fusionJump} 點；下戰敵人 HP／攻擊 -${Math.round(stats.weaken * 100)}%`,
      outcome.backlash
        ? `反噬觸發：開局先受 ${stats.trialDamage} 點，戰勝獲得 ${stats.trialReward} 金幣`
        : `反噬機率 ${stats.backlashChance}%：本次未觸發`,
    ];
    status.textContent = effectLines.join("\n");
    options.innerHTML = "";
    modes.style.display = "none";
    preview.textContent = result.mode === "gold"
      ? `已投入 ${result.goldSpent} GOLD。`
      : `已獻祭 ${result.removed.length} 張牌，永久移出牌組。`;
    commit.textContent = "前往下一段";
    leave.style.display = "none";
  };

  function renderOffer() {
    options.innerHTML = "";
    options.className = "shrine-offer-options" + (mode === "deck" ? " deck" : "");
    goldMode.className = mode === "gold" ? "selected" : "";
      goldMode.disabled = run.gold < 1;
    deckMode.className = mode === "deck" ? "selected" : "";
    if (mode === "gold") {
      [
        { tier: "10", text: "10 GOLD", amount: 10, power: 1 },
        { tier: "25", text: "25 GOLD", amount: 25, power: 2 },
        { tier: "all", text: `全押 ${run.gold} GOLD`, amount: run.gold,
          power: Math.max(1, Math.min(5, Math.ceil(run.gold / 20))) },
      ].forEach(item => {
        const button = document.createElement("button");
        button.textContent = item.text;
        button.className = goldTier === item.tier ? "selected" : "";
        button.disabled = run.gold < item.amount || item.amount < 1;
        button.onclick = () => { goldTier = item.tier; renderOffer(); };
        options.appendChild(button);
      });
    } else {
      run.deck.forEach((card, index) => {
        const button = document.createElement("button");
        const selectedCard = selected.has(index);
        button.className = "shrine-card-choice" + (selectedCard ? " selected" : "");
        button.setAttribute("aria-pressed", selectedCard ? "true" : "false");
        button.textContent = `${index + 1}. ${cardName(card)}`;
        button.onclick = () => {
          if (selected.has(index)) selected.delete(index);
          else if (selected.size < maxSacrifice) selected.add(index);
          status.textContent = selected.size >= maxSacrifice ? `最多獻祭 ${maxSacrifice} 張牌。` : "";
          renderOffer();
        };
        options.appendChild(button);
      });
    }

    const power = mode === "gold"
      ? (goldTier === "10" ? 1 : goldTier === "25" ? 2 : Math.max(1, Math.min(5, Math.ceil(run.gold / 20))))
      : selected.size;
    const stats = shrineOfferPreview(power);
    preview.textContent =
      `供奉強度 ${stats.power}｜即時回復 +${stats.healing} 行動值\n` +
      `下戰護盾 +${stats.shield}；前 ${stats.retainedFusions} 次融合保留材料；` +
      `首次數字融合產物 +${stats.fusionJump} 點；敵人 HP／攻擊 -${Math.round(stats.weaken * 100)}%\n` +
      `雙面反噬機率 ${stats.backlashChance}%：若觸發，開局先受 ${stats.trialDamage} 點，戰勝獲得 ${stats.trialReward} 金幣。`;
    commit.textContent = "供奉並啟程";
    commit.disabled = mode === "gold"
      ? run.gold < (goldTier === "10" ? 10 : goldTier === "25" ? 25 : 1)
      : selected.size < 1 || selected.size > maxSacrifice;
  }

  renderOffer();
}

/* ============================================================
 * 【牌組選擇畫面（升級／刪牌／熔合）】
 * ============================================================ */
let deckPickIndex = -1;   // remove/merge 模式選中的第一張卡
let deckBusy = false;      // 刪牌／熔合動畫播放中，暫時鎖定點擊

function openDeckScreen(mode) {
  run.deckScreenMode = mode;
  deckPickIndex = -1;
  deckBusy = false;
  const title = document.getElementById("deck-title");
  if (isRemoveMode(mode)) title.textContent = "選擇要刪除的卡";
  else if (isMergeMode(mode)) title.textContent = "選擇要熔合的兩張卡";
  else if (mode === "forge") title.textContent = "鍛造爐：免費升級一張卡";
  else title.textContent = "選擇要升級的卡";
  if (mode === "lamp-trade-remove")
    deckMsg("選 1 張非核心牌：點第一次選取，再點同一張確認交給燈燈");
  else if (isRemoveMode(mode)) deckMsg("點第一次選取（紅框），再點同一張確認刪除");
  else if (isMergeMode(mode)) deckMsg("先點第一張＝主材料（金框），再點第二張＝副材料；點第二張後可先預覽產物");
  else deckMsg("");
  // 熔合模式提供配方一覽（v1.3.2）：材料順序會影響產物，查表不用猜
  if (isMergeMode(mode)) ensureRecipeButton();
  else hideRecipeButton();
  renderDeckList();
  showScreen("deck");
}

function isRemoveMode(mode) { return typeof mode === "string" && mode.indexOf("remove") >= 0; }
function isMergeMode(mode) { return typeof mode === "string" && mode.indexOf("merge") >= 0; }

function deckMsg(text) {
  const m = document.getElementById("deck-msg");
  if (m) m.textContent = text || "";
}

// 牌組清單第 i 張卡的元素（list 子項包一層 div，卡本體是 firstChild）
function deckCardEl(i) {
  const list = document.getElementById("deck-list");
  const wrap = list && list.children ? list.children[i] : null;
  return wrap && wrap.firstChild ? wrap.firstChild : null;
}

function renderDeckList() {
  const mode = run.deckScreenMode || "";
  const list = document.getElementById("deck-list");
  list.innerHTML = "";
  // 刪牌保護：牌組數字牌 ≤ CONFIG.minNumberCards 時，剩餘數字牌鎖為「核心底牌」（不可移除）
  const lockNumbers = isRemoveMode(mode) &&
    run.deck.filter(c => c && c.type === "number").length <= (CONFIG.minNumberCards || 3);
  run.deck.forEach((card, i) => {
    const div = document.createElement("div");
    div.innerHTML = cardHtml({
      ...card,
      value: card.type !== "number" ? undefined : (card.dice === "mirror" ? "🪞" : `${card.min}~${card.max}`),
    });
    const el = div.firstChild;
    let desc = cardDesc(card);
    const coreLocked = lockNumbers && card.type === "number";
    if (isRemoveMode(mode)) {
      desc += coreLocked ? " ／ 🛡 核心底牌（不可移除：數字牌已達保底數量）"
        : deckPickIndex === i ? " ／ 再點一次確認刪除！" : " ／ 點擊選取要刪除的卡";
    }
    else if (isMergeMode(mode)) desc += deckPickIndex === i ? " ／ 已選為主材料，再點一張當副材料" : " ／ 點擊選為熔合材料";
    else desc += " ／ 點擊升級";
    el.setAttribute("data-desc", desc);
    if (coreLocked && el.classList) el.classList.add("core-locked");
    if (isRemoveMode(mode) && deckPickIndex === i && el.classList) el.classList.add("remove-pick");
    if (isMergeMode(mode) && deckPickIndex === i && el.classList) el.classList.add("merge-pick");
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      deckCardClick(i);
    });
    // 熔合即時預覽（v1.4.0）：選了主材料後，滑鼠掃過其他卡＝點第二張前先看到產物
    if (isMergeMode(mode)) {
      el.addEventListener("mouseenter", () => showMergeHoverPreview(i));
      el.addEventListener("mouseleave", hideMergeHoverPreview);
    }
    list.appendChild(div);
  });
}

// 這張卡是否為「核心底牌」：刪牌模式下，牌組數字牌數量已達保底下限（≤ CONFIG.minNumberCards），
// 剩餘數字牌一律不可移除——防止玩家把輸出底數刪光，之後每回合只能空過（見 ensureNumberCardFloor）
function isCoreLockedCard(i) {
  const mode = run.deckScreenMode || "";
  if (!isRemoveMode(mode)) return false;
  const card = run.deck[i];
  if (!card || card.type !== "number") return false;
  return run.deck.filter(c => c && c.type === "number").length <= (CONFIG.minNumberCards || 3);
}

// 牌組畫面點擊：依模式分派到 升級／★+2 直升／刪牌／熔合
function deckCardClick(i) {
  if (deckBusy) return;
  const mode = run.deckScreenMode || "";
  if (!mode) return;
  if (mode === "shop-star") {
    showConfirm(`確定把「${cardName(run.deck[i])}」直升 ★+2？（一次跳兩級）`,
      () => starUpgradeDeckCard(i), "確定直升");
    return;
  }
  if (!isRemoveMode(mode) && !isMergeMode(mode)) {
    showConfirm(`確定升級「${cardName(run.deck[i])}」？`, () => upgradeDeckCard(i), "確定升級");
    return;
  }
  if (isRemoveMode(mode)) {
    if (isCoreLockedCard(i)) {
      // 刪牌保護：數字牌已達保底下限 → 不可選取、不可刪除，明確告知原因
      deckMsg(`🛡「${cardName(run.deck[i])}」是核心底牌：牌組數字牌僅剩 ${run.deck.filter(c => c && c.type === "number").length} 張（保底 ${CONFIG.minNumberCards || 3} 張），不可移除`);
      const el = deckCardEl(i);
      if (el) errorShake(el);
      return;
    }
    if (deckPickIndex === i) {
      removeDeckCard(i);   // 第二次點同一張 → 確認刪除
    } else {
      deckPickIndex = i;
      deckMsg(`已選取「${cardName(run.deck[i])}」——再點一次確認刪除`);
      renderDeckList();
    }
    return;
  }
  // 熔合模式：第一點＝主材料、第二點＝副材料 → 開預覽面板
  // （v1.3.2：產物先看清楚再確認；順序敏感配方可用「↻ 交換順序」切換產物）
  if (deckPickIndex < 0 || deckPickIndex === i) {
    deckPickIndex = (deckPickIndex === i) ? -1 : i;
    deckMsg(deckPickIndex === i
      ? `已選主材料「${cardName(run.deck[i])}」——順序會影響產物，再點一張當副材料`
      : "");
    renderDeckList();
    return;
  }
  const a = deckPickIndex, b = i;
  const res = findMerge(run.deck[a], run.deck[b]);
  if (!res.ok) {
    deckMsg(`「${cardName(run.deck[a])}」與「${cardName(run.deck[b])}」無法熔合：${res.reason || "需配方材料或同種卡"}`);
    deckPickIndex = i;
    renderDeckList();
    const el = deckCardEl(i);
    if (el) errorShake(el);
    return;
  }
  showMergePreview(a, b, res);
}

// 完成牌組動作後的去向：shop-* → 標記商品已售出回商店；cycle → 下一輪；
// rest* → 回營火（v1.4.12：營火三選一，完成即封鎖其餘選項；淨化 +10 金幣）
function finishDeckAction(mode) {
  deckPickIndex = -1;
  deckBusy = false;
  if (mode === "lamp-trade-remove") {
    if (typeof finishLampTrade === "function") finishLampTrade();
  } else if (typeof mode === "string" && mode.indexOf("shop-") === 0) {
    if (typeof run.pendingShopItem === "number") {
      const bought = shopStock[run.pendingShopItem];
      // 已售出：留在貨架灰化標記，防止重複免費領取。
      // 例外：★+2 直升與刪牌——desc／CONFIG 明載可重複購買（金幣回收站），
      // 完成後留在貨架；刪牌價格隨本店次數遞增（見 shopRemovePrice）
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
    nextCycle();    // 無盡模式：輪次成長完成，開下一輪
  } else if (typeof mode === "string" && mode.indexOf("rest") === 0) {
    if (mode === "rest-remove") {   // 淨化完成：刪 1 張＋10 金幣
      run.gold += 10;
      log("✨ 營火淨化：獲得 10 金幣");
    }
    updateHud();
    renderRest();   // 回營火（已擇一 → 其餘選項自動封鎖）
  } else {
    finishNode();   // rest / reward 完成後結束節點
  }
}

// 刪牌：先播燒毀動畫，動畫結束彈出「失去卡牌」全屏彈窗，確認後才離開牌組畫面
function removeDeckCard(i) {
  const card = run.deck[i];
  if (!card) return;
  if (isCoreLockedCard(i)) {   // 防呆：繞過點擊流程（未來事件／測試直呼）也擋下核心底牌
    deckMsg(`🛡「${cardName(card)}」是核心底牌：牌組數字牌已達保底 ${CONFIG.minNumberCards || 3} 張，不可移除`);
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

// 熔合：兩張材料閃金光＋合成光環，動畫結束再離開牌組畫面
function mergeDeckCards(a, b, merged) {
  deckBusy = true;
  const hi = Math.max(a, b), lo = Math.min(a, b);
  const elA = deckCardEl(lo), elB = deckCardEl(hi);
  run.deck.splice(hi, 1);
  run.deck.splice(lo, 1);
  run.deck.push(merged);
  log(`🔗 熔合成功：${cardName(merged)}（牌組剩 ${run.deck.length} 張）`);
  relicsOnFusionSuccess();   // 局內聖物：融合成功鉤子（煉金術士坩堝）
  updateHud();
  if (elA && elA.classList) elA.classList.add("merge-flash");
  if (elB && elB.classList) elB.classList.add("merge-flash");
  const list = document.getElementById("deck-list");
  if (list) fxMergeBurst(list);
  deckMsg(`熔合成功：${cardName(merged)}`);
  const mode = run.deckScreenMode;
  run.deckScreenMode = null;
  deckPickIndex = -1;
  setTimeout(() => finishDeckAction(mode), 560);
}

/* ============================================================
 * 【熔合預覽面板】（v1.3.2）點第二張後先看清產物再確認：
 *   主材料（第一張）＋副材料 → 產物預覽卡＋代價。
 *   順序敏感配方（同一組材料交換順序合出不同卡，目前有
 *   獻祭⇄吞噬者、雙子骰⇄鏡像骰）提供「↻ 交換順序」直接切換
 *   面板實例用模組變數追蹤（測試環境的 getElementById 不會搜 body 子節點）
 * ============================================================ */
let mergePreviewEl = null;   // 目前開著的預覽面板
let mergeHoverEl = null;     // 目前開著的懸浮即時預覽面板（滑鼠掃過副材料時）

function mergeCostText(cost) {
  if (!cost) return "";
  const parts = [];
  if (cost.gold) parts.push(cost.gold + " 金幣");
  if (cost.act) parts.push(cost.act + " 行動值");
  return parts.length ? `（消耗 ${parts.join("＋")}）` : "";
}

// 懸浮即時預覽：移開滑鼠（或點擊轉正式面板）即收起
function hideMergeHoverPreview() {
  if (mergeHoverEl && mergeHoverEl.remove) mergeHoverEl.remove();
  mergeHoverEl = null;
}

// 滑鼠掃過第 i 張卡：以「主材料＋這張」即時預覽產物（合不出來就不顯示）
function showMergeHoverPreview(i) {
  hideMergeHoverPreview();
  if (deckBusy) return;
  if (!isMergeMode(run.deckScreenMode || "")) return;
  if (deckPickIndex < 0 || deckPickIndex === i) return;   // 未選主材料或掃到自己
  const res = findMerge(run.deck[deckPickIndex], run.deck[i]);
  if (!res.ok || (res.kind !== "recipe" && res.kind !== "upgrade")) return;
  showMergePreview(deckPickIndex, i, res, { hover: true });
}

function showMergePreview(a, b, res, opts) {
  const hover = !!(opts && opts.hover);
  hideMergeHoverPreview();   // 開正式面板時收掉懸浮預覽
  if (mergePreviewEl) discardDeckDrawerPopup(mergePreviewEl);
  mergePreviewEl = null;
  const cardA = run.deck[a], cardB = run.deck[b];
  // 反序結果：順序敏感判定＝兩種順序都能合出「不同」卡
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

  const row = document.createElement("div");
  row.className = "mp-row";
  const mkSlot = (card, tag) => {
    const slot = document.createElement("div");
    slot.className = "mp-slot";
    const tagEl = document.createElement("div");
    tagEl.className = "mp-tag" + (tag === "主材料" ? " main" : "");
    tagEl.textContent = tag;
    slot.appendChild(tagEl);
    const cardBox = document.createElement("div");
    cardBox.innerHTML = cardHtml(card);
    slot.appendChild(cardBox);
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
  const out = document.createElement("div");
  out.className = "mp-out";
  out.innerHTML = cardHtml(res.card);
  row.appendChild(out);
  panel.appendChild(row);

  const note = document.createElement("p");
  note.className = "mp-note";
  note.textContent =
    (res.kind === "generic" ? "通用融合：留下較強的一張。" : "") +
    ((cost.gold || cost.act) ? `代價${mergeCostText(cost)}。` : "") +
    (!affordable ? "（代價不足，無法確認）" : "") +
    (canSwap ? "　⇄ 順序敏感：交換順序會合出不同的卡！" : "");
  panel.appendChild(note);

  // 懸浮即時預覽不帶按鈕：點擊副材料才會開正式面板（含確認／交換順序）
  if (!hover) {
  const btns = document.createElement("div");
  btns.className = "mp-btns";
  if (canSwap) {
    const swap = document.createElement("button");
    swap.id = "merge-swap-btn";
    swap.textContent = "↻ 交換順序";
    swap.onclick = () => {
      closeDeckDrawerPopup(panel, panel, () => showMergePreview(b, a, rev), { remove: true });
    };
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

// 確認熔合：扣代價 → 合併（可負擔與否已在預覽面板檢查）
function commitMerge(a, b, res) {
  const cost = res.cost || {};
  if (cost.gold) run.gold -= cost.gold;
  if (cost.act) run.act = Math.max(1, run.act - cost.act);
  if (cost.gold || cost.act) updateHud();
  mergeDeckCards(a, b, res.card);
}

/* ============================================================
 * 【配方一覽】熔合畫面的「📖 配方一覽」：列出全部配方與代價，
 *   順序敏感的配方標「⇄」（材料對調＝不同產物）
 * ============================================================ */
function materialLabel(m) {
  if (!m) return "?";
  if (m.type === "number") {
    if (m.dice) return (DICE_TRAITS[m.dice] || {}).name || "特殊骰";
    if (m.basic) return `任意純骰（下限≥${m.minAtLeast || 0}）`;
    return `骰子 ${m.min}~${m.max}`;
  }
  if (m.type === "mech") return (MECHANISMS[m.mech] || {}).name || "?";
  if (m.type === "func") return (FUNC_CARDS[m.func] || {}).name || "?";
  return "?";
}

// 這個配方是否順序敏感：材料對調後合出「不同」卡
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

// 綠色秘術卡（翡翠藤蔓／荊棘之心／幸運草）的配方：產物屬於 GREEN_MECHS
// 圖鑑用綠框標示，方便玩家在佈陣／熔合時查合成路徑（資料驅動，補了新配方就自動列出）
function recipeIsGreen(r) {
  return !!(r && r.out && r.out.type === "mech" &&
    typeof GREEN_MECHS !== "undefined" && GREEN_MECHS.includes(r.out.mech));
}

let recipeModalEl = null;   // 目前開著的配方一覽彈窗

// 熔合畫面的配方一覽按鈕（非熔合模式隱藏）
function ensureRecipeButton() {  let btn = document.getElementById("recipe-btn");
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
  // 綠卡配方排在最後並加綠框：其餘配方照原順序（sort 穩定）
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
      `${materialLabel(r.a)} ＋ ${materialLabel(r.b)} → ${cardName(makeCard({ ...r.out }))}` +
      (r.cost ? mergeCostText(r.cost) : "") +
      (sens ? "　⇄ 順序敏感" : "");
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

function upgradeDeckCard(i) {
  const card = run.deck[i];
  if (!card) return;
  upgradeCard(card);
  log(`⬆️ 升級了 ${cardName(card)}（★${card.level}）`);
  const mode = run.deckScreenMode;
  run.deckScreenMode = null;
  updateHud();
  finishDeckAction(mode);   // shop-* → 回商店；cycle → 下一輪；其餘 → 結束節點
}

// 商店「★+2 直升」服務：一次升兩級（金幣回收站，不限次數）
function starUpgradeDeckCard(i) {
  const card = run.deck[i];
  if (!card) return;
  upgradeCard(card);
  upgradeCard(card);
  log(`🌟 直升了 ${cardName(card)}（★${card.level}）`);
  const mode = run.deckScreenMode;
  run.deckScreenMode = null;
  updateHud();
  finishDeckAction(mode);
}

/* ============================================================
 * 【結束一局】
 * ============================================================ */
let defeatMotion = null;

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
  setResolving(false);   // v1.4.3：敗北離場，解除結算鎖＋清殘留特效
  clearBattleFx();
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
    `存活到第 ${run.cycle} 輪第 ${depth} 層 ／ 金幣 ${run.gold} ／ 牌組 ${run.deck.length} 張` +
    (deathShards > 0 ? ` ／ 獲得 +${deathShards} ${pxInlineIcon("ui_shard_badge")} 餘燼碎晶` : "");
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
 * 【開局】
 * ============================================================ */
// 初始化 run 資料；renderUI=false 供標題畫面預備資料而不生成地圖與 HUD。
function initRunState(options) {
  delete run.runId;
  run.techLoadout = typeof createMetaTechLoadout === "function" ? createMetaTechLoadout() : { pure: false, ids: [] };
  delete run.techShopLayer;
  run.techLastEmberUsed = false;
  run.pendingShopItem = null;
  delete run.pendingShopPaidPrice;   // 整備或教學不建立／覆蓋正式斷點
  run.arenaBonus = false;
  const renderUI = !options || options.renderUI !== false;
  run.act = CONFIG.playerMaxAct;
  run.slain = 0;   // 打倒的怪物數：戰後行動值恢復量隨此成長
  run.passives = { hand: 0, recover: 0, shield: 0 };   // 商店永久被動（新局重置）
  run.relics = [];   // 局內聖物（Run Relics，新局重置；精英／BOSS 掉落）
  run.shrineNextBattle = createShrinePending();
  run.loadoutId = null;
  run.handBase = null;
  run.playLimit = null;
  delete run.maxAct;   // 未套配置時不帶 maxAct（既有測試斷言 run.maxAct === undefined）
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
    // 開局組合（v1.3.0 前期爆發）：雙子骰放上去就複製一張，第一場就能體驗「一卡變兩卡」
    makeCard({ type: "number", min: 1, max: 4, dice: "twin" }),
    makeCard({ type: "mech", mech: "berserk" }),
    makeCard({ type: "mech", mech: "chain" }),
    // 開局組合：增幅＋周圍數字卡，第一場戰鬥內就能湊出第一組 Combo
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

const TUTORIAL_ENTRY_BANNER_KEY = "pd_tutorial_entry_banner_seen_v1";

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
    if (typeof startActiveRun === "function") startActiveRun();
    if (o.deferFirstFloorEntry) {
      showScreen("map");
      if (typeof o.onStartedRun === "function") o.onStartedRun();
      return;
    }
    showFirstFloorEntry();
    showScreen("map");
  };
  // v1.8.x：指定配置直接套；測試環境或沒有彈窗節點時一律套 01，不卡流程
  if (o.loadoutId) { applyStarterLoadout(o.loadoutId); enterStartedRun(); return; }
  const modal = (typeof document !== "undefined" && document) ? document.getElementById("loadout-popup") : null;
  if (typeof __test !== "undefined") {
    // 自動化測試：不卡彈窗；未指定配置時維持既有開局狀態（既有測試全數相容）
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

/* ============================================================
 * 【卡牌全屏彈窗】獲得／失去卡時的焦點演出
 *   showCardPopup(card(s), title, onClose, btnText)
 * ============================================================ */
function showCardPopup(cards, title, onClose, btnText) {
  const modal = document.getElementById("card-popup");
  if (!modal) { if (typeof onClose === "function") onClose(); return; }
  const list = Array.isArray(cards) ? cards : [cards];
  document.getElementById("card-popup-title").textContent = title || "";
  const host = document.getElementById("card-popup-cards");
  host.innerHTML = "";
  list.forEach(card => {
    const div = document.createElement("div");
    div.innerHTML = cardHtml(card);
    host.appendChild(div.firstChild);
  });
  const desc = document.getElementById("card-popup-desc");
  desc.textContent = list[0] ? cardDesc(list[0]) : "";
  const btn = document.getElementById("card-popup-btn");
  btn.textContent = btnText || "收下";
  btn.onclick = () => {
    closeDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"), onClose);
  };
  openDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"));
}

/* ============================================================
 * 【聖物三選一】（v1.6.1）精英／Boss 勝利掉落：
 *   從未持有的聖物池隨機開最多 3 個讓玩家挑 1 個；未持有剩 1~2 個時
 *   照樣彈出、只列剩餘數量（優雅降級，不因不足 3 個就跳過彈窗）；
 *   全持有／已達單局上限時才不彈（battleVictory 直接進獎勵卡畫面）。
 *   領取後寫入 run.relics、即時刷新側欄聖物欄與 HUD，再回 onDone
 *   （→ 獎勵卡畫面 → finishNode；Boss 的換層結算在最後，不會蓋掉彈窗）。
 * ============================================================ */
function showRelicChoice(ids, onDone) {
  const modal = document.getElementById("relic-popup");
  if (!modal) { if (typeof onDone === "function") onDone(); return; }
  const list = document.getElementById("relic-popup-cards");
  if (list) list.innerHTML = "";
  const sub = document.getElementById("relic-popup-sub");
  if (sub) {
    sub.textContent = (ids || []).length >= 3
      ? "挑 1 個聖物帶走（也可跳過）"
      : `可用聖物剩 ${(ids || []).length} 個——挑 1 個帶走（也可跳過）`;
  }
  (ids || []).forEach(id => {
    const r = RELICS[id] || STARTER_RELICS[id];
    if (!r) return;
    const div = document.createElement("div");
    div.className = "relic-choice";
    div.setAttribute("data-relic", id);
    div.setAttribute("data-desc", `${r.name}：${r.desc} ／ 點擊領取`);
    div.innerHTML = `<div class="relic-choice-icon"><span class="px-inline-icon" aria-hidden="true">${getRelicIconSvg(id)}</span></div>` +
      `<div class="relic-choice-name">${r.name}</div>` +
      `<div class="relic-choice-desc">${r.desc}</div>`;
    div.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      pickRelicChoice(id, onDone);
    });
    if (list) list.appendChild(div);
  });
  const skip = document.getElementById("relic-popup-skip");
  if (skip) skip.onclick = () => skipRelicChoice(onDone);
  openDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"));
}

// 領取聖物：寫入 run.relics（即時生效的被動由各鉤子派發器接手）→
// 刷新側欄聖物欄與 HUD → 收彈窗 → 回 onDone（→ 獎勵卡畫面 → finishNode）
function pickRelicChoice(id, onDone) {
  const modal = document.getElementById("relic-popup");
  if (isDeckDrawerPopupClosing(modal)) return;
  if (grantRelic(id)) {
    const r = RELICS[id];
    log(`拾獲聖物：${r.name}——${r.desc}`);
  }
  if (typeof renderBattleSide === "function") renderBattleSide();   // 側欄聖物欄即時更新
  updateHud();
  if (modal) {
    closeDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"), onDone);
  } else if (typeof onDone === "function") onDone();
}

function skipRelicChoice(onDone) {
  const modal = document.getElementById("relic-popup");
  if (isDeckDrawerPopupClosing(modal)) return;
  log("💎 棄掉這次的聖物戰利品。");
  if (modal) {
    closeDeckDrawerPopup(modal, modal.querySelector(".card-popup-box"), onDone);
  } else if (typeof onDone === "function") onDone();
}

/* ============================================================
 * 【戰後商店】普通戰鬥勝利後從底部彈出：卡包抽卡（取代三選一獎勵）
 *   4 個卡包不同金額，內容不可見，隨機開一張加入牌組
 * ============================================================ */
const POST_PACKS = [
  { kind: "blue",    icon: "blue", name: "戰士卡包", desc: "必出特殊骰，有機率超新星／重裝骰", price: 15 },
  { kind: "red",     icon: "red",  name: "機關卡包", desc: "開 3 張紅卡挑 1 張（精準構築）", price: 25 },
  { kind: "green",   icon: "green", name: "秘術卡包",
    desc: "綠色特殊卡（第 2 層起必定上架，每店限購 1）",
    tag: "含回復／護盾／追加傷稀有綠卡",
    price: 25 },
  { kind: "rainbow", icon: "rainbow", name: "奇蹟卡包", desc: "全卡池：含特殊骰與融合產物", price: 60 },
  // v1.4.6：物品（白色）卡包——開 3 張挑 1；物品卡跟其他卡一起洗進牌堆、抽到手裡
  { kind: "item",    icon: "item", name: "物品卡包",
    desc: "開 3 張白色物品卡挑 1 張（每店限購 1）",
    tag: "回復／護盾／增傷／控制",
    price: 30 },
];

// 本店貨架狀態：每次開店重新上架（打破「永遠買得到」的憋錢預期）
let postShopStock = [];          // 本店上架的卡包（綠包約 50% 機率出現）
let postShopBought = new Set();  // 本店已結帳的卡包 kind（綠包限購 1）
let postShopChoices = {};        // 本店三選一卡包已抽出之候選（同店不重抽）
let postPackChoiceEl = null;     // 三選一選擇列（掛在 post-packs 內）

// 各卡包的抽取池
function postShopPool(kind) {
  if (kind === "blue") {
    // 必出特殊骰：基礎 4 種 + 商店限定高階骰（融合產物等級，外面撿不到）
    return [
      ...CARD_POOL.filter(t => t.type === "number" && t.dice),
      { type: "number", min: 4, max: 8, dice: "precise" },
      { type: "number", min: 8, max: 16, dice: "heavy" },
      { type: "number", min: 5, max: 10, dice: "supernova" },
    ];
  }
  if (kind === "red") return CARD_POOL.filter(t => t.type === "mech" && !GREEN_MECHS.includes(t.mech));
  // 道具包：白色物品卡（融合產物的超級道具不列入，留給熔合／奇蹟包）
  if (kind === "item") return CARD_POOL.filter(t => t.type === "func");
  if (kind === "green") return GREEN_MECHS.map(m => ({ type: "mech", mech: m }));
  // 奇蹟包：全池＋綠色特殊卡＋融合產物
  return [
    ...CARD_POOL,
    ...GREEN_MECHS.map(m => ({ type: "mech", mech: m })),
    ...FUSION_RECIPES.map(r => r.out),
  ];
}

let postShopGoldEarned = 0;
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
  if (!panel) { finishNode(); return; }   // 沒有面板就照舊完成節點
  openDeckDrawerPopup(panel, panel, { backdrop: false });
  if (!saved) sfx.play("mystery");
  // 續玩沿用已上架的卡包，不重抽也不重發金幣。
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

function renderPostPacks() {
  const row = document.getElementById("post-packs");
  if (!row) return;
  row.innerHTML = "";
  const goldEl = document.getElementById("post-shop-gold");
  if (goldEl) goldEl.textContent = run.gold;
  const stock = postShopStock.length ? postShopStock : POST_PACKS;
  stock.forEach(base => {
    const p = { ...base, price: abyssShopPrice(base.price) };
    const div = document.createElement("div");
    div.className = "pack " + p.kind + (run.gold < p.price ? " disabled" : "");
    // 基價取 POST_PACKS；標價與扣款共用同一個通膨算式。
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
  // 秘術包／機關包每店限購 1：買過就下架（機關包是構築性三選一，不該有錢就能刷）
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
  // 機關包／道具包三選一：同店首次點開時鎖定 3 張候選，重複點擊不重抽刷卡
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
  if (p.kind === "green") postShopStock = postShopStock.filter(q => q.kind !== "green");   // 買完下架
  let pool = postShopPool(p.kind);
  // v1.4.x 彩虹包保底：50% 機率直接從「綠卡＋融合產物」開出，沒中才走全池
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
  sfx.play("pickup");   // 開包出卡（抽牌音）
  log(`${p.name}開出：「${cardName(card)}」`);
  const res = document.getElementById("post-shop-result");
  if (res) res.textContent = `${p.name}開出：「${cardName(card)}」${cardDesc(card)}`;
  renderPostPacks();
  savePostShopCheckpoint();
  showCardPopup(card, "獲得卡牌", null, "收下");   // 全屏彈窗展示開到的卡
}

// 三選一卡包：開 3 張讓玩家挑 1（點卡結帳，跳過不扣款）
//   v1.4.6：機關包（red）與道具包（item）共用這條流程，卡包種類一律用 pack.kind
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
  label.textContent = `${pack.name}進貨了：挑 1 張帶走（${pack.price} 金幣，點卡結帳）`;
  body.appendChild(label);
  picks.forEach((tpl, idx) => {
    const card = makeCard({ ...tpl });
    const wrap = document.createElement("div");
    wrap.innerHTML = cardHtml(card);
    const el = wrap.firstChild;
    el.setAttribute("data-desc", cardDesc(card) + " ／ 點擊結帳購買");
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
      // 每店限購 1：結帳後下架，不能反覆開包刷同一種卡
      postShopStock = postShopStock.filter(q => q.kind !== pack.kind);
      const got = makeCard({ ...tpl });
      run.deck.push(got);
      updateHud();
      sfx.play("pickup");
      log(`${pack.name}選購：「${cardName(got)}」`);
      const res = document.getElementById("post-shop-result");
      if (res) res.textContent = `${pack.name}選購：「${cardName(got)}」${cardDesc(got)}`;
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
  clearPostPackChoice();   // 未結帳的三選一直接收起，不扣款
  postShopChoices = {};
  if (panel) closeDeckDrawerPopup(panel, panel, finishNode);
  else finishNode();
}

/* ============================================================
 * 【無盡模式】
 * ============================================================ */
function scaledMonsterHp(nodeType, cycle, k) {
  const bossHp = bossBaseHpFor(cycle); // 開戰時另外套用現有的 BOSS RDI 倍率。
  if (nodeType === "boss") return bossHp;

  const minShrineFactor = 1 - CONFIG.shrineMaxWeaken;
  const roundingGap = enemyPieceCount("boss"); // 最多 5 顆敵棋分別進位，可能多出 4 HP。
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
    powerMul: Math.max(0.5, (1 + 0.8 * k) * randFloat(0.7, 1.3)),
    cardsMin: base.cardsMin,
    cardsMax: base.cardsMax + Math.floor(k / CONFIG.endlessCardGrowth),
    mechChance: Math.min(0.85, base.mechChance + 0.05 * k),
    goldMin: Math.round(base.goldMin * (1 + CONFIG.endlessGoldGrowth * k)),
    goldMax: Math.round(base.goldMax * (1 + CONFIG.endlessGoldGrowth * k)),
    diceMax: base.diceMax + CONFIG.endlessDiceGrowth * k,
  };
}

/**
 * 鎖定並發放第 5 層標準通關餘燼碎晶，防止凱旋或無盡途中陣亡重複/遺失獎勵。
 */
function lockStandardClearReward(outcome) {
  if (run.standardCleared) return run.awardedShards || 0;
  run.standardCleared = true;
  const base = CONFIG.standardClearShardsBase || 40;
  const gained = (typeof metaAwardClear === "function") ? metaAwardClear(base, outcome) : 0;
  run.awardedShards = Math.max(run.awardedShards || 0, gained);
  return gained;
}

/**
 * 無盡模式（第 6 層＋）每推進一層額外追加餘燼碎晶並寫入存檔。
 */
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

/**
 * 擊敗第 5 層（第 5 輪）最終首領時，彈出「榮耀凱旋／踏入無盡深淵」雙軌抉擇彈窗。
 */
function showVictoryChoice() {
  battle.active = false;
  // An older checkpoint can replay the boss rewards but not the already committed branch choice.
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
      `<div style="font-size:16px;font-weight:bold;color:#38bdf8;">+${preview} ${pxInlineIcon("ui_shard_badge")} 餘燼碎晶</div>`;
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
        `通關第 ${run.cycle} 輪（深淵 ${run.metaDepth || 0} 階） ／ 獲得 +${gained} ${pxInlineIcon("ui_shard_badge")} 餘燼碎晶 ／ 金幣 ${run.gold} ／ 牌組 ${run.deck.length} 張`;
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

// Boss 打完：輪次結算 + 三選一永久成長
function showCycleClear() {
  battle.active = false;
  if (typeof saveActiveRun === "function") saveActiveRun({ kind: "cycle" });
  document.getElementById("cycle-title").innerHTML = run.isEndless
    ? `${pxInlineIcon("ui_infinity")} 第 ${run.cycle} 輪完成（無盡深淵）！`
    : `${pxInlineIcon("ui_trophy")} 第 ${run.cycle} 輪完成！`;
  document.getElementById("cycle-detail").textContent =
    `行動值 ${run.act} ／ 金幣 ${run.gold} ／ 牌組 ${run.deck.length} 張` +
    ` ／ 下一輪血量：普怪／菁英固定成長，首領依輪次與 RDI；攻擊力 +0.8 倍／輪、骰子 +${CONFIG.endlessDiceGrowth}` +
    (run.cycle >= 2 ? ` ／ 第 ${run.cycle + 1} 輪起怪物帶雙特性` : "");
  if (typeof renderLampRunReport === "function") renderLampRunReport("cycle", true);
  showScreen("cycle");
}

function applyCycleGrowth(choice) {
  if (choice === "hp") {
    run.act += 15;   // v1.4.6：行動值無上限 → 「體質強化」改為直接補行動值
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
    // 全屏彈窗一次展示兩張，確認後進下一輪
    showCardPopup(gained, "獲得卡牌 ×2", () => nextCycle(), "收下");
  }
}

function nextCycle() {
  run.cycle = (run.cycle || 1) + 1;
  run.layer = -1;
  run.nodeIndex = -1;
  run.path = [];   // 清掉上一輪的足跡：新地圖不殘留「已走過」樣式
  run.map = generateMap();
  run.reachable = run.map[0].map((_, i) => ({ layer: 0, index: i }));
  updateHud();
  renderMap();
  if (typeof saveActiveRun === "function") saveActiveRun({ kind: "map" });
  showScreen("map");
}

/* 戰報上限（v1.7.0）：只保留最近 40 則 —— 舊做法 innerHTML += 每次都整段重新解析，
 * 玩到第 3、4 輪時上千個節點會拖垮整頁渲染；改為尾端插入＋超量從最舊的丟。 */
const LOG_MAX_LINES = 40;

function trimLog(logEl) {
  const kids = logEl.childNodes;
  if (!kids || typeof logEl.removeChild !== "function") return;
  let lines = 0;
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].nodeName === "BR") lines++;
  }
  let guard = 200;   // 保險：任何異常結構都不無限迴圈
  while (lines > LOG_MAX_LINES && guard-- > 0 && kids.length) {
    if (kids[0].nodeName === "BR") { logEl.removeChild(kids[0]); lines--; continue; }
    logEl.removeChild(kids[0]);
  }
}

// v1.7.23：每則戰報都讀 scrollHeight／寫 scrollTop 都會逼一次版面重算，結算時數十則連發最明顯。
//   合併到同一幀只做最後一次；__test 或沒有 requestAnimationFrame 時同步（測試／舊瀏覽器行為不變）。
let logScrollRaf = 0;

function scheduleLogScroll(logEl) {
  if (typeof __test !== "undefined" || typeof requestAnimationFrame !== "function") {
    logEl.scrollTop = logEl.scrollHeight;
    return;
  }
  if (logScrollRaf) return;
  logScrollRaf = requestAnimationFrame(() => {
    logScrollRaf = 0;
    const el = document.getElementById("log");   // 回呼時畫面可能已切走
    if (el) el.scrollTop = el.scrollHeight;
  });
}

function log(msg) {
  const logEl = document.getElementById("log");
  if (!logEl) return;
  if (typeof logEl.insertAdjacentHTML === "function") {
    logEl.insertAdjacentHTML("beforeend", msg + "<br>");   // 尾端插入：不重新解析既有內容
    trimLog(logEl);
  } else {
    logEl.innerHTML += msg + "<br>";
  }
  scheduleLogScroll(logEl);
  // v1.3.5 日誌收折後：有新訊息時讓「📜 戰報」按鈕閃一下，不錯過關鍵資訊
  const btn = document.getElementById("log-btn");
  if (btn && btn.classList && !btn.classList.contains("ping")) {
    btn.classList.add("ping");
    setTimeout(() => { if (btn.classList) btn.classList.remove("ping"); }, 650);
  }
}
