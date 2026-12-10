"use strict";

/* ============================================================
 * 【開局起手三選一】v1.8.x
 *   10 套配置池：開局（點「開始遊戲」後、進第 1 層地圖前）隨機抽 3 套橫向並排，
 *   玩家選 1 套後才套用 HP／金幣／手牌上限／牌組與起手聖物；放牌數不限。
 *   自動化測試或缺少彈窗節點時一律直接套 01 標準配置（不卡流程）。
 * ============================================================ */

// 牌組模板小工具：數字卡固定點數、機制／功能卡可帶等級（★）
function _ldNum(v) { return { type: "number", min: v, max: v }; }
function _ldMech(k, lvl) { return { type: "mech", mech: k, level: lvl || 0 }; }
function _ldFunc(k, lvl) { return { type: "func", func: k, level: lvl || 0 }; }

const STARTER_LOADOUTS = [
  {
    id: "01", name: "標準冒險者", hp: 100, handBase: 5, gold: 60,
    relic: { id: "compass", name: "旅人指南針", icon: "compass", desc: "首場戰鬥額外掉落 1 張自選強化卡" },
    deck: [_ldNum(3), _ldNum(4), _ldNum(4), _ldNum(5), _ldNum(5), _ldNum(6),
      _ldMech("clover", 4), _ldFunc("block"), _ldMech("berserk"), _ldMech("berserk"), _ldMech("chain", 3)],
  },
  {
    id: "02", name: "熔爐工匠", hp: 95, handBase: 5, gold: 50,
    relic: { id: "tongs", name: "餘燼火鉗", icon: "tongs", desc: "每次戰地熔合的真傷濺射額外 +2" },
    deck: [_ldNum(2), _ldNum(2), _ldNum(3), _ldNum(3), _ldNum(4), _ldNum(4),
      _ldMech("boost", 2), _ldMech("boost", 2), _ldMech("chain", 2), _ldFunc("block")],
  },
  {
    id: "03", name: "狙擊賭徒", hp: 85, handBase: 5, gold: 75,
    relic: { id: "scope", name: "精密準星", icon: "scope", desc: "當回合只打 1 張數字牌時，觸發狙擊 ×1.5" },
    deck: [_ldNum(6), _ldNum(7), _ldNum(8),
      _ldFunc("pierce"), _ldFunc("expose"), _ldMech("berserk"), _ldFunc("block"), _ldMech("chain", 3)],
  },
  {
    id: "04", name: "極簡苦行者", hp: 80, handBase: 5, gold: 40,
    relic: { id: "beads", name: "空明念珠", icon: "beads", desc: "牌庫總數 ≤ 10 張時，所有傷害額外 ×1.25" },
    deck: [_ldNum(4), _ldNum(4), _ldNum(5), _ldNum(5),
      _ldMech("berserk"), _ldMech("chain", 4), _ldFunc("block"), _ldMech("clover", 4)],
  },
  {
    id: "05", name: "血怒狂戰士", hp: 110, handBase: 5, gold: 50,
    relic: { id: "shard", name: "碎裂戰徽", icon: "shard", desc: "HP ≤ 50% 時常駐不屈 ×1.5；戰鬥勝利不自動回血" },
    deck: [_ldNum(5), _ldNum(5), _ldNum(6), _ldNum(7),
      _ldMech("berserk"), _ldMech("berserk"), _ldMech("berserk"), _ldMech("berserk"),
      _ldFunc("lifesteal"), _ldFunc("expose"), _ldFunc("block")],
  },
  {
    id: "06", name: "鍊金複製師", hp: 90, handBase: 5, gold: 55,
    relic: { id: "crucible_twin", name: "雙生坩堝", icon: "crucible_twin", desc: "每回合首張打出的數字牌，自動複製一張同點卡到手牌" },
    deck: [_ldNum(2), _ldNum(3), _ldNum(3), _ldNum(4), _ldNum(5),
      _ldMech("chain", 3), _ldMech("chain", 3), _ldMech("clover", 3), _ldFunc("block")],
  },
  {
    id: "07", name: "重裝堡壘騎士", hp: 120, handBase: 5, gold: 45,
    relic: { id: "bulwark", name: "塔盾紋章", icon: "bulwark", desc: "回合結束時保留 50% 未消耗格擋，並反彈等量傷害" },
    deck: [_ldNum(3), _ldNum(3), _ldNum(4), _ldNum(4), _ldNum(5),
      _ldFunc("block"), _ldFunc("block"), _ldMech("altar"), _ldFunc("expose")],
  },
  {
    id: "08", name: "時空過載術士", hp: 85, handBase: 5, gold: 50,
    relic: { id: "hourglass", name: "裂隙沙漏", icon: "hourglass", desc: "單回合打出 ≥ 4 張牌時，立刻觸發一次額外融合判定（每回合限觸發 1 次）" },
    deck: [_ldNum(1), _ldNum(2), _ldNum(2), _ldNum(3), _ldNum(3), _ldNum(4),
      _ldMech("chain", 2), _ldMech("chain", 2), _ldFunc("pierce"), _ldFunc("block")],
  },
  {
    id: "09", name: "黃金賞金獵人", hp: 95, handBase: 5, gold: 120,
    relic: { id: "scale", name: "貪婪天平", icon: "scale", desc: "每持有 50G，所有攻擊基礎點數 +1（上限 +6）" },
    deck: [_ldNum(3), _ldNum(4), _ldNum(5), _ldNum(5), _ldNum(6),
      _ldMech("clover", 5), _ldFunc("expose"), _ldMech("berserk"), _ldFunc("block")],
  },
  {
    id: "10", name: "混沌變異體", hp: 90, handBase: 5, gold: 66,
    relic: { id: "cube", name: "萬花魔方", icon: "cube", desc: "每回合開始時手牌數字隨機 ±2，且熔合真傷額外 +4" },
    deck: [_ldNum(1), _ldNum(3), _ldNum(5), _ldNum(7), _ldNum(8),
      _ldMech("berserk"), _ldFunc("pierce"), _ldMech("chain", 4), _ldMech("boost", 3)],
  },
];

