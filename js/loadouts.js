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

function loadoutEscapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ---- 三選一彈窗 ----
let _loadoutChoices = [];
let _loadoutPick = "";
let _loadoutCardPick = {};

function loadoutCardIndex(lo) {
  return _loadoutCardPick[lo.id] ?? Math.max(0, lo.deck.findIndex(card => card.type !== "number"));
}

function loadoutDeckTilesHtml(lo) {
  const selectedIndex = loadoutCardIndex(lo);
  return lo.deck.map((card, index) => miniCardTileHtml(card, "loadout-tile", index, selectedIndex === index)).join("");
}

function miniCardTileHtml(card, variant, cardIndex, selected) {
  const tileVariant = variant || "loadout-tile";
  const low = card.min ?? card.value ?? "?";
  const high = card.max ?? card.value ?? "?";
  const name = card.type === "number"
    ? (numberFace(card) === "🪞" ? pxInlineIcon("mirror") : (low === high ? String(low) : `${low}~${high}`))
    : loadoutEscapeHtml(cardName(card, { source: true }));
  const badge = card.type === "mech" && typeof mechBadgeText === "function"
    ? mechBadgeText(card).replace(/×/g, "x")
    : (card.level ? "★" + card.level : "");
  const green = card.type === "mech" && typeof GREEN_MECHS !== "undefined" && GREEN_MECHS.includes(card.mech)
    ? " green"
    : "";
  const interactive = Number.isInteger(cardIndex);
  const tag = interactive ? "button" : "div";
  // 依卡牌類型與字元長度分級：數字牌用 1／2／3 階，效果卡名用 short／mid／long
  const glyphs = Array.from(name).length;
  const asciiName = /^[\x20-\x7E]+$/.test(name);
  const lenStep = card.type === "number"
    ? (glyphs <= 1 ? "1" : glyphs <= 3 ? "2" : "3")
    : asciiName
      ? (glyphs <= 4 ? "short" : glyphs <= 7 ? "long" : "xlong")
      : (glyphs <= 2 ? "short" : glyphs <= 3 ? "mid" : "long");
  const desc = cardPreviewDesc(card);
  const attrs = interactive
    ? ` type="button" data-card-index="${cardIndex}" data-len="${lenStep}" aria-pressed="${selected}" aria-label="${loadoutEscapeHtml(desc.split(" ／ ")[0])}"`
    : ` data-len="${lenStep}" data-desc="${loadoutEscapeHtml(desc)}"`;
  return `<${tag} class="compact-card-tile ${tileVariant} compact-card-tile-${card.type}${green}"${attrs}>` +
    `<span class="compact-card-name">${name}</span>` +
    (badge ? `<span class="compact-card-tag">${loadoutEscapeHtml(badge)}</span>` : "") + `</${tag}>`;
}

function loadoutCardDetailsHtml(card) {
  const description = cardPreviewDesc(card);
  const [heading, ...details] = description.split(" ／ ");
  const name = details.length ? heading : cardPreviewName(card);
  return `<strong>${loadoutEscapeHtml(name)}</strong><p>${loadoutEscapeHtml(details.length ? details.join(" ／ ") : description)}</p>`;
}

function loadoutRosterItemHtml(lo) {
  return `<button type="button" class="loadout-name" data-loadout="${lo.id}" aria-pressed="${lo.id === _loadoutPick}">
    <span class="loadout-roster-title">${lo.id}. ${loadoutEscapeHtml(lo.name)}</span>
    <span class="loadout-roster-relic"><span class="px-inline-icon" aria-hidden="true">${getRelicIconSvg(lo.relic.id || lo.relic.icon)}</span>${loadoutEscapeHtml(lo.relic.name)}</span>
    <span class="loadout-picked-tag" aria-hidden="true">✓</span>
  </button>`;
}

function loadoutCardHtml(lo) {
  const card = lo.deck[loadoutCardIndex(lo)];
  return `<div class="loadout-card" data-loadout="${lo.id}"${lo.id === _loadoutPick ? "" : " hidden"}>
    <header class="loadout-file-head">
      <h2>${lo.id}. ${loadoutEscapeHtml(lo.name)}</h2>
      <div class="loadout-stats"><span class="loadout-stat">HP ${lo.hp} / ${lo.hp}</span><span class="loadout-stat">手牌 ${lo.handBase} · 不限放牌數</span><span class="loadout-stat">初始 ${lo.gold}G</span></div>
    </header>
    <div class="loadout-deck-label">起始牌組（共 ${lo.deck.length} 張）</div>
    <div class="loadout-deck">${loadoutDeckTilesHtml(lo)}</div>
    <div class="loadout-inspection">
      <article class="loadout-inspect-half loadout-inspect-card">
        <div class="loadout-inspect-strip"><span>卡牌說明</span><span aria-hidden="true">½</span></div>
        <div class="loadout-inspect-main" aria-live="polite">${loadoutCardDetailsHtml(card)}</div>
      </article>
      <article class="loadout-inspect-half loadout-inspect-relic">
        <div class="loadout-inspect-strip"><span>起手聖物</span><span aria-hidden="true">½</span></div>
        <div class="loadout-inspect-main"><span class="px-inline-icon loadout-relic-glyph" aria-hidden="true">${getRelicIconSvg(lo.relic.id || lo.relic.icon)}</span>
          <strong>${loadoutEscapeHtml(lo.relic.name)}</strong><p>${loadoutEscapeHtml(lo.relic.desc)}</p></div>
      </article>
    </div>
  </div>`;
}

