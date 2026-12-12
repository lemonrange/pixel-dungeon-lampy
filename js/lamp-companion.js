"use strict";

/* ============================================================
 * 【吉祥物「燈燈」陪伴系統（lamp-companion.js）】
 *   1. 台詞資料庫與狀態對話引擎
 *   2. 精靈 SVG、換物攤交易與戰鬥警示
 *   3. 營火祝福與地圖氣泡互動
 *   4. 流派點評、戰報復盤與統計追蹤掛載
 * ============================================================ */

/* ============================================================
 * 1. 台詞資料庫與狀態對話引擎
 * ============================================================ */
const LAMP_LOADOUT_LINES = {
  "01": ["指南針能讓首戰多一張強化卡；先熟悉路線，別急著把牌組塞滿。"],
  "02": ["每次戰地熔合都能多打真傷；找相鄰配方，起手金幣可要精打細算。"],
  "03": ["狙擊能放大單回合總傷；血量較低，記得留好格擋與治療。"],
  "04": ["空明念珠要求牌庫不超過 10 張；之後拿牌要克制，淨化也很重要。"],
  "05": ["血量低於一半會啟動戰徽；勝利不會自動回血，別把冒險當保證。"],
  "06": ["雙生坩堝複製首張數字牌；手牌充足，記得規劃落點與熔合位置。"],
  "07": ["塔盾能留住部分格擋並反彈；起手物品多，別忘了把防禦牌打出去。"],
  "08": ["單回合打出 4 張牌會加一次融合判定；安排好出牌次序，別浪費觸發。"],
  "09": ["每 50 金幣讓攻擊更有力；天平封頂 +6，花錢前先算算會不會掉檔。"],
  "10": ["萬花魔方讓數值更難預測；保留相鄰熔合的空間，別只靠運氣。"],
};

const LAMP_REPORT_LINES = {
  clutch: [
    { tag: "燈燈戰報評語・絕境求生", text: "只剩一口氣還能清掉首領，這波翻盤我記下來啦！" },
    { tag: "燈燈戰報評語・殘血突圍", text: "血線都快見底了還能闖過去，下一站也要小心補給喔。" },
  ],
  fusion: [
    { tag: "燈燈戰報評語・熔合大師", text: "這趟熔合火花四射，連怪物都來不及看清你的陣型！" },
    { tag: "燈燈戰報評語・配方達人", text: "把材料變成勝機，這套熔合節奏很漂亮！" },
  ],
  deep: [
    { tag: "燈燈戰報評語・深淵旅人", text: "走到這麼深的輪次已經很了不起，下一輪再一起往前。" },
    { tag: "燈燈戰報評語・長途冒險", text: "你已經征服多輪地牢，記得為越來越強的怪物備戰。"},
  ],
  loss: [
    { tag: "燈燈戰報評語・下次再戰", text: "這趟先到這裡；每一次選路和熔合，都會讓下次更有把握。"},
    { tag: "燈燈戰報評語・地牢不散", text: "辛苦啦，回去整頓牌組，我會在下一趟入口等你。"},
  ],
  clear: [
    { tag: "燈燈戰報評語・首領擊破", text: "漂亮地拿下這一輪！挑好永久成長，繼續向前吧。"},
    { tag: "燈燈戰報評語・穩健推進", text: "路線和牌組都越來越有樣子了，下一輪再接再厲。"},
  ],
};