const STARTER_LOADOUT_DEFAULT = "01";

function starterLoadoutById(id) {
  for (const lo of STARTER_LOADOUTS) if (lo.id === id) return lo;
  return null;
}

// 從 10 套隨機抽 n 套（不重複；不足時回傳全部）
function rollStarterLoadouts(n) {
  const pool = STARTER_LOADOUTS.map(lo => lo.id);
  return shuffle(pool).slice(0, Math.max(1, Math.min(n || 3, pool.length)));
}

// 套用配置：HP／金幣／手牌上限／牌組／起手聖物
function applyStarterLoadout(id) {
  const lo = starterLoadoutById(id) || starterLoadoutById(STARTER_LOADOUT_DEFAULT);
  run.loadoutId = lo.id;
  run.handBase = lo.handBase;
  run.playLimit = null;
  run.gold = lo.gold;
  const maxAct = Math.max(1, Math.round((CONFIG.playerMaxAct || 50) * lo.hp / 100));
  run.maxAct = maxAct;
  run.act = maxAct;
  run.deck = lo.deck.map(t => {
    const tpl = Object.assign({}, t);
    const lvl = tpl.level || 0;
    delete tpl.level;
    return makeCard(tpl, lvl);
  });
  run.relics = [];
  run.compassUsed = false;
  run.pendingForge = false;
  if (typeof grantRelic === "function") grantRelic(lo.relic.id);
  if (typeof updateHud === "function") updateHud();
  return lo;
}

/* ---- 三選一彈窗 ---- */
let _loadoutChoices = [];
let _loadoutPick = "";

function loadoutDeckTilesHtml(lo) {
  return lo.deck.map(t => {
    const card = makeCard(Object.assign({}, t), t.level || 0);
    return miniCardTileHtml(card, "loadout-tile");
  }).join("");
}

function miniCardTileHtml(card, variant) {
  const tileVariant = variant || "loadout-tile";
  const name = card.type === "number"
    ? String(card.value != null ? card.value : card.min)
    : String(cardName(card));
  const badge = card.type === "mech" && typeof mechBadgeText === "function"
    ? mechBadgeText(card).replace(/×/g, "x")
    : (card.level ? "★" + card.level : "");
  const green = card.type === "mech" && typeof GREEN_MECHS !== "undefined" && GREEN_MECHS.includes(card.mech)
    ? " green"
    : "";
  return '<div class="compact-card-tile ' + tileVariant + ' compact-card-tile-' + card.type + green + '">' +
    '<span class="compact-card-name">' + name + "</span>" +
    (badge ? '<span class="compact-card-tag">' + badge + "</span>" : "") +
    "</div>";
}

function loadoutCardHtml(lo) {
  return '<div class="loadout-card" data-loadout="' + lo.id + '">' +
    '<div class="loadout-name">' + lo.id + ". " + lo.name +
      (lo.id === _loadoutPick ? '<span class="loadout-picked-tag">✔ 已選定</span>' : "") + "</div>" +
    '<div class="loadout-stats">' +
      '<span class="loadout-stat">HP ' + lo.hp + " / " + lo.hp + "</span>" +
      '<span class="loadout-stat">手牌 ' + lo.handBase + " · 不限放牌數</span>" +
      '<span class="loadout-stat">初始 ' + lo.gold + "G</span>" +
    "</div>" +
    '<div class="loadout-split">' +
      '<div class="loadout-relic">' +
        `<span class="loadout-relic-pedestal" aria-hidden="true">${getRelicIconSvg(lo.relic.id || lo.relic.icon)}</span>` +
        '<div class="loadout-relic-name">' + lo.relic.name + "</div>" +
        '<div class="loadout-relic-passive">' + lo.relic.desc + "</div>" +
      "</div>" +
      '<div class="loadout-deck-pane">' +
        '<div class="loadout-deck-label">起始牌組（共 ' + lo.deck.length + " 張）</div>" +
        '<div class="loadout-deck">' + loadoutDeckTilesHtml(lo) + "</div>" +
      "</div>" +
    "</div>" +
  "</div>";
}