function paintLoadoutChoice() {
  const grid = document.getElementById("loadout-grid");
  const title = document.getElementById("loadout-title");
  if (grid) {
    const choices = _loadoutChoices.map(starterLoadoutById);
    grid.innerHTML = `<div class="loadout-roster" role="group" aria-label="流派選擇">${choices.map(loadoutRosterItemHtml).join("")}</div>
      <div class="loadout-files">${choices.map(loadoutCardHtml).join("")}</div>`;
  }
  const lo = starterLoadoutById(_loadoutPick);
  if (title && lo) title.textContent = "目前選定：" + lo.id + ". " + lo.name;
  if (lo && typeof renderLampLoadoutComment === "function") renderLampLoadoutComment(lo);
  const modal = document.getElementById("loadout-popup");
  if (modal && typeof I18N !== "undefined" && typeof I18N.apply === "function") {
    I18N.apply(modal);
  }
}

function pickLoadout(id) {
  if (!starterLoadoutById(id)) return;
  _loadoutPick = id;
  // 只切換名冊與檔案的狀態，保留各套組已選的卡牌與焦點。
  const grid = document.getElementById("loadout-grid");
  grid?.querySelectorAll(".loadout-name").forEach(el => {
    el.setAttribute("aria-pressed", String(el.dataset.loadout === id));
  });
  if (typeof window !== "undefined" && window.innerWidth < 1024) {
    const picked = grid?.querySelector('.loadout-name[aria-pressed="true"]');
    if (picked && typeof picked.scrollIntoView === "function") {
      picked.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }
  grid?.querySelectorAll(".loadout-card").forEach(el => {
    el.hidden = el.dataset.loadout !== id;
  });
  const lo = starterLoadoutById(id);
  const title = document.getElementById("loadout-title");
  if (title && lo) title.textContent = "目前選定：" + lo.id + ". " + lo.name;
  if (lo && typeof renderLampLoadoutComment === "function") renderLampLoadoutComment(lo);
  const modal = document.getElementById("loadout-popup");
  if (modal && typeof I18N !== "undefined" && typeof I18N.apply === "function") I18N.apply(modal);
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
  _loadoutCardPick = {};
  paintLoadoutChoice();
  const grid = document.getElementById("loadout-grid");
  const btn = document.getElementById("loadout-confirm");
  if (btn) btn.onclick = () => {
    const id = _loadoutPick;
    closeDeckDrawerPopup(modal, modal.querySelector(".loadout-box"), () => {
      if (typeof onPick === "function") onPick(id);
      _clearLoadoutScenery(modal);
    });
  };
  // 原生按鈕會將 Enter 和 Space 轉成 click；每次開啟只保留一組事件。
  if (grid) grid.onclick = (event) => {
    const target = event.target;
    const option = target.closest?.(".loadout-name, .loadout-card");
    if (!option) return;
    const id = option.getAttribute("data-loadout");
    const tile = target.closest?.("[data-card-index]");
    if (tile) {
      const index = Number(tile.getAttribute("data-card-index"));
      const card = starterLoadoutById(id)?.deck[index];
      if (!card) return;
      const wasSelected = _loadoutPick === id;
      const same = _loadoutCardPick[id] === index;
      _loadoutCardPick[id] = index;
      // 尚未選定：點卡牌也優先選定流派（不重建 DOM，保留過渡動畫）。
      if (!wasSelected) pickLoadout(id);
      if (same && wasSelected) return;
      option.querySelectorAll("[data-card-index]").forEach(button => {
        button.setAttribute("aria-pressed", String(button === tile));
      });
      const detail = option.querySelector(".loadout-inspect-card .loadout-inspect-main");
      if (detail) {
        detail.innerHTML = loadoutCardDetailsHtml(card);
        if (typeof I18N !== "undefined") I18N.apply(detail);
        // 重播說明內容的微上浮淡入動畫。
        detail.classList.remove("is-detail-in");
        void detail.offsetWidth;
        detail.classList.add("is-detail-in");
      }
      return;
    }
    if (_loadoutPick === id) return;
    pickLoadout(id);
    if (option.matches(".loadout-name")) option.focus({ preventScroll: true });
  };
  openDeckDrawerPopup(modal, modal.querySelector(".loadout-box"));
}