function lampNumber(value, fallback) {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function lampHasRelic(relics, id) {
  return Array.isArray(relics) && relics.some(relic =>
    relic === id || (relic && typeof relic === "object" && relic.id === id));
}

function lampPick(lines, variant) {
  return lines[Math.abs(Math.floor(lampNumber(variant, 0))) % lines.length];
}

function getLampDialogue(state) {
  const s = state || {};
  const deck = Array.isArray(s.deck) ? s.deck : [];
  const deckCount = Math.max(0, lampNumber(s.deckCount, deck.length));
  const itemCount = Math.max(0, lampNumber(s.itemCount,
    Array.isArray(s.items) ? s.items.length : deck.filter(card => card && card.type === "func").length));
  const hp = lampNumber(s.hp, lampNumber(s.act, Infinity));
  const maxHp = lampNumber(s.maxHp, lampNumber(s.maxAct, 0));
  const gold = Math.max(0, lampNumber(s.gold, 0));
  const cycle = lampNumber(s.cycle, 1);
  const relics = Array.isArray(s.relics) ? s.relics : [];
  let id, priority, urgent, lines;

  if (hp <= 25) {
    id = "critical-hp";
    priority = 100;
    urgent = true;
    lines = [
      "行動值只剩 " + hp + "！先找安全路線或格擋，別硬扛下一次反擊。",
      "警報：現在只剩 " + hp + " 點行動值，看看附近有沒有休息點或補給。",
    ];
  } else if (lampHasRelic(relics, "shard") && maxHp > 0 && hp <= maxHp * 0.5) {
    id = "shard-active";
    priority = 90;
    urgent = true;
    lines = [
      "碎裂戰徽已啟動，不屈增益 ×1.5；但勝利不會自動回復行動值。",
      "戰徽亮了！不屈 ×1.5 正在生效，先確保這場能安全收尾。",
    ];
  } else if (lampHasRelic(relics, "beads") && deckCount > 10) {
    id = "beads-over-limit";
    priority = 80;
    urgent = true;
    lines = [
      "牌庫 " + deckCount + " 張，超過空明念珠 10 張門檻；淨化幾張才能重新生效。",
      "空明念珠暫時熄燈了，牌庫要降到 10 張以內才有增傷。",
    ];
  } else if (lampHasRelic(relics, "scale") && Math.floor(gold / 50) > 0) {
    const bonus = Math.min(6, Math.floor(gold / 50));
    id = "greed-scale";
    priority = 70;
    urgent = false;
    lines = [
      "貪婪天平目前提供 +" + bonus + " 點基礎攻擊；花金幣前留意每 50G 一檔。",
      "你有 " + gold + "G，天平加成 +" + bonus + "；再存一檔就能繼續增強。",
    ];
  } else if (itemCount > 0) {
    id = "items-to-fuse";
    priority = 60;
    urgent = false;
    lines = [
      "背包有 " + itemCount + " 張一次性物品；直接打出會消耗，也能留作熔合材料。",
      "別急著用完物品卡；看看配方，留作熔合材料也許更划算。",
    ];
  } else if (s.nextLayerBoss === true || s.nextLayerType === "boss") {
    id = "next-boss";
    priority = 50;
    urgent = true;
    lines = [
      "下一層就是 BOSS！先整頓牌組，留好格擋和治療再出發。",
      "首領就在前面，檢查行動值與金幣，別忘了準備應對。",
    ];
  } else if (cycle >= 2) {
    id = "endless-dual-trait";
    priority = 40;
    urgent = true;
    lines = [
      "第 " + cycle + " 輪起怪物會帶雙特性；先看清特性再安排陣型。",
      "無盡模式已進入第 " + cycle + " 輪，敵人雙特性可別大意。",
    ];
  } else {
    id = "daily-companion";
    priority = 10;
    urgent = false;
    lines = [
      "路線看起來不錯，我會在旁邊陪你。記得留意節點和手牌喔。",
      "今天也一起探險吧；每一步選擇都可能變成新的好故事。",
    ];
  }

  return {
    id,
    priority,
    urgent,
    text: lampPick(lines, s.variant),
  };
}

/* ============================================================
 * 2. 精靈 SVG、換物攤交易與戰鬥警示
 * ============================================================ */
function getLampRunState(variant) {
  const currentRun = (typeof run !== "undefined" && run) ? run : {};
  const deck = Array.isArray(currentRun.deck) ? currentRun.deck : [];
  const map = Array.isArray(currentRun.map) ? currentRun.map : [];
  const nextLayer = map[currentRun.layer + 1] || [];
  const reachableBoss = Array.isArray(currentRun.reachable) &&
    currentRun.reachable.some(point => point && point.layer === currentRun.layer + 1 &&
      nextLayer[point.index] && nextLayer[point.index].type === "boss");
  return {
    hp: currentRun.act,
    maxHp: currentRun.maxAct,
    relics: currentRun.relics || [],
    deck,
    deckCount: deck.length,
    itemCount: deck.filter(card => card && card.type === "func").length,
    gold: currentRun.gold,
    cycle: currentRun.cycle,
    nextLayerBoss: reachableBoss || nextLayer.some(node => node && node.type === "boss"),
    variant,
  };
}

function createLampSvg(size) {
  const px = size || 48;
  return '<svg viewBox="0 0 12 12" width="' + px + '" height="' + px +
    '" aria-hidden="true" focusable="false" shape-rendering="crispEdges">' +
    '<path class="lamp-flame" fill="#d6253d" d="M5 1h2v2H5z"/>' +
    '<path fill="#ffd43b" d="M4 2h4v1H4z"/>' +
    '<path fill="#0b4375" d="M3 3h6v1H3zM2 4h1v5H2zM9 4h1v5H9zM4 5h1v2H4zM7 5h1v2H7zM4 8h1v1H4zM6 8h1v1H6zM8 8h1v1H8zM3 9h6v1H3z"/>' +
    '<path fill="#ffffff" d="M3 4h6v5H3z"/>' +
    "</svg>";
}

function pokeLamp(element) {
  if (!element || !element.classList) return;
  element.classList.remove("lamp-excited");
  void element.offsetWidth;
  element.classList.add("lamp-excited");
}

function lampSetStyles(element, styles) {
  if (!element || !element.style) return;
  Object.keys(styles).forEach(key => { element.style[key] = styles[key]; });
}

const lampTradeViews = {};
function lampTradeLayerKey() {
  const currentRun = (typeof run !== "undefined" && run) ? run : {};
  return String(currentRun.cycle || 1) + ":" + String(currentRun.layer);
}

function lampTradeCanRemoveCard() {
  if (!run || !Array.isArray(run.deck) || run.deck.length <= CONFIG.minDeckSize) return false;
  const numberCount = run.deck.filter(card => card && card.type === "number").length;
  return numberCount > (CONFIG.minNumberCards || 3) ||
    run.deck.some(card => card && card.type !== "number");
}

function lampTradeUsed() {
  const used = run && run.lampTradeUsedLayers;
  return !!(used && used[lampTradeLayerKey()]);
}

function renderLampTradeOffer(screen) {
  const place = screen === "rest" ? "rest" : "shop";
  let view = lampTradeViews[place];
  if (!view) {
    const anchor = document.getElementById(place === "rest" ? "rest-ap" : "shop-service-items");
    if (!anchor) return null;
    const host = document.createElement("section");
    host.id = "lamp-trade-" + place;
    lampSetStyles(host, {
      display: "flex", alignItems: "center", gap: "10px", padding: "8px",
      margin: "8px 0", background: "rgba(10, 25, 46, .95)", border: "2px solid #facc15",
      boxShadow: "3px 3px 0 #071324", borderRadius: "0", fontFamily: "inherit",
    });
    const sprite = document.createElement("button");
    sprite.type = "button";
    sprite.setAttribute("aria-label", "燈燈深夜換物小攤");
    sprite.innerHTML = createLampSvg(36);
    lampSetStyles(sprite, {
      padding: "0", border: "0", background: "transparent", boxShadow: "none",
      borderRadius: "0", cursor: "pointer", flex: "0 0 auto",
    });
    const copy = document.createElement("div");
    lampSetStyles(copy, { flex: "1 1 auto", minWidth: "0", color: "#e2e8f0" });
    const head = document.createElement("div");
    lampSetStyles(head, { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" });
    const title = document.createElement("strong");
    title.textContent = "燈燈深夜換物小攤";
    const limitBadge = document.createElement("span");
    limitBadge.className = "lamp-trade-limit";
    limitBadge.textContent = "本層限 1 次";
    lampSetStyles(limitBadge, {
      padding: "1px 6px", fontSize: "10px", fontWeight: "bold",
      background: "#c81e1e", color: "#ffffff", border: "1px solid #facc15",
    });
    head.appendChild(title);
    head.appendChild(limitBadge);
    const status = document.createElement("div");
    lampSetStyles(status, { fontSize: "11px", lineHeight: "1.4" });
    copy.appendChild(head);
    copy.appendChild(status);
    const tradeButton = document.createElement("button");
    tradeButton.type = "button";
    tradeButton.className = "lamp-trade-button";
    lampSetStyles(tradeButton, {
      padding: "6px 8px", background: "#c81e1e", color: "#fff", border: "2px solid #facc15",
      boxShadow: "2px 2px 0 #071324", borderRadius: "0", fontFamily: "inherit",
      fontWeight: "bold", cursor: "pointer", flex: "0 0 auto",
    });
    host.appendChild(sprite);
    host.appendChild(copy);
    host.appendChild(tradeButton);
    if (typeof __test === "undefined") {
      const parent = anchor.parentNode;
      if (parent && typeof parent.insertBefore === "function") {
        parent.insertBefore(host, anchor.nextSibling);
      } else if (typeof anchor.appendChild === "function") {
        anchor.appendChild(host);
      }
    }
    view = lampTradeViews[place] = { host, sprite, status, tradeButton };
    tradeButton.onclick = () => startLampTrade(place);
  }

  if (typeof __test === "undefined") {
    const anchor = document.getElementById(place === "rest" ? "rest-ap" : "shop-service-items");
    const parent = anchor && (anchor.parentNode || anchor);
    if (parent && parent.children && Array.prototype.indexOf.call(parent.children, view.host) < 0) {
      if (parent !== anchor && typeof parent.insertBefore === "function") {
        parent.insertBefore(view.host, anchor.nextSibling);
      } else if (typeof parent.appendChild === "function") {
        parent.appendChild(view.host);
      }
    }
  }
  const used = lampTradeUsed();
  const canRemove = lampTradeCanRemoveCard();
  view.status.textContent = used
    ? "本層已交換。燈燈收好牌，祝你順利前進！"
    : (canRemove ? "本層限用 1 次：交出 1 張非核心牌，換取 +22G。"
      : "牌組已達刪牌保護下限，現在沒有可交換的牌。");
  view.tradeButton.textContent = used ? "已完成交換" : "交牌換 +22G";
  view.tradeButton.disabled = used || !canRemove;
  return view;
}

function startLampTrade(screen) {
  if (!run || lampTradeUsed() || !lampTradeCanRemoveCard()) return false;
  run.lampTradePending = { key: lampTradeLayerKey(), screen: screen === "rest" ? "rest" : "shop" };
  openDeckScreen("lamp-trade-remove");
  return true;
}

function finishLampTrade() {
  const pending = run && run.lampTradePending;
  if (!pending) return false;
  const used = run.lampTradeUsedLayers || (run.lampTradeUsedLayers = {});
  if (used[pending.key]) {
    run.lampTradePending = null;
    return false;
  }
  used[pending.key] = true;
  run.lampTradePending = null;
  run.gold = (run.gold || 0) + 22;
  log("燈燈換物：交出 1 張非核心牌，獲得 22 金幣");
  updateHud();
  const view = lampTradeViews[pending.screen];
  if (view) pokeLamp(view.sprite);
  if (pending.screen === "rest") renderRest();
  else openShopRefresh();
  return true;
}

function lampIncomingAttack(currentBattle) {
  if (typeof aliveEnemyPieces === "function") {
    const pieces = aliveEnemyPieces();
    if (pieces && pieces.length) {
      return pieces.reduce((sum, piece) => {
        const attack = typeof enemyEffectiveAttack === "function"
          ? enemyEffectiveAttack(piece)
          : (piece.attack != null ? piece.attack : piece.value);
        return sum + Math.max(0, lampNumber(attack, 0));
      }, 0);
    }
  }
  const intent = currentBattle && currentBattle.monsterIntent;
  if (intent && intent.value != null) return Math.max(0, lampNumber(intent.value, 0));
  return Math.max(0, lampNumber(currentBattle && currentBattle.monsterDmg, 0));
}

function getLampBattleAlert(state) {
  const currentBattle = state || ((typeof battle !== "undefined" && battle) ? battle : {});
  const currentRun = (typeof run !== "undefined" && run) ? run : {};
  const hp = Math.max(0, lampNumber(currentBattle.hp, lampNumber(currentRun.act, 0)));
  const shield = Math.max(0, lampNumber(currentBattle.shield, 0));
  const incoming = currentBattle.incomingAttack != null
    ? Math.max(0, lampNumber(currentBattle.incomingAttack, 0))
    : lampIncomingAttack(currentBattle);
  if (!currentBattle.gameOver && currentBattle.phase !== "SETTLING" &&
      hp > 0 && incoming > 0 && incoming >= hp + shield) {
    return {
      id: "lethal-attack",
      label: "致命警示",
      text: "敵方下回合預估造成 " + incoming + " 傷害，超過目前生命與護盾，可能致命！",
    };
  }
  if (currentBattle.gameOver || currentBattle.phase === "SETTLING" ||
      currentBattle.fieldMergeUsed || currentBattle.animating) return null;
  const pairs = Array.isArray(currentBattle.mergePairs)
    ? currentBattle.mergePairs
    : (typeof fieldMergePreviewPairs === "function" ? fieldMergePreviewPairs() : []);
  if (pairs.some(pair => pair && pair.auto)) {
    return { id: "field-merge", label: "可熔合", text: "棋盤已有相鄰融合材料，按下攻擊即可觸發融合。" };
  }
  return null;
}

function lampBattleAlertMarkup(alert, animate) {
  if (!alert) return "";
  const T = (text) => typeof I18N !== "undefined" && I18N ? I18N.t(text) : text;
  const entering = animate ? " is-entering" : "";
  if (alert.id === "lethal-attack") {
    return '<div class="lamp-battle-alert is-lethal' + entering + '" data-alert="lethal-attack" role="alert">' +
      '<span class="lamp-battle-alert-label">' + T(alert.label) + "</span></div>";
  }
  return '<div class="lamp-battle-alert' + entering + '" data-alert="' + alert.id +
    '" style="display:flex;align-items:center;gap:7px;margin:0 0 8px;padding:7px 8px;' +
    'background:#0b4375;color:#fff;border:2px solid #d6253d;box-shadow:3px 3px 0 #071c2a;' +
    'border-radius:0;font-family:inherit;font-size:12px;line-height:1.35">' +
    '<span class="lamp-battle-alert-label" style="flex:0 0 auto;background:#d6253d;color:#fff;border:2px solid #fff;' +
    'padding:1px 5px;font-weight:bold;border-radius:0">' + T(alert.label) + '</span>' +
    '<span>' + T(alert.text) + "</span></div>";
}

/* ============================================================
 * 3. 營火祝福與地圖氣泡互動
 * ============================================================ */
function applyLampCampfireBlessing(choice) {
  if (!run) return false;
  const key = String(run.cycle || 1) + ":" + String(run.layer) + ":" + String(run.nodeIndex);
  const claims = run.lampCampfireClaims || (run.lampCampfireClaims = {});
  if (claims[key]) return false;
  let message = "";
  if (choice === "shield") {
    run.lampNextBattleShield = (run.lampNextBattleShield || 0) + 15;
    message = "借一盞提燈：下場戰鬥開局護盾 +15";
  } else if (choice === "upgrade") {
    if (!Array.isArray(run.deck) || !run.deck.length || typeof upgradeCard !== "function") return false;
    const index = Math.floor(Math.random() * run.deck.length);
    const card = run.deck[index];
    if (!card) return false;
    upgradeCard(card);
    message = "擦亮卡片：" + cardName(card) + " ★+1";
  } else if (choice === "gold") {
    run.gold = (run.gold || 0) + 25;
    message = "討零用錢：獲得 25 金幣";
  } else {
    return false;
  }
  claims[key] = choice;
  log("燈燈營火奇遇：" + message);
  updateHud();
  return true;
}

function applyLampNextBattleShield() {
  const amount = Math.max(0, lampNumber(run && run.lampNextBattleShield, 0));
  if (!amount || !battle) return 0;
  battle.shield = Math.max(0, lampNumber(battle.shield, 0)) + amount;
  run.lampNextBattleShield = 0;
  if (typeof renderBattle === "function") renderBattle({ deferHints: true });
  return amount;
}

let lampCampfireOverlay = null;
function chooseLampCampfireBlessing(choice) {
  if (typeof isDeckDrawerPopupClosing === "function" && isDeckDrawerPopupClosing(lampCampfireOverlay)) return false;
  if (!applyLampCampfireBlessing(choice)) return false;
  const overlay = lampCampfireOverlay;
  lampCampfireOverlay = null;
  const finish = () => {
    pokeLamp(document.getElementById("lamp-map-sprite"));
    if (typeof finishNode === "function") finishNode();
  };
  if (overlay && typeof closeDeckDrawerPopup === "function") {
    const panel = overlay.querySelector ? overlay.querySelector(".lamp-campfire-panel") : null;
    closeDeckDrawerPopup(overlay, panel, finish, { remove: true });
  } else {
    if (overlay && overlay.remove) overlay.remove();
    finish();
  }
  return true;
}

function openLampCampfire() {
  if (lampCampfireOverlay) {
    if (typeof discardDeckDrawerPopup === "function") discardDeckDrawerPopup(lampCampfireOverlay);
    else if (lampCampfireOverlay.remove) lampCampfireOverlay.remove();
  }
  const overlay = document.createElement("div");
  overlay.id = "lamp-campfire-overlay";
  overlay.className = "lamp-campfire-overlay lamp-campfire-page";
  // 獨立頁面頂部狀態列（層數／AP／金幣／牌組）
  const statusBar = document.createElement("div");
  statusBar.className = "shrine-page-status";
  statusBar.innerHTML = `<span>樓層 ${(run.layer || 0) + 1}</span>` +
    `<span>AP ${run.act ?? 0} / ${run.maxAct || CONFIG.playerMaxAct || 50}</span>` +
    `<span>金幣 ${run.gold || 0} G</span>` +
    `<span>牌組 ${run.deck.length} 張</span>`;
  overlay.appendChild(statusBar);
  const panel = document.createElement("section");
  panel.className = "lamp-campfire-panel";
  const mascot = document.createElement("div");
  mascot.className = "lamp-campfire-mascot";
  mascot.innerHTML = createLampSvg(48);
  const title = document.createElement("h2");
  title.textContent = "燈燈營火奇遇";
  const story = document.createElement("p");
  story.textContent = "「坐下歇一會兒吧！挑一份祝福，帶著暖光繼續上路。」";
  const choices = document.createElement("div");
  choices.className = "lamp-campfire-choices";
  [
    { key: "shield", title: "借一盞提燈", detail: "下場戰鬥開局 +15 護盾" },
    { key: "upgrade", title: "擦亮卡片", detail: "隨機一張牌 ★+1" },
    { key: "gold", title: "討零用錢", detail: "+25G" },
  ].forEach(option => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lamp-campfire-choice";
    const name = document.createElement("strong");
    name.textContent = option.title;
    const detail = document.createElement("span");
    detail.textContent = option.detail;
    button.appendChild(name);
    button.appendChild(detail);
    button.onclick = () => chooseLampCampfireBlessing(option.key);
    choices.appendChild(button);
  });
  panel.appendChild(mascot);
  panel.appendChild(title);
  panel.appendChild(story);
  panel.appendChild(choices);
  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  lampCampfireOverlay = overlay;
  if (typeof openDeckDrawerPopup === "function") openDeckDrawerPopup(overlay, panel);
  return overlay;
}

let lampMapVariant = 0;
let lampMapBubbleOpen = true;
let lampLoadoutId = "01";
let lampLoadoutVariant = 0;
let lampMapDialogueId = "";

function renderLampMapDialogue(dialogue) {
  const line = dialogue || getLampDialogue(getLampRunState(lampMapVariant));
  const bubble = document.getElementById("lamp-map-message");
  const sprite = document.getElementById("lamp-map-sprite");
  const T = (text) => typeof I18N !== "undefined" && I18N ? I18N.t(text) : text;
  if (bubble) {
    delete bubble.__zh;
    bubble.textContent = T("燈燈：「" + line.text + "」");
  }
  if (sprite && !sprite.innerHTML) sprite.innerHTML = createLampSvg(48);
  lampMapDialogueId = line.id;
  lampMapBubbleOpen = true;
  if (bubble && bubble.classList) bubble.classList.remove("is-hidden");
  return line;
}

function updateLampMap() {
  return renderLampMapDialogue(getLampDialogue(getLampRunState(lampMapVariant)));
}

function cycleLampMapDialogue() {
  lampMapVariant++;
  lampMapBubbleOpen = true;
  const line = updateLampMap();
  pokeLamp(document.getElementById("lamp-map-sprite"));
  return line;
}

function toggleLampMapBubble() {
  lampMapBubbleOpen = true;
  renderLampMapDialogue();
  return lampMapBubbleOpen;
}

/* ============================================================
 * 4. 流派點評、戰報復盤與統計追蹤掛載
 * ============================================================ */
function getLampLoadoutDialogue(loadout, variant) {
  const id = loadout && loadout.id ? String(loadout.id) : "01";
  const lines = LAMP_LOADOUT_LINES[id] || LAMP_LOADOUT_LINES["01"];
  return { id, text: lampPick(lines, variant) };
}

function renderLampLoadoutComment(loadout, variant) {
  const line = getLampLoadoutDialogue(loadout, variant);
  const comment = document.getElementById("lamp-loadout-comment");
  const sprite = document.getElementById("lamp-loadout-sprite");
  if (comment) {
    delete comment.__zh;
    comment.textContent = "燈燈：「" + line.text + "」";
    if (typeof I18N !== "undefined" && typeof I18N.apply === "function") I18N.apply(comment);
  }
  if (sprite && !sprite.innerHTML) sprite.innerHTML = createLampSvg(36);
  lampLoadoutId = line.id;
  return line;
}

function cycleLampLoadoutComment() {
  lampLoadoutVariant++;
  const line = renderLampLoadoutComment(starterLoadoutById(lampLoadoutId), lampLoadoutVariant);
  pokeLamp(document.getElementById("lamp-loadout-sprite"));
  return line;
}

function getLampReportDialogue(state, variant) {
  const s = state || {};
  const won = s.won === true;
  const hp = lampNumber(s.hp, lampNumber(s.act, Infinity));
  const fusions = Math.max(0, lampNumber(s.fusionCount, 0));
  const cycle = Math.max(1, lampNumber(s.cycle, 1));
  let category;
  if (won && (s.comeback === true || hp <= 25)) category = "clutch";
  else if (fusions >= 5) category = "fusion";
  else if (cycle >= 2) category = "deep";
  else if (!won) category = "loss";
  else category = "clear";
  const line = lampPick(LAMP_REPORT_LINES[category], variant == null ? s.variant : variant);
  return { id: category, tag: line.tag, text: line.text };
}

function renderLampReport(screen, state, variant) {
  const report = getLampReportDialogue(state, variant);
  const tag = document.getElementById("lamp-" + screen + "-report-tag");
  const quote = document.getElementById("lamp-" + screen + "-report-text");
  const sprite = document.getElementById("lamp-" + screen + "-report-sprite");
  const host = document.getElementById("lamp-" + screen + "-report");
  if (tag) tag.textContent = report.tag;
  if (quote) quote.textContent = "「" + report.text + "」";
  if (sprite) {
    if (!sprite.innerHTML) sprite.innerHTML = createLampSvg(48);
    sprite.onclick = () => {
      pokeLamp(sprite);
      renderLampReport(screen, state, (variant || 0) + 1);
    };
  }
  if (host && host.classList) host.classList.remove("hidden");
  return report;
}

function getLampRunReportState(won) {
  const currentRun = (typeof run !== "undefined" && run) ? run : {};
  const stats = currentRun.lampStats || {};
  const currentBattle = (typeof battle !== "undefined" && battle) ? battle : {};
  return {
    won: won === true,
    hp: currentRun.act,
    cycle: currentRun.cycle,
    depth: Math.max(1, lampNumber(currentRun.layer, 0) + 1),
    fusionCount: stats.fusions,
    comeback: won === true && (!!currentBattle.lastStandUsed || lampNumber(currentRun.act, Infinity) <= 25),
  };
}

function renderLampRunReport(screen, won) {
  return renderLampReport(screen, getLampRunReportState(won));
}

function ensureLampStats() {
  if (typeof run === "undefined" || !run) return null;
  if (!run.lampStats || typeof run.lampStats !== "object") run.lampStats = { fusions: 0 };
  if (!Number.isFinite(Number(run.lampStats.fusions))) run.lampStats.fusions = 0;
  return run.lampStats;
}

function recordLampFusions(beforeDeckLength) {
  const stats = ensureLampStats();
  const after = (typeof run !== "undefined" && run && Array.isArray(run.deck)) ? run.deck.length : beforeDeckLength;
  const count = Math.max(0, beforeDeckLength - after);
  if (stats && count) stats.fusions += count;
}

function installLampTracking() {
  ensureLampStats();
  if (typeof initRunState === "function" && !initRunState.lampCompanionWrapped) {
    const originalInitRunState = initRunState;
    const wrappedInitRunState = function () {
      const result = originalInitRunState.apply(this, arguments);
      if (typeof run !== "undefined" && run) {
        run.lampStats = { fusions: 0 };
        run.lampTradeUsedLayers = {};
        run.lampTradePending = null;
        run.lampCampfireClaims = {};
        run.lampNextBattleShield = 0;
      }
      return result;
    };
    wrappedInitRunState.lampCompanionWrapped = true;
    initRunState = wrappedInitRunState;
  }
  if (typeof tryFieldMerge === "function" && !tryFieldMerge.lampCompanionWrapped) {
    const originalFieldMerge = tryFieldMerge;
    const wrappedFieldMerge = function () {
      const before = (typeof run !== "undefined" && run && Array.isArray(run.deck)) ? run.deck.length : 0;
      const result = originalFieldMerge.apply(this, arguments);
      recordLampFusions(before);
      return result;
    };
    wrappedFieldMerge.lampCompanionWrapped = true;
    tryFieldMerge = wrappedFieldMerge;
  }
  if (typeof mergeDeckCards === "function" && !mergeDeckCards.lampCompanionWrapped) {
    const originalDeckMerge = mergeDeckCards;
    const wrappedDeckMerge = function () {
      const before = (typeof run !== "undefined" && run && Array.isArray(run.deck)) ? run.deck.length : 0;
      const result = originalDeckMerge.apply(this, arguments);
      recordLampFusions(before);
      return result;
    };
    wrappedDeckMerge.lampCompanionWrapped = true;
    mergeDeckCards = wrappedDeckMerge;
  }
  if (typeof startBattle === "function" && !startBattle.lampCompanionWrapped) {
    const originalStartBattle = startBattle;
    const wrappedStartBattle = function () {
      const result = originalStartBattle.apply(this, arguments);
      if (run && run.lampNextBattleShield) applyLampNextBattleShield();
      return result;
    };
    wrappedStartBattle.lampCompanionWrapped = true;
    startBattle = wrappedStartBattle;
  }
}

function mountLampCompanion() {
  const mapSprite = document.getElementById("lamp-map-sprite");
  if (mapSprite) {
    mapSprite.innerHTML = createLampSvg(48);
    mapSprite.onclick = cycleLampMapDialogue;
  }
  const loadoutSprite = document.getElementById("lamp-loadout-sprite");
  if (loadoutSprite) {
    loadoutSprite.innerHTML = createLampSvg(36);
    loadoutSprite.onclick = cycleLampLoadoutComment;
  }
  renderLampLoadoutComment(
    typeof starterLoadoutById === "function" ? starterLoadoutById(lampLoadoutId) : null);
  updateLampMap();
}

installLampTracking();
mountLampCompanion();