function paintLoadoutChoice() {
  const grid = document.getElementById("loadout-grid");
  const title = document.getElementById("loadout-title");
  if (grid) {
    grid.innerHTML = _loadoutChoices.map(id => loadoutCardHtml(starterLoadoutById(id))).join("");
  }
  if (grid && grid.children && grid.children.length) {
    for (let i = 0; i < grid.children.length; i++) {
      const el = grid.children[i];
      if (!el) continue;
      const id = _loadoutChoices[i];
      if (el.setAttribute) el.setAttribute("data-loadout", id);
      // v1.8.x：直接點大方格選取，選中格以金框＋紅框＋「已選定」標籤標示
      if (el.classList) el.classList.toggle("picked", id === _loadoutPick);
    }
  }
  if (title) {
    const lo = starterLoadoutById(_loadoutPick);
    delete title.__zh;
    title.textContent = "目前選定：" + lo.id + ". " + lo.name;
  }
  if (typeof renderLampLoadoutComment === "function") {
    renderLampLoadoutComment(starterLoadoutById(_loadoutPick));
  }
  const modal = document.getElementById("loadout-popup");
  if (modal && typeof I18N !== "undefined" && typeof I18N.apply === "function") {
    I18N.apply(modal);
  }
}

function pickLoadout(id) {
  if (starterLoadoutById(id)) _loadoutPick = id;
  paintLoadoutChoice();
}

function _mountLoadoutScenery(modal) {
  if (!modal || typeof document === "undefined") return;
  const old = modal.querySelector ? modal.querySelector("#loadout-stage-bg, #meta-stage-bg") : null;
  if (old && old.remove) old.remove();
  const deferred = document.getElementById("deferred-meta-modals");
  const scenery = document.getElementById("meta-prep-scenery") ||
    (deferred && deferred.content && deferred.content.querySelector ? deferred.content.querySelector("#meta-prep-scenery") : null);
  if (!scenery || !scenery.content || typeof scenery.content.cloneNode !== "function") return;
  const frag = scenery.content.cloneNode(true);
  const bg = frag.querySelector ? frag.querySelector("#meta-stage-bg") : frag.firstElementChild;
  if (bg) {
    bg.id = "loadout-stage-bg";
    if (bg.classList) bg.classList.add("meta-stage-bg");
    const shape = bg.querySelector ? bg.querySelector("#meta-shaft-gear-shape") : null;
    if (shape) shape.id = "loadout-shaft-gear-shape";
    if (bg.querySelectorAll) {
      bg.querySelectorAll('use[href="#meta-shaft-gear-shape"]').forEach(u => {
        u.setAttribute("href", "#loadout-shaft-gear-shape");
      });
    }
    if (typeof metaTier === "function" && typeof metaDepth === "function") {
      bg.dataset.tier = String(metaTier(metaDepth()));
    }
  }
  if (typeof modal.insertBefore === "function") modal.insertBefore(frag, modal.firstChild || null);
}

function _clearLoadoutScenery(modal) {
  const old = modal && modal.querySelector ? modal.querySelector("#loadout-stage-bg, #meta-stage-bg") : null;
  if (old && old.remove) old.remove();
}

function showLoadoutChoice(onPick) {
  const modal = document.getElementById("loadout-popup");
  if (!modal) { if (typeof onPick === "function") onPick(STARTER_LOADOUT_DEFAULT); return; }
  _mountLoadoutScenery(modal);
  _loadoutChoices = rollStarterLoadouts(3);
  _loadoutPick = _loadoutChoices[0];
  paintLoadoutChoice();
  const grid = document.getElementById("loadout-grid");
  const btn = document.getElementById("loadout-confirm");
  const confirmPick = () => {
    closeDeckDrawerPopup(modal, modal.querySelector(".loadout-box"), () => {
      if (typeof onPick === "function") onPick(_loadoutPick);
      _clearLoadoutScenery(modal);
    });
  };
  const findCard = (e) =>
    (e && e.target && e.target.closest) ? e.target.closest("[data-loadout]") : null;
  if (grid && grid.addEventListener) {
    grid.addEventListener("click", (e) => {
      const t = findCard(e);
      if (t && t.getAttribute) pickLoadout(t.getAttribute("data-loadout"));
    });
    // 雙擊大方格＝直接開局（等同按「確認出發」）
    grid.addEventListener("dblclick", (e) => {
      const t = findCard(e);
      if (t && t.getAttribute) {
        pickLoadout(t.getAttribute("data-loadout"));
        confirmPick();
      }
    });
  }
  if (btn) btn.onclick = confirmPick;
  openDeckDrawerPopup(modal, modal.querySelector(".loadout-box"));
}
