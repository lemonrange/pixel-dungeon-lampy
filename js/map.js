"use strict";

/* ============================================================
 * 【地圖、畫面切換與電梯背景（map.js）】
 *   1. 地圖生成與節點圖查詢
 *   2. 抽屜彈窗、返回標題清理與電梯視覺引擎
 *   3. 畫面切換（showScreen）、視窗縮放（fitScale）與 HUD
 *   4. 唯讀牌組／流派／聖物查閱彈窗
 *   5. 地圖繪製與節點進入／完成
 * ============================================================ */

/* ============================================================
 * 1. 地圖生成與節點圖查詢
 * ============================================================ */
function pickNodeType(layer, layerCount) {
  if (layer === layerCount - 1) return "boss";
  if (layer === 0) return "battle";                 // 第一層固定普通戰鬥
  const r = Math.random();
  if (layer === layerCount - 2) {
    // Boss 前一層給補給：休息／鍛造爐／聖泉，少數競技場（高風險高報酬）
    if (r < 0.08) return "lamp-campfire";
    if (r < 0.40) return "rest";
    if (r < 0.65) return "forge";
    if (r < 0.90) return "shrine";
    return "arena";
  }
  if (r < 0.035) return "lamp-campfire";
  if (r < 0.5) return "battle";
  if (r < 0.72) return "elite";
  // 原商店節點的 15%：10% 分給三個特殊節點，5% 還給商店
  // （v1.6.1 修復：商店節點曾整個移除，商店畫面因此沒有任何入口、
  //   金幣回收站／刪牌／熔合／★+2 直升／永久強化全部不可達）
  if (r < 0.77) return "forge";
  if (r < 0.82) return "shrine";
  if (r < 0.87) return "arena";
  if (r < 0.92) return "shop";
  return "rest";
}

function generateMap() {
  const layout = CONFIG.mapLayout;
  const map = layout.map((count, layer) =>
    Array.from({ length: count }, () => ({ type: pickNodeType(layer, layout.length), links: [] }))
  );

  // 連線：每個節點連到下一層 1~2 個節點
  for (let l = 0; l < map.length - 1; l++) {
    const from = map[l], to = map[l + 1];
    from.forEach((node, i) => {
      const center = Math.round(i * (to.length - 1) / Math.max(1, from.length - 1));
      const targets = new Set([center]);
      if (Math.random() < 0.55 && to.length > 1) {
        const alt = center + (Math.random() < 0.5 ? -1 : 1);
        targets.add(Math.max(0, Math.min(to.length - 1, alt)));
      }
      node.links = [...targets].sort((a, b) => a - b);
    });
    // 確保下一層每個節點都至少有一條入邊
    to.forEach((_, j) => {
      if (!from.some(n => n.links.includes(j))) {
        const i = Math.round(j * (from.length - 1) / Math.max(1, to.length - 1));
        from[i].links.push(j);
      }
    });
  }
  return map;
}

function nodePos(layer, index, layerCount, count) {
  const W = 440, H = 430;
  const x = (index + 1) / (count + 1) * W;
  const y = (layer + 0.6) / layerCount * H;
  return { x, y };
}

// 這個節點是否走過（run.path 記錄實際走過的路徑）
function isNodeDone(layer, index) {
  return (run.path || []).some(p => p.layer === layer && p.index === index);
}

// 這條連線是否走過（前後兩個節點都在路徑上且相鄰）
function isLinkPassed(layer, from, to) {
  const path = run.path || [];
  for (let k = 0; k < path.length - 1; k++) {
    if (path[k].layer === layer && path[k].index === from &&
        path[k + 1].layer === layer + 1 && path[k + 1].index === to) {
      return true;
    }
  }
  return false;
}

/* ============================================================
 * 2. 抽屜彈窗、返回標題清理與電梯視覺引擎
 * ============================================================ */
const SCREENS = ["title", "map", "battle", "reward", "shop", "rest", "deck", "cycle", "end"];
// 立即切換 active（不播溶解轉場）——初始畫面與測試用
let desiredScreen = null;   // 最後要求的畫面（過時轉場不覆蓋）
function deckDrawerReducedMotion() {
  if (typeof __test !== "undefined" && !__test.runDrawerTimers) return true;
  const quick = typeof OPTIONS !== "undefined" &&
    (OPTIONS.settlement === "quick" || OPTIONS.reducedMotion === true);
  const media = typeof window !== "undefined" && typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return quick || media;
}

// A fold owns its geometry; its contents remain mounted while it closes.
function setUiFoldOpen(drawer, open, toggle) {
  const hidden = String(!open);
  if (drawer.getAttribute("aria-hidden") !== hidden) {
    drawer.classList.toggle("ui-fold-static", deckDrawerReducedMotion());
    drawer.classList.toggle("expanded", open);
    drawer.classList.toggle("collapsed", !open);
    drawer.toggleAttribute("inert", !open);
    drawer.setAttribute("aria-hidden", hidden);
  }
  const expanded = String(open);
  if (toggle && toggle.getAttribute("aria-expanded") !== expanded) {
    toggle.setAttribute("aria-expanded", expanded);
  }
}

function deckDrawerDuration(direction) {
  if (deckDrawerReducedMotion()) return 1;
  return direction === "out" ? 140 : 220;
}

function deckDrawerState(overlay) {
  if (!overlay.__deckDrawerState) {
    overlay.__deckDrawerState = { token: 0, timer: null, closing: false, open: false };
  }
  return overlay.__deckDrawerState;
}

function openDeckDrawerPopup(overlay, content, options) {
  if (!overlay) return false;
  const opts = options || {};
  content = content || overlay;
  const state = deckDrawerState(overlay);
  const isHidden = overlay.classList && overlay.classList.contains("hidden");
  if (state.open && !state.closing && !isHidden && !opts.force) return true;
  if (state.timer) clearTimeout(state.timer);
  if (state.entryHandler && state.entryContent && state.entryContent.removeEventListener) {
    state.entryContent.removeEventListener("animationend", state.entryHandler);
  }
  state.entryHandler = null;
  state.entryContent = null;
  state.timer = null;
  state.token++;
  state.closing = false;
  state.open = true;

  const outDuration = deckDrawerDuration("out");
  if (overlay !== content && overlay.style && overlay.style.setProperty &&
      opts.backdrop !== false) {
    overlay.style.setProperty("--deck-drawer-out-duration", outDuration + "ms");
  }
  if (overlay.classList) {
    overlay.classList.remove("hidden");
    if (overlay !== content && opts.backdrop !== false) {
      const alreadyOpen = overlay.classList.contains("deck-drawer-open");
      overlay.classList.add("deck-drawer-backdrop");
      if (!alreadyOpen && overlay.offsetWidth !== undefined) void overlay.offsetWidth;
      overlay.classList.add("deck-drawer-open");
    }
  }
  if (content.classList) {
    content.classList.add("deck-drawer-popup");
    content.classList.remove("is-entering", "is-leaving");
  }
  const inDuration = deckDrawerDuration("in");
  if (content.style && content.style.setProperty) {
    content.style.setProperty("--deck-drawer-in-duration", inDuration + "ms");
    content.style.setProperty("--deck-drawer-out-duration", outDuration + "ms");
  }
  if (content.offsetWidth !== undefined) void content.offsetWidth;
  const token = state.token;
  const onEntryEnd = event => {
    if (event && event.target !== content) return;
    if (content.removeEventListener) content.removeEventListener("animationend", onEntryEnd);
    if (state.entryHandler === onEntryEnd) {
      state.entryHandler = null;
      state.entryContent = null;
    }
    if (state.token === token && !state.closing && content.classList) {
      content.classList.remove("is-entering");
    }
  };
  if (content.addEventListener) {
    state.entryHandler = onEntryEnd;
    state.entryContent = content;
    content.addEventListener("animationend", onEntryEnd);
  }
  if (content.classList) content.classList.add("is-entering");
  return true;
}

function isDeckDrawerPopupClosing(overlay) {
  return !!(overlay && overlay.__deckDrawerState && overlay.__deckDrawerState.closing);
}

function closeDeckDrawerPopup(overlay, content, onClosed, options) {
  if (!overlay) {
    if (typeof onClosed === "function") onClosed();
    return false;
  }
  const state = deckDrawerState(overlay);
  if (state.closing) return false;
  content = content || overlay;
  const opts = options || {};
  if (state.entryHandler && state.entryContent && state.entryContent.removeEventListener) {
    state.entryContent.removeEventListener("animationend", state.entryHandler);
  }
  state.entryHandler = null;
  state.entryContent = null;
  state.closing = true;
  const token = ++state.token;
  if (content.classList) {
    content.classList.remove("is-entering");
    content.classList.add("deck-drawer-popup", "is-leaving");
  }
  if (overlay !== content && overlay.classList) overlay.classList.remove("deck-drawer-open");

  const finishClose = () => {
    if (state.token !== token) return;
    state.timer = null;
    state.closing = false;
    state.open = false;
    if (content.classList) content.classList.remove("is-entering", "is-leaving");
    if (overlay.classList) {
      overlay.classList.remove("deck-drawer-open");
      if (opts.remove && overlay.remove) overlay.remove();
      else overlay.classList.add("hidden");
    } else if (opts.remove && overlay.remove) {
      overlay.remove();
    }
    if (typeof onClosed === "function") onClosed();
  };
  // Keep the main fake-DOM suite synchronous; one focused regression opts into timers.
  if (typeof __test !== "undefined" && !__test.runDrawerTimers) finishClose();
  else state.timer = setTimeout(finishClose, deckDrawerDuration("out"));
  return true;
}

function discardDeckDrawerPopup(overlay, remove = true) {
  if (!overlay) return;
  const state = overlay.__deckDrawerState;
  if (state && state.timer) clearTimeout(state.timer);
  if (state) {
    state.timer = null;
    state.token++;
    state.closing = false;
    state.open = false;
  }
  if (overlay.classList) {
    overlay.classList.remove("deck-drawer-open", "is-entering", "is-leaving");
    overlay.classList.add("hidden");
  }
  if (remove && overlay.remove) overlay.remove();
}

function cleanupReturnToTitle() {
  const gameScreenIds = [
    "screen-map", "screen-battle", "screen-reward", "screen-shop",
    "screen-rest", "screen-deck", "screen-cycle", "screen-end",
    "guide", "guide-arrow", "guide-spotlight",
  ];
  const gameOverlayIds = [
    "card-popup", "relic-popup",
    "deck-overview", "loadout-details", "victory-modal",
  ];
  if (typeof closeOptions === "function") closeOptions();

  if (typeof clearBattleFx === "function") clearBattleFx({ resetFlip: true });
  if (typeof hideFieldFusePreview === "function") hideFieldFusePreview();
  if (typeof hideEnemyAuraPreview === "function") hideEnemyAuraPreview();

  [
    "board", "hand-blue", "hand-red", "fusion-hint-list", "mult-zone-chip-list",
    "splash-breakdown", "log", "side-relic-body", "monster-trait", "monster-avatar",
    "player-avatar", "post-packs", "reward-cards", "shop-items",
    "shop-passives", "deck-list", "map", "guide-text",
    "card-popup-cards", "relic-popup-choices", "deck-overview-list", "victory-modal-summary",
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = "";
  });

  if (typeof document.querySelectorAll === "function") {
    document.querySelectorAll(".dmg-float, .drag-ghost, .fx-bolt, .hit-spark").forEach(el => {
      if (el && el.remove) el.remove();
    });
  }

  gameScreenIds.concat(gameOverlayIds).forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.classList) el.classList.remove("active");
    if (el.style) el.style.display = "none";
  });

  const app = document.getElementById("app");
  let screenTemplate = document.getElementById("deferred-game-screens");
  if (!screenTemplate) {
    screenTemplate = document.createElement("template");
    screenTemplate.id = "deferred-game-screens";
    (app || document.body).appendChild(screenTemplate);
  }
  let overlayTemplate = document.getElementById("deferred-game-overlays");
  if (!overlayTemplate) {
    overlayTemplate = document.createElement("template");
    overlayTemplate.id = "deferred-game-overlays";
    document.body.appendChild(overlayTemplate);
  }
  gameScreenIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      if (screenTemplate.content) screenTemplate.content.appendChild(el);
      else screenTemplate.appendChild(el);
    }
  });
  gameOverlayIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      if (overlayTemplate.content) overlayTemplate.content.appendChild(el);
      else overlayTemplate.appendChild(el);
    }
  });
  const metaTemplate = document.getElementById("deferred-meta-modals");
  if (metaTemplate && metaTemplate.content && metaTemplate.parentNode) {
    metaTemplate.parentNode.insertBefore(metaTemplate.content, metaTemplate);
    metaTemplate.remove();
  }
  if (typeof initTitleEmbers === "function") initTitleEmbers();
}

function activateScreen(name) {
  if (name !== "battle" && typeof cancelDefeatMotion === "function") cancelDefeatMotion();
  const target = document.getElementById("screen-" + name);
  const wasActive = target.classList.contains("active");
  desiredScreen = name;
  SCREENS.forEach(s => {
    const screen = document.getElementById("screen-" + s);
    if (screen) screen.classList.toggle("active", s === name);
  });
  const clearEl = (id) => { const el = document.getElementById(id); if (el) el.innerHTML = ""; };
  if (name !== "map") clearEl("map");
  if (name === "map") {
    syncMapMotionState();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(syncMapWirePositions);
    else syncMapWirePositions();
  }
  if (name !== "shop") { clearEl("shop-items"); clearEl("shop-passives"); }
  // 返回勝利畫面時沿用同一組獎勵，離開升級流程後才清除。
  if (name !== "reward" && !(name === "deck" && run.deckScreenMode === "reward")) clearEl("reward-cards");
  if (name !== "deck") { clearEl("deck-list"); clearEl("forge-confirm"); }
  if (name === "title") {
    if (typeof cleanupReturnToTitle === "function") cleanupReturnToTitle();
    if (typeof renderContinueAdventure === "function") renderContinueAdventure();
  }
  updateHudGold();
  closeHudDiffDropdown();
  if (!wasActive && ["shop", "rest", "reward", "deck", "cycle"].includes(name)) {
    openDeckDrawerPopup(target, target, { backdrop: false, force: true });
  }
  updateLiftScene(name);
  scheduleFitScale();
  if (typeof I18N !== "undefined" && I18N.apply) I18N.apply(document.body);   // 英文模式：切換畫面後補翻譯
}

// 背景電梯：巨塔內部窗景（依輪次／樓層換主題；速度由 liftDrive 平滑換檔，換速不跳格）
let liftLast = { scene: null, tone: null, stopped: null, floor: null };
let liftShiftTimer = null;
let liftDepartTimer = null;
let liftBrakeTimer = null;
let liftPulseTimer = null;

function liftGlobalFloor() {
  const cycle = Math.max(1, (typeof run !== "undefined" && run && run.cycle) || 1);
  const layers = (typeof run !== "undefined" && run && run.map && run.map.length) || CONFIG.mapLayout.length;
  const layer = (typeof run !== "undefined" && run && typeof run.layer === "number") ? run.layer : 0;
  return Math.max(1, (cycle - 1) * layers + Math.max(0, layer) + 1);
}

// 1-3 齒輪鐘樓豎井、4-6 霓虹煉金導管、7-9 懸燈回廊中庭、10 層與 BOSS 熔爐動力核心
function liftSceneFor(floor, boss) {
  if (boss || floor >= 10) return "core";
  if (floor >= 7) return "atrium";
  if (floor >= 4) return "neon";
  return "gear";
}

function setLiftPace(pace) {
  const bg = document.getElementById("bg-lift");
  if (!bg || !bg.setAttribute) return;
  bg.setAttribute("data-pace", pace);
  liftDriveStart();
  if (liftDrive) liftDrive.target = liftReadPace(bg);
}

function settleLiftPace() {
  const node = run && run.map && run.map[run.layer] && run.map[run.layer][run.nodeIndex];
  setLiftPace(node && node.type === "boss" ? "boss" : "cruise");
}

// 系統「減少動態」只在啟動時量一次：liftDriveFrame 每幀都會問，
// 若每幀重建 MediaQueryList（prefers-reduced-motion）會白白多出配置成本
let liftReducedMotionCache = null;

function liftPrefersReducedMotion() {
  if (liftReducedMotionCache !== null) return liftReducedMotionCache;
  liftReducedMotionCache = !!(typeof window !== "undefined" && window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  return liftReducedMotionCache;
}

function liftMotionEnabled() {
  if (typeof __test !== "undefined") return false;
  if (typeof CONFIG !== "undefined" && CONFIG.screenTransition === false) return false;
  if (typeof OPTIONS !== "undefined" && OPTIONS && OPTIONS.transition === false) return false;
  if (liftPrefersReducedMotion()) return false;   // 快取（prefers-reduced-motion）
  if (typeof document !== "undefined") {
    const titleEl = document.getElementById("screen-title");
    if (titleEl && titleEl.classList && titleEl.classList.contains("active")) return false;
  }
  return true;
}

/* ------------------------------------------------------------
 * 視差驅動：CSS 的 --pace 只是速度倍率，實際位移在這裡累積。
 * 換檔時速度平滑逼近目標，因此「低速巡航 → 推進衝刺 → 到站煞車 → 平穩巡航」
 * 不會像切換 animation-duration 那樣跳格。
 * ------------------------------------------------------------ */
const LIFT_TILE_FALLBACK = { tower: 480, far: 400, mid: 640, near: 360, dust: 200 };
const LIFT_BASE_SPEED = { tower: 15, far: 34, mid: 88, near: 168, dust: 50 };
const LIFT_PACE_FALLBACK = { map: .55, cruise: 1, boost: 4.6, boss: 1.5 };
let liftDrive = null;
let liftDriveRaf = 0;

function liftReadPace(bg) {
  if (bg && typeof getComputedStyle === "function") {
    try {
      const v = parseFloat(getComputedStyle(bg).getPropertyValue("--pace"));
      if (Number.isFinite(v) && v > 0) return v;
    } catch (err) { /* 測試沙箱：退回查表 */ }
  }
  const pace = bg && bg.getAttribute ? bg.getAttribute("data-pace") : "";
  return LIFT_PACE_FALLBACK[pace] || 1;
}

function liftReadTile(el, key) {
  if (el && typeof getComputedStyle === "function") {
    try {
      const v = parseFloat(getComputedStyle(el).getPropertyValue("--tile"));
      if (Number.isFinite(v) && v > 0) return v;
    } catch (err) { /* 測試沙箱：退回預設圖磚高度 */ }
  }
  return LIFT_TILE_FALLBACK[key] || 640;
}

function liftDriveStop() {
  if (liftDriveRaf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(liftDriveRaf);
  liftDriveRaf = 0;
  liftDrive = null;
}

function liftDriveFrame(now) {
  const d = liftDrive;
  if (!d || !d.bg) return;
  if (!liftMotionEnabled()) { liftDriveStop(); return; }
  if (!d.last) d.last = now;
  const dt = Math.min(Math.max((now - d.last) / 1000, 0), .05);
  d.last = now;
  let target = d.target;
  if (d.brakeT > 0) {
    d.brakeT -= dt;
    target = .12;
  } else if (d.rampT > 0) {
    // 節點進場停留：目標速度由 boost 一路往上爬（二次曲線＝越接近閘門升得越快）
    d.rampT = Math.max(0, d.rampT - dt);
    const p = d.rampSpan > 0 ? 1 - d.rampT / d.rampSpan : 1;
    target = d.rampFrom + (d.rampTo - d.rampFrom) * p * p;
    if (d.rampT <= 0) d.target = d.rampTo;   // 停在峰值，交給到站煞車收速
  }
  d.cur += (target - d.cur) * Math.min(1, dt * 3.6);
  const k = Math.max(0, d.cur);
  d.layers.forEach(layer => {
    layer.off = (layer.off + LIFT_BASE_SPEED[layer.key] * k * dt) % layer.tile;
    // v1.7.23：位移走 transform（瀏覽器自動提升合成層），不再每幀改 background-position
    // 觸發大面積重繪；圖層上下各留 700px、位移只在 0~tile 環繞，圖磚重複所以接回時無縫。
    layer.el.style.transform = "translate3d(0," + Math.round(layer.off) + "px,0)";
  });
  liftDriveRaf = requestAnimationFrame(liftDriveFrame);
}

function liftDriveStart() {
  if (liftDrive || !liftMotionEnabled()) return;
  if (typeof requestAnimationFrame !== "function") return;
  const bg = document.getElementById("bg-lift");
  if (!bg || typeof bg.querySelector !== "function") return;
  const layers = [];
  Object.keys(LIFT_TILE_FALLBACK).forEach(key => {
    const el = bg.querySelector(".lift-" + key);
    if (el && el.style) layers.push({ key: key, el: el, off: 0, tile: liftReadTile(el, key) });
  });
  if (!layers.length) return;
  liftDrive = { bg: bg, layers: layers, cur: 1, target: liftReadPace(bg), last: 0, brakeT: 0 };
  liftDriveRaf = requestAnimationFrame(liftDriveFrame);
}

// 到站微煞車：速度短暫掉到 0.12 倍再平滑回升（與 CSS .brake 的車廂回彈一起播）
function liftDriveBrake(ms) {
  liftDriveStart();
  if (!liftDrive) return;
  liftDrive.brakeT = Math.max(120, ms || 480) / 1000;
}

function playLiftPulse(kind) {
  const bg = document.getElementById("bg-lift");
  if (!bg || !bg.setAttribute || !liftMotionEnabled() || typeof setTimeout !== "function") return;
  bg.setAttribute("data-pulse", kind);
  if (liftPulseTimer) clearTimeout(liftPulseTimer);
  liftPulseTimer = setTimeout(() => {
    const el = document.getElementById("bg-lift");
    if (el && el.removeAttribute) el.removeAttribute("data-pulse");
    liftPulseTimer = null;
  }, 220);
}

function playLiftBrake() {
  const bg = document.getElementById("bg-lift");
  if (!bg || !bg.classList || !liftMotionEnabled() || typeof setTimeout !== "function") return;
  bg.classList.remove("brake");
  void bg.offsetWidth;
  bg.classList.add("brake");
  if (liftBrakeTimer) clearTimeout(liftBrakeTimer);
  liftBrakeTimer = setTimeout(() => {
    const el = document.getElementById("bg-lift");
    if (el && el.classList) el.classList.remove("brake");
    liftBrakeTimer = null;
  }, 900);
}

function beginLiftTravel() {
  const node = run && run.map && run.map[run.layer] && run.map[run.layer][run.nodeIndex];
  setLiftPace(node && node.type === "boss" ? "boss" : "boost");
}

// 戰鬥／精英／Boss：停留期間電梯持續加速（二次曲線），雙閘閉合前達到峰值
const LIFT_LAUNCH_PEAK = 8;

function beginLiftLaunch(ms) {
  if (!liftMotionEnabled()) return;
  liftDriveStart();
  if (!liftDrive) return;
  const span = Math.max(200, ms || 1500) / 1000;
  liftDrive.rampSpan = span;
  liftDrive.rampT = span;
  liftDrive.rampFrom = liftDrive.target;
  liftDrive.rampTo = Math.max(liftDrive.rampFrom, LIFT_LAUNCH_PEAK);
}

// 換樓層的那一下：一道光掠過窗外
function playLiftPass() {
  const bg = document.getElementById("bg-lift");
  if (!bg || !bg.classList || typeof bg.classList.add !== "function" || !liftMotionEnabled()) return;
  if (typeof setTimeout !== "function") return;
  bg.classList.add("shift");
  if (liftShiftTimer) clearTimeout(liftShiftTimer);
  liftShiftTimer = setTimeout(() => {
    const el = document.getElementById("bg-lift");
    if (el && el.classList && typeof el.classList.remove === "function") el.classList.remove("shift");
    liftShiftTimer = null;
  }, 720);
}

// 離站的那一下：車廂先往下沉再回正
function playLiftDepart() {
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("depart");
  const bg = document.getElementById("bg-lift");
  const sc = bg && bg.querySelector ? bg.querySelector(".lift-scroll") : null;
  if (!sc || !sc.classList || typeof sc.classList.add !== "function" || !liftMotionEnabled()) return;
  if (typeof setTimeout !== "function") return;
  sc.classList.add("depart");
  if (liftDepartTimer) clearTimeout(liftDepartTimer);
  liftDepartTimer = setTimeout(() => {
    const el = document.querySelector ? document.querySelector("#bg-lift .lift-scroll") : null;
    if (el && el.classList && typeof el.classList.remove === "function") el.classList.remove("depart");
    liftDepartTimer = null;
  }, 620);
}

function updateLiftScene(name) {
  const bg = document.getElementById("bg-lift");
  if (!bg) return;
  const hasRun = typeof run !== "undefined" && run;
  const floor = liftGlobalFloor();
  const node = hasRun && run.map && run.map[run.layer] && run.map[run.layer][run.nodeIndex];
  const boss = !!(node && node.type === "boss");
  const scene = liftSceneFor(floor, boss);
  const tone = Math.max(1, Math.min(3, (hasRun && run.cycle) || 1));
  // 未出征的整備、教學和主畫面不沿用上一局的照明。
  const inAdventure = hasRun && run.runId && name !== "title" &&
    !(typeof tutorial !== "undefined" && tutorial?.active);
  const depth = inAdventure ? Number(run.metaDepth) : 0;
  const tier = typeof metaTier === "function" && Number.isFinite(depth)
    ? metaTier(Math.max(0, Math.min(33, depth))) : 0;
  const stopped = name === "battle";
  const arrived = liftLast.floor !== null && liftLast.floor !== floor;
  const leavingStation = liftLast.stopped === true && !stopped;
  const firstStop = stopped && liftLast.stopped !== true;
  bg.setAttribute("data-scene", scene);
  bg.setAttribute("data-tone", String(tone));
  bg.setAttribute("data-tier", String(tier));
  if (name === "title") {
    bg.classList.remove("stopped", "shift", "brake");
    bg.classList.add("is-paused");
    liftDriveStop();
    if (typeof sfx !== "undefined" && sfx.syncAmbience) sfx.syncAmbience(name, scene);
    liftLast = { scene, tone, stopped: false, floor };
    return;
  }
  if (typeof sfx !== "undefined" && sfx.syncAmbience) sfx.syncAmbience(name, scene);
  bg.classList.remove("is-paused");
  bg.classList.toggle("stopped", stopped);
  setLiftPace(name === "map" ? "map" :
    (boss && stopped ? "boss" : (arrived && stopped ? "boost" : "cruise")));
  if (stopped) {
    // 進站就不要再播起步動畫
    const sc = bg.querySelector ? bg.querySelector(".lift-scroll") : null;
    if (sc && sc.classList) sc.classList.remove("depart");
  }
  if (arrived) playLiftPass();
  // 切場到站：煞車回彈（每輪第一次進戰鬥，不論樓層是否變動都要頓一下）
  if (firstStop) {
    playLiftBrake();
    liftDriveBrake(520);
    if (boss) playLiftPulse("boss");
  }
  if (leavingStation) playLiftDepart();
  liftLast = { scene, tone, stopped, floor };
}

// v1.7.20：轉場開關（CONFIG.screenTransition 或 OPTIONS.transition 任一關閉 → 直接切換，不卡住）
/* ============================================================
 * 3. 畫面切換（showScreen）、視窗縮放（fitScale）與 HUD
 * ============================================================ */
function screenTransitionEnabled() {
  if (CONFIG.screenTransition === false) return false;
  if (typeof OPTIONS !== "undefined" && OPTIONS && OPTIONS.transition === false) return false;
  if (typeof __test === "undefined" && typeof window !== "undefined" && window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return true;
}

function showScreen(name) {
  desiredScreen = name;
  if (name === "map") syncMapMotionState();
  if (!screenTransitionEnabled()) {
    activateScreen(name);   // 轉場關閉：立即切換
    return;
  }
  const activeScreen = SCREENS.find(s => {
    const el = document.getElementById("screen-" + s);
    return el && el.classList && el.classList.contains("active");
  });
  // v1.7.22：地圖 ⇄ 戰鬥雙向都用電梯急升（.tx-lift）；雙閘只留給非戰鬥畫面
  //   （商店／牌組／獎勵／結算／下一輪），進出戰鬥的體感一致。
  const useLiftTransition =
    (activeScreen === "map" && name === "battle") ||
    (activeScreen === "battle" && name === "map");
  pixelTransition(() => {
    if (desiredScreen === name) activateScreen(name);   // 轉場期間已有更新要求 → 跳過
  }, useLiftTransition ? "lift" : "shutter");
}

// 依視窗大小自動縮放整個介面（等比，最小 0.5 倍）
// 字體大小選項提高放大上限（小 1.6 / 中 2 / 大 2.4 倍），但仍以塞得進視窗為準——介面一律完整顯示
// 只在尺寸真的變化時才改 transform，避免每次重繪都重新縮放造成畫面抖動
let lastScale = 0;
function fitScale() {
  if (typeof window === "undefined") return;
  const app = document.getElementById("app");
  if (!app || !app.offsetWidth || !app.offsetHeight) return;
  const fontFactor = FONT_SCALE_FACTORS[OPTIONS.fontScale] || 1;
  // 用可見視口量測（visualViewport 對縮放／軟鍵盤更準），並移除 0.5 下限：
  // 下限會讓塞不下的視窗以 scale(0.5) 溢出被裁切；極窄視口改走 style.css 檔尾的流式版面
  const vp = window.visualViewport;
  const vw = (vp ? vp.width : window.innerWidth) - 16;
  const vh = (vp ? vp.height : window.innerHeight) - 16;
  const raw = Math.min(vw / app.offsetWidth, vh / app.offsetHeight, 1.6 * fontFactor);
  const s = Math.round(raw * 100) / 100;   // 量化到 0.01，濾掉 1~2px 的量測誤差
  if (!Number.isFinite(s) || s <= 0) return;
  const syncGuidePos = () => {
    const guideBox = document.getElementById("guide");
    if (guideBox && guideBox.classList && !guideBox.classList.contains("hidden")) {
      if (typeof updateGuideArrow === "function") updateGuideArrow();
      if (typeof updateGuideSpotlight === "function") updateGuideSpotlight();
    }
  };
  const syncMapIfActive = () => {
    if (typeof document !== "undefined" && document.getElementById("screen-map")?.classList?.contains("active")) {
      syncMapWirePositions();
    }
  };
  if (s === lastScale) {
    syncGuidePos();
    syncMapIfActive();
    return;
  }
  lastScale = s;
  app.style.transform = `scale(${s})`;
  syncGuidePos();
  syncMapIfActive();
}

// 等這一輪畫面（含 renderBattle 等）都排完再量尺寸，避免量到舊內容而縮放錯誤
let fitScheduled = false;
function scheduleFitScale() {
  if (fitScheduled) return;
  fitScheduled = true;
  const fire = () => { fitScheduled = false; fitScale(); };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(fire);
  else setTimeout(fire, 16);
}

let hudDiffOpen = false;
let hudDiffBound = false;

const HUD_TIER_NAMES = ["標準", "警戒", "深淵", "終焉"];

function getHudActiveEdicts() {
  const active = [];
  const selected = (typeof run !== "undefined" && run && run.metaEdicts) || {};
  if (typeof META_EDICT_GROUPS !== "undefined" && Array.isArray(META_EDICT_GROUPS)) {
    META_EDICT_GROUPS.forEach((group, index) => {
      const pickedId = selected[group.id];
      if (!pickedId) return;
      const tag = (group.tags || []).find(t => t.id === pickedId);
      if (tag) active.push({ index, groupTitle: group.title, level: tag.level, name: tag.name, desc: tag.desc });
    });
  }
  return active;
}

function closeHudDiffDropdown({ restoreFocus = false } = {}) {
  const wasOpen = hudDiffOpen;
  hudDiffOpen = false;
  const dd = document.getElementById("hud-diff-dropdown");
  const btn = document.getElementById("hud-diff-btn");
  const caret = document.getElementById("hud-diff-caret");
  if (btn) {
    btn.setAttribute("aria-expanded", "false");
    if (restoreFocus && wasOpen) btn.focus({ preventScroll: true });
  }
  if (caret) caret.textContent = "▼";
  if (!dd) return;
  dd.setAttribute("inert", "");
  dd.setAttribute("aria-hidden", "true");
  if (!dd.classList.contains("hidden")) closeDeckDrawerPopup(dd, dd);
}

function toggleHudDiffDropdown() {
  if (hudDiffOpen) {
    closeHudDiffDropdown();
    return;
  }
  const dd = document.getElementById("hud-diff-dropdown");
  if (!dd) return;
  hudDiffOpen = true;
  renderHudDiffDropdown();
  dd.removeAttribute("inert");
  dd.setAttribute("aria-hidden", "false");
  openDeckDrawerPopup(dd, dd, { backdrop: false, force: true });
  const btn = document.getElementById("hud-diff-btn");
  const caret = document.getElementById("hud-diff-caret");
  if (btn) btn.setAttribute("aria-expanded", "true");
  if (caret) caret.textContent = "▲";
}

function bindHudDiffControls() {
  if (hudDiffBound) return;
  closeHudDiffDropdown();
  const btn = document.getElementById("hud-diff-btn");
  if (btn) {
    btn.onclick = (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      toggleHudDiffDropdown();
    };
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("pointerdown", (e) => {
      if (!hudDiffOpen) return;
      const t = e && e.target;
      if (t && t.closest && (t.closest("#hud-diff-btn") || t.closest("#hud-diff-dropdown"))) return;
      closeHudDiffDropdown();
    });
    document.addEventListener("keydown", (e) => {
      if (hudDiffOpen && e && e.key === "Escape") closeHudDiffDropdown({ restoreFocus: true });
    });
  }
  hudDiffBound = true;
}

function computeHudAbyssSummary() {
  const depth = Math.max(0, Math.min(33, Number(run.metaDepth) || 0));
  const sum = typeof metaHudEdictProfile === "function" ? metaHudEdictProfile()
    : { rdi: 100, strength: 0, normalHpMul: 1, eliteHpMul: 1, bossHpMul: 1, atkMul: 1, armor: 1, legacy: false };
  const armorReducePct = sum.armor > 1 ? (1 - 1 / sum.armor) * 100 : 0;
  const highStarBonus = typeof runHighStarChance === "function" ? runHighStarChance() : 0;
  return { ...sum, depth, armorReducePct, highStarBonus, shardMul: 1 + depth * 0.25, cycle: run.cycle || 1 };
}

function renderHudDiffDropdown() {
  const T = (text) => (typeof I18N !== "undefined" && I18N ? I18N.t(text) : text);
  const sum = computeHudAbyssSummary();
  const english = typeof metaIsEnglish === "function" && metaIsEnglish();
  const depth = sum.depth;
  const tier = typeof metaTier === "function" ? metaTier(depth) : (depth <= 0 ? 0 : depth <= 10 ? 1 : depth <= 24 ? 2 : 3);
  const tierName = T(HUD_TIER_NAMES[tier] || HUD_TIER_NAMES[0]);
  const titleEl = document.getElementById("hud-diff-dd-title");
  if (titleEl) {
    delete titleEl.__zh;
    titleEl.textContent = T(`深淵戒律 · 深度 ${depth} / 33`);
  }
  const tierEl = document.getElementById("hud-diff-dd-tier");
  if (tierEl) {
    delete tierEl.__zh;
    tierEl.textContent = tierName;
    if (tierEl.setAttribute) tierEl.setAttribute("data-tier", String(tier));
  }
  const statsEl = document.getElementById("hud-diff-dd-stats");
  if (statsEl) {
    const armorStr = sum.armorReducePct > 0 ? `-${sum.armorReducePct.toFixed(1)}%` : "-0%";
    const statRows = [
      `<div class="hud-dd-stat"><span class="hud-dd-sk">${T("敵人生命倍率")}</span>` +
        `<span class="hud-dd-sv">${T("一般")} ×${sum.normalHpMul.toFixed(2)} · ${T("菁英")} ×${sum.eliteHpMul.toFixed(2)} · ${T("首領")} ×${sum.bossHpMul.toFixed(2)}</span></div>`,
      `<div class="hud-dd-stat"><span class="hud-dd-sk">${T("敵人攻擊倍率")}</span>` +
        `<span class="hud-dd-sv">×${sum.atkMul.toFixed(2)}</span></div>`,
      `<div class="hud-dd-stat"><span class="hud-dd-sk">${T("深淵護甲減傷")}</span>` +
        `<span class="hud-dd-sv">×${sum.armor.toFixed(2)} · ${armorStr}（${T("穿透無視")}）</span></div>`,
      `<div class="hud-dd-stat"><span class="hud-dd-sk">${T("RDI 壓力／高星")}</span>` +
        `<span class="hud-dd-sv">RDI ${sum.rdi} · ★3~★5 +${sum.highStarBonus}%</span></div>`,
      `<div class="hud-dd-stat hud-dd-stat-reward"><span class="hud-dd-sk">${T("通關餘燼碎晶倍率")}</span>` +
        `<span class="hud-dd-sv">${sum.shardMul.toFixed(2)}x</span></div>`,
    ];
    if (sum.legacy) {
      statRows.splice(0, 3, `<div class="hud-dd-stat"><span class="hud-dd-sk">${english ? "Saved fight" : "舊戰鬥"}</span>` +
        `<span class="hud-dd-sv">${english ? "Retains saved enemy stats" : "沿用原有怪物數值"}</span></div>`);
    }
    if (sum.depth > 0) statRows.unshift(
      `<div class="hud-dd-stat"><span class="hud-dd-sk">${english ? "Edict strength" : "戒律強度"}</span>` +
      `<span class="hud-dd-sv">C${sum.cycle} · ${Math.round(sum.strength * 100)}%</span></div>`
    );
    if (sum.cycle >= 2) {
      const dualNote = sum.cycle >= 3 ? ` · ${T("怪物雙特性啟用")}` : "";
      statRows.push(
        `<div class="hud-dd-stat hud-dd-stat-cycle"><span class="hud-dd-sk">${T(`無盡第 ${sum.cycle} 輪`)}</span>` +
        `<span class="hud-dd-sv">${T("普怪／菁英血量固定成長，首領依輪次與 RDI；敵攻 +0.55×/輪")}${dualNote}</span></div>`
      );
    }
    statsEl.innerHTML = statRows.join("");
  }
  const listEl = document.getElementById("hud-diff-dd-list");
  if (!listEl) return;
  const active = getHudActiveEdicts();
  const rows = [];
  const pure = run.techLoadout?.pure ?? run.metaPure;
  if (!active.length && !pure) {
    rows.push(
      `<div class="hud-diff-row is-empty">` +
      `<span class="hud-diff-lv">${T("標準")}</span>` +
      `<span class="hud-diff-desc">${T("未啟用深淵戒律")}</span>` +
      `<span class="hud-diff-state is-muted">${T("標準模式")}</span>` +
      `</div>`
    );
  } else {
    active.forEach(item => {
      const amount = metaEdictScaledAmount(run.metaEdicts, item.index, sum.strength);
      const desc = item.index <= 2
        ? T(item.desc) + (english ? " (full strength)" : "（滿強度值）")
        : T(metaEdictDescription(item.index + 1, item.level, amount));
      rows.push(
        `<div class="hud-diff-row">` +
        `<span class="hud-diff-lv">Lv.${item.level}</span>` +
        `<span class="hud-diff-desc"><b>${T(item.name)}</b> ${desc}</span>` +
        `<span class="hud-diff-state ${amount ? "is-on" : "is-muted"}">${amount ? T("生效中") : (english ? "Inactive this cycle" : "本輪未生效")}</span>` +
        `</div>`
      );
    });
    if (pure) {
      rows.push(
        `<div class="hud-diff-row">` +
        `<span class="hud-diff-lv">PURE</span>` +
        `<span class="hud-diff-desc">${T("純淨挑戰（停用科技加成）")}</span>` +
        `<span class="hud-diff-state is-on">${T("生效中")}</span>` +
        `</div>`
      );
    }
  }
  listEl.innerHTML = rows.join("");
}

function updateHudDifficulty() {
  const T = (text) => (typeof I18N !== "undefined" && I18N ? I18N.t(text) : text);
  const depth = Math.max(0, Math.min(33, Number((typeof run !== "undefined" && run && run.metaDepth) || 0) || 0));
  const tier = typeof metaTier === "function" ? metaTier(depth) : (depth <= 0 ? 0 : depth <= 10 ? 1 : depth <= 24 ? 2 : 3);
  const litPips = depth >= 33 ? 4 : tier;
  const btn = document.getElementById("hud-diff-btn");
  if (btn && btn.setAttribute) btn.setAttribute("data-tier", String(tier));
  const valEl = document.getElementById("hud-diff-val");
  if (valEl) {
    delete valEl.__zh;
    valEl.textContent = depth > 0 ? T(`深度 ${depth}`) : "0";
  }
  const pipsEl = document.getElementById("hud-diff-pips");
  if (pipsEl) {
    const html = [0, 1, 2, 3].map(i => `<i class="hud-pip${i < litPips ? " is-lit" : ""}"></i>`).join("");
    pipsEl.innerHTML = html;
  }
  if (hudDiffOpen) renderHudDiffDropdown();
}

function countInFieldCards() {
  if (typeof battle === "undefined" || !battle || !battle.active) return 0;
  const seen = new Set();
  let count = 0;
  if (Array.isArray(battle.board)) {
    for (const row of battle.board) {
      if (!Array.isArray(row)) continue;
      for (const card of row) {
        if (!card || card.owner === "enemy") continue;
        const k = card.uid != null ? "u" + card.uid : card;
        if (seen.has(k)) continue;
        seen.add(k);
        count++;
      }
    }
  }
  if (Array.isArray(battle.hand)) count += battle.hand.length;
  return count;
}

function updateHudDeck(overrideFieldCount, opts) {
  const deckEl = document.getElementById("hud-deck");
  const deckBtn = document.getElementById("hud-deck-btn");
  const total = (typeof run !== "undefined" && run && Array.isArray(run.deck)) ? run.deck.length : 0;
  const inBattle = typeof battle !== "undefined" && battle && battle.active;
  if (!inBattle) {
    if (deckEl) deckEl.textContent = String(total);
    if (deckBtn && deckBtn.classList) deckBtn.classList.remove("is-empty", "deck-pulse");
    if (deckBtn && deckBtn.setAttribute) deckBtn.setAttribute("title", "查看目前牌組");
    return;
  }
  const n = overrideFieldCount != null ? Math.max(0, Math.round(overrideFieldCount)) : countInFieldCards();
  if (deckEl) {
    deckEl.innerHTML = `<span class="deck-n">${n}</span><span class="deck-sep">/</span><span class="deck-m">${total}</span>`;
  }
  if (deckBtn && deckBtn.classList) {
    deckBtn.classList.toggle("is-empty", n === 0);
    if (opts && opts.pulse) {
      deckBtn.classList.remove("deck-pulse");
      if (typeof deckBtn.offsetWidth === "number") void deckBtn.offsetWidth;
      deckBtn.classList.add("deck-pulse");
    }
  }
  if (deckBtn && deckBtn.setAttribute) {
    deckBtn.setAttribute("title", `在場牌數 ${n}（棋盤＋手牌）／總牌組 ${total}（點擊查看目前牌組）`);
  }
}

function updateHudGold() {
  const el = document.getElementById("hud-gold");
  if (!el) return;
  const gold = Number(run?.gold);
  el.textContent = Number.isFinite(gold) ? String(Math.max(0, Math.floor(gold))) : "0";
}

function updateHud() {
  // v1.3.5 去冗余：頂部 HUD 不再顯示 AP——行動值以戰鬥畫面左緣的直式條為準
  const hpEl = document.getElementById("hud-hp");
  if (hpEl) hpEl.textContent = `${run.act}`;
  updateHudGold();
  updateHudDeck();
  const hudLayerEl = document.getElementById("hud-layer");
  if (hudLayerEl) {
    const cyc = Math.max(1, Number(run.cycle) || 1);
    const fl = Math.max(1, (Number.isFinite(Number(run.layer)) ? Number(run.layer) : -1) + 1);
    hudLayerEl.textContent = `${cyc}-${fl}`;
  }
  // v1.8.x 地圖頂列：HP 現值＋起手流派簡稱與聖物數量（皆可點擊查閱）
  const vitals = document.getElementById("hud-vitals");
  if (vitals) vitals.textContent = `${run.act}`;
  const loEl = document.getElementById("hud-loadout");
  if (loEl) {
    const lo = (typeof starterLoadoutById === "function") ? starterLoadoutById(run.loadoutId) : null;
    const rel = getRunRelics().length;
    const cap = (typeof MAX_RELICS !== "undefined") ? MAX_RELICS : 5;
    loEl.textContent = (lo ? lo.id + " " + lo.name : "未選流派") + " · 聖物 " + rel + "/" + cap;
    if (typeof I18N !== "undefined" && I18N.apply) I18N.apply(loEl);
  }
  bindHudDiffControls();
  updateHudDifficulty();
  const deckBtn = document.getElementById("hud-deck-btn");
  if (deckBtn) deckBtn.onclick = () => openDeckOverview();
  const loBtn = document.getElementById("hud-loadout-btn");
  if (loBtn) loBtn.onclick = () => openLoadoutDetails();
  if (typeof updateLampMap === "function") updateLampMap();
}

function getRunRelics() {
  const relics = run.relics || [];
  const lo = (typeof starterLoadoutById === "function") ? starterLoadoutById(run.loadoutId) : null;
  const starterId = lo && lo.relic ? lo.relic.id : null;
  return starterId ? relics.filter(id => id !== starterId) : relics.slice();
}

/* ============================================================
 * 【唯讀查閱：目前牌組／流派與聖物】（v1.8.x）
 *   頂列 DECK 與「流派 · 聖物 X/5」點擊開啟；遮罩或關閉鈕返回地圖。
 * ============================================================ */
function hudDeckTileHtml(card) {
  if (typeof miniCardTileHtml === "function") return miniCardTileHtml(card, "hud-tile");
  let html = (typeof cardPreviewHtml === "function") ? cardPreviewHtml(card) : String(cardName(card, { source: true }));
  html = String(html).replace(/(class="card [a-z]+) big/, "$1");
  return '<div class="hud-tile">' + html + "</div>";
}

function openDeckOverview() {
  const modal = document.getElementById("deck-overview");
  if (!modal) return;
  const body = document.getElementById("deck-overview-body");
  const deck = run.deck || [];
  const nums = deck.filter(c => c && c.type === "number").length;
  const mechs = deck.filter(c => c && c.type === "mech").length;
  const funcs = deck.filter(c => c && c.type === "func").length;
  const stars = deck.reduce((s, c) => s + ((c && c.level) || 0), 0);
  let locked = 0;
  if (typeof isCoreLockedCard === "function") {
    for (let i = 0; i < deck.length; i++) if (isCoreLockedCard(i)) locked++;
  }
  if (body) {
    body.innerHTML =
      '<div class="hud-ov-stats">' +
      '<span class="hud-ov-stat">共 ' + deck.length + ' 張</span>' +
      '<span class="hud-ov-stat">數字 ' + nums + '</span>' +
      '<span class="hud-ov-stat">機制 ' + mechs + '</span>' +
      '<span class="hud-ov-stat">功能 ' + funcs + '</span>' +
      '<span class="hud-ov-stat">星級合計 ' + stars + '</span>' +
      '<span class="hud-ov-stat">核心底牌 ' + locked + '</span>' +
      '</div>' +
      '<div class="hud-tile-grid">' + deck.map(hudDeckTileHtml).join("") + '</div>';
  }
  const closeBtn = document.getElementById("deck-overview-close");
  if (closeBtn) closeBtn.onclick = () => closeHudPopup("deck-overview");
  modal.onclick = (e) => { if (e && e.target === modal) closeHudPopup("deck-overview"); };
  openDeckDrawerPopup(modal, modal.querySelector(".hud-popup-box"));
}

function openLoadoutDetails() {
  const modal = document.getElementById("loadout-details");
  if (!modal) return;
  const body = document.getElementById("loadout-details-body");
  const rows = [];
  const lo = (typeof starterLoadoutById === "function") ? starterLoadoutById(run.loadoutId) : null;
  rows.push('<p class="hud-detail-h">起手配置</p>');
  if (lo) {
    rows.push(`<p class="hud-detail-row"><span>${lo.id}. ${lo.name}</span>（HP ${lo.hp} · <span>手牌 ${lo.handBase}</span>` +
      ` · <span>不限放牌數</span> · <span>初始 ${lo.gold}G</span>）</p>`);
    rows.push(`<p class="hud-detail-row"><span>起手聖物：</span><span class="px-inline-icon" aria-hidden="true">${getRelicIconSvg(lo.relic.id || lo.relic.icon)}</span> <span>${lo.relic.name}</span>（<span>${lo.relic.desc}</span>）</p>`);
  } else {
    rows.push('<p class="hud-detail-row hud-detail-none">本局未選擇起手配置</p>');
  }
  const relics = getRunRelics();
  const cap = (typeof MAX_RELICS !== "undefined") ? MAX_RELICS : 5;
  rows.push('<p class="hud-detail-h">局內聖物（' + relics.length + "/" + cap + '）</p>');
  relics.forEach(id => {
    const r = (typeof RELICS !== "undefined" && RELICS[id]) ||
      (typeof STARTER_RELICS !== "undefined" && STARTER_RELICS[id]);
    rows.push(`<p class="hud-detail-row">${r ? `<span class="px-inline-icon" aria-hidden="true">${getRelicIconSvg(id)}</span> <span>${r.name}</span>（<span>${r.desc}</span>）` : String(id)}</p>`);
  });
  if (!relics.length) rows.push('<p class="hud-detail-row hud-detail-none">尚未取得（精英／BOSS 掉落）</p>');
  rows.push('<p class="hud-detail-h">永久強化被動</p>');
  const goods = (typeof PASSIVE_GOODS !== "undefined") ? PASSIVE_GOODS : [];
  let anyPassive = false;
  goods.forEach(g => {
    const n = (run.passives && run.passives[g.key]) || 0;
    if (n > 0) {
      anyPassive = true;
      rows.push(`<p class="hud-detail-row">${pxInlineIcon(g.icon)} <span>${g.name}</span> ×${n}（<span>${g.desc}</span>）</p>`);
    }
  });
  if (!anyPassive) rows.push('<p class="hud-detail-row hud-detail-none">尚未購買</p>');
  rows.push('<p class="hud-detail-h">聖泉權能（待生效）</p>');
  const sp = run.shrineNextBattle || {};
  const labels = [["shield", "開場護盾"], ["retainedFusions", "保留融合"], ["fusionJump", "融合增幅"],
    ["weaken", "削弱怪物"], ["trialDamage", "試煉傷害"], ["trialReward", "試煉獎勵"]];
  let anyShrine = false;
  labels.forEach(pair => {
    const v = sp[pair[0]] || 0;
    if (v) {
      const amount = pair[0] === "weaken" ? `${Math.round(v * 100)}%` : `+${v}`;
      anyShrine = true;
      rows.push(`<p class="hud-detail-row"><span>${pair[1]}</span> ${amount}</p>`);
    }
  });
  if (!anyShrine) rows.push('<p class="hud-detail-row hud-detail-none">目前沒有待生效權能</p>');
  if (body) body.innerHTML = rows.join("");
  const closeBtn = document.getElementById("loadout-details-close");
  if (closeBtn) closeBtn.onclick = () => closeHudPopup("loadout-details");
  modal.onclick = (e) => { if (e && e.target === modal) closeHudPopup("loadout-details"); };
  openDeckDrawerPopup(modal, modal.querySelector(".hud-popup-box"));
}

function closeHudPopup(id) {
  const m = document.getElementById(id);
  if (m) closeDeckDrawerPopup(m, m.querySelector(".hud-popup-box"));
}

/* ============================================================
 * 5. 地圖繪製與互動（置中無外框：由底層往上＋90° SVG 折線＋兩段式點擊）
 * ============================================================ */
let armedNode = null;
let mapNodeEls = {};
let mapWireEls = [];
let mapWireSvg = null;
let mapPanelBound = false;

function mapQuickMotion() {
  const quick = typeof OPTIONS !== "undefined" && OPTIONS &&
    (OPTIONS.settlement === "quick" || OPTIONS.reducedMotion === true);
  return quick || !liftMotionEnabled();
}

function syncMapMotionState() {
  const screen = document.getElementById("screen-map");
  if (screen) screen.setAttribute("data-map-quick", mapQuickMotion() ? "true" : "false");
}

function bindMapDrawerControls() {
  if (mapPanelBound) return;
  const screen = document.getElementById("screen-map");
  if (screen) {
    screen.addEventListener("pointerdown", (e) => {
      const target = e && e.target;
      if (target && target.closest && target.closest(".node.reachable")) return;
      clearMapArm();
    });
  }
  mapPanelBound = true;
}

function bfsFutureRoutes(startLayer, startIndex) {
  const nodes = new Set();
  const nodeDepth = new Map();
  const edgeKeys = new Set();
  const edgeStep = new Map();
  const startKey = `${startLayer}-${startIndex}`;
  nodes.add(startKey);
  nodeDepth.set(startKey, 0);
  const queue = [{ layer: startLayer, index: startIndex, step: 0 }];
  while (queue.length > 0) {
    const cur = queue.shift();
    const curNode = run.map && run.map[cur.layer] && run.map[cur.layer][cur.index];
    if (!curNode || !Array.isArray(curNode.links)) continue;
    curNode.links.forEach(nextIdx => {
      const nextLayer = cur.layer + 1;
      const edgeKey = `${cur.layer}-${cur.index}-${nextIdx}`;
      if (!edgeKeys.has(edgeKey)) {
        edgeKeys.add(edgeKey);
        edgeStep.set(edgeKey, cur.step + 1);
      }
      const nextKey = `${nextLayer}-${nextIdx}`;
      if (!nodes.has(nextKey)) {
        nodes.add(nextKey);
        nodeDepth.set(nextKey, cur.step + 1);
        queue.push({ layer: nextLayer, index: nextIdx, step: cur.step + 1 });
      }
    });
  }
  if (typeof run !== "undefined" && run.layer >= 0 && run.nodeIndex >= 0) {
    const entryEdge = `${run.layer}-${run.nodeIndex}-${startIndex}`;
    edgeKeys.add(entryEdge);
    edgeStep.set(entryEdge, 0);
  }
  return { nodes, nodeDepth, edgeKeys, edgeStep };
}

function clearMapArm() {
  armedNode = null;
  Object.values(mapNodeEls).forEach(el => {
    if (!el || !el.classList) return;
    el.classList.remove("armed", "preview-reach", "dimmed");
    if (el.style && el.style.setProperty) el.style.setProperty("--bfs-delay", "0ms");
  });
  mapWireEls.forEach(w => {
    if (!w.el || !w.el.classList) return;
    w.el.classList.remove("wire-preview");
    if (w.el.style && w.el.style.setProperty) w.el.style.setProperty("--wire-delay", "0ms");
  });
}

function armMapNode(layer, index) {
  clearMapArm();
  const targetKey = `${layer}-${index}`;
  const targetEl = mapNodeEls[targetKey];
  if (!targetEl) return;
  const bfs = bfsFutureRoutes(layer, index);
  const quick = mapQuickMotion();
  const hasCls = (el, cls) => el.classList.contains(cls) ||
    (" " + String(el.className || "") + " ").indexOf(" " + cls + " ") >= 0;
  Object.entries(mapNodeEls).forEach(([key, el]) => {
    if (!el || !el.classList) return;
    if (key === targetKey) {
      el.classList.add("armed");
    } else if (bfs.nodes.has(key)) {
      el.classList.add("preview-reach");
      const step = bfs.nodeDepth.get(key) || 1;
      if (el.style && el.style.setProperty) {
        el.style.setProperty("--bfs-delay", quick ? "0ms" : `${step * 75}ms`);
      }
    } else if (!hasCls(el, "done") && !hasCls(el, "current") && !hasCls(el, "reachable")) {
      el.classList.add("dimmed");
    }
  });
  mapWireEls.forEach(w => {
    const routeKey = `${w.fromL}-${w.fromI}-${w.toI}`;
    if (!w.el || !w.el.classList) return;
    if (bfs.edgeKeys.has(routeKey)) {
      w.el.classList.add("wire-preview");
      const step = bfs.edgeStep.get(routeKey) || 0;
      if (w.el.style && w.el.style.setProperty) {
        w.el.style.setProperty("--wire-delay", quick ? "0ms" : `${step * 45}ms`);
      }
    }
  });
  armedNode = { layer, index, futureCount: Math.max(0, bfs.nodes.size - 1) };
}

function mapWirePathD(x1, y1, x2, y2) {
  const midY = Math.round(((y1 + y2) / 2) * 10) / 10;
  return `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`;
}

function fallbackNodeCenter(layer, index, layerCount, count, width, height) {
  const x = Math.round((((index + 1) / (count + 1)) * width) * 10) / 10;
  const visualRow = layerCount - 1 - layer;
  const rowH = height / Math.max(1, layerCount);
  const y = Math.round(((visualRow + 0.5) * rowH) * 10) / 10;
  return { x, y };
}

function syncMapWirePositions() {
  const mapEl = document.getElementById("map");
  if (!mapEl || !mapWireSvg || typeof mapEl.getBoundingClientRect !== "function") return;
  const mr = mapEl.getBoundingClientRect();
  if (!mr || mr.width < 120 || mr.height < 120) return;
  mapWireSvg.setAttribute("viewBox", `0 0 ${Math.round(mr.width)} ${Math.round(mr.height)}`);
  mapWireEls.forEach(w => {
    const fromEl = mapNodeEls[`${w.fromL}-${w.fromI}`];
    const toEl = mapNodeEls[`${w.toL}-${w.toI}`];
    if (!fromEl || !toEl || typeof fromEl.getBoundingClientRect !== "function") return;
    const fr = fromEl.getBoundingClientRect();
    const tr = toEl.getBoundingClientRect();
    if (!fr.width || !tr.width) return;
    const x1 = Math.round((fr.left - mr.left + fr.width / 2) * 10) / 10;
    const y1 = Math.round((fr.top - mr.top + fr.height / 2) * 10) / 10;
    const x2 = Math.round((tr.left - mr.left + tr.width / 2) * 10) / 10;
    const y2 = Math.round((tr.top - mr.top + tr.height / 2) * 10) / 10;
    w.el.setAttribute("d", mapWirePathD(x1, y1, x2, y2));
  });
}

function renderMap() {
  const mapEl = document.getElementById("map");
  if (!mapEl) return;
  bindMapDrawerControls();
  mapEl.innerHTML = "";
  if (mapEl.classList) mapEl.classList.remove("map-launching");
  armedNode = null;
  nodeLaunchBusy = false;
  mapNodeEls = {};
  mapWireEls = [];
  mapWireSvg = null;

  const layerCount = run.map.length;
  const W = 470, H = 440;
  const svgNS = "http://www.w3.org/2000/svg";
  const makeSvg = (tag) => (typeof document.createElementNS === "function"
    ? document.createElementNS(svgNS, tag)
    : document.createElement(tag));

  const svg = makeSvg("svg");
  svg.setAttribute("class", "map-wires");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  mapWireSvg = svg;
  mapEl.appendChild(svg);

  // 層間動態 SVG 折線連線
  for (let l = 0; l < layerCount - 1; l++) {
    const from = run.map[l], to = run.map[l + 1];
    from.forEach((node, i) => {
      if (!node.links) return;
      const p1 = fallbackNodeCenter(l, i, layerCount, from.length, W, H);
      node.links.forEach(j => {
        const p2 = fallbackNodeCenter(l + 1, j, layerCount, to.length, W, H);
        const path = makeSvg("path");
        path.setAttribute("data-route", `${l}-${i}-${j}`);
        path.setAttribute("d", mapWirePathD(p1.x, p1.y, p2.x, p2.y));
        const active = run.layer === l && run.nodeIndex === i;
        const passed = isLinkPassed(l, i, j);
        const cls = "wire-path" + (passed ? " passed wire-path-visited" : "") + (active ? " active flow" : "");
        path.setAttribute("class", cls);
        svg.appendChild(path);
        mapWireEls.push({ el: path, fromL: l, fromI: i, toL: l + 1, toI: j });
      });
    });
  }

  // 由底層往上的樓層列（CSS flex-direction: column-reverse 使 data-layer=0 在最底、BOSS 在最頂）
  run.map.forEach((layerNodes, l) => {
    const row = document.createElement("div");
    const isBossLayer = l === layerCount - 1;
    const isCurrentLayer = run.layer === l;
    const isNextLayer = (run.reachable || []).some(x => x.layer === l);
    row.className = "map-floor-row" +
      (isBossLayer ? " is-boss-row" : "") +
      (isCurrentLayer ? " is-current-floor" : "") +
      (isNextLayer ? " is-next-floor" : "");
    row.setAttribute("data-layer", String(l));

    const nodesBox = document.createElement("div");
    nodesBox.className = "map-floor-nodes";
    row.appendChild(nodesBox);

    layerNodes.forEach((node, i) => {
      const el = document.createElement("div");
      const reachableIdx = (run.reachable || []).findIndex(x => x.layer === l && x.index === i);
      const isReachable = reachableIdx >= 0;
      const isCurrent = run.layer === l && run.nodeIndex === i;
      const isDone = isNodeDone(l, i);
      const nodeIcon = node.type === "lamp-campfire" ? NODE_ICONS.rest : NODE_ICONS[node.type];
      const sourceName = typeof I18N !== "undefined" && I18N.sourceData("nodes", node.type);
      const nodeName = node.type === "lamp-campfire" ? "燈燈營火" : sourceName || NODE_NAMES[node.type];
      el.className = "node" + (isReachable ? " reachable" : "") +
        (isDone ? " done" : "") + (isCurrent ? " current" : "") +
        (node.type === "boss" ? " is-boss" : "");
      el.setAttribute("data-layer", String(l));
      el.setAttribute("data-index", String(i));
      el.innerHTML = `<div class="node-front">${pxSvg(nodeIcon)}` +
        `<div class="nlabel">${nodeName}</div></div>` +
        (isReachable
          ? `<div class="node-back"><span>LOCK</span><span>出發</span></div>`
          : "");

      mapNodeEls[`${l}-${i}`] = el;

      if (isReachable) {
        el.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (nodeLaunchBusy) return;
          if (!armedNode || armedNode.layer !== l || armedNode.index !== i) {
            armMapNode(l, i);
            return;
          }
          if (!liftMotionEnabled() || !screenTransitionEnabled() || mapQuickMotion()) {
            clearMapArm();
            enterNode(l, i);
            return;
          }
          nodeLaunchBusy = true;
          el.classList.remove("armed");
          beginLiftTravel();
          if (node.type === "battle" || node.type === "elite" || node.type === "boss") {
            beginLiftLaunch(NODE_HOLD_MS);   // 戰鬥節點：停留期間電梯越升越快
          }
          el.classList.add("launching");
          if (node.type === "boss") {
            // BOSS 二次點擊確認：翻面同時疊加專屬震撼入場（紅色條帶警告＋爆發環＋電梯脈衝）
            playLiftPulse("boss");
            if (typeof document !== "undefined" && document.body && document.body.classList) {
              document.body.classList.add("is-boss-lift");   // 轉場電梯套用暗紅警示光暈
            }
            if (typeof mountCoreStageEffect === "function") {
              const warn = mountCoreStageEffect("core-boss-warning");
              const banner = document.createElement("span");
              banner.textContent = "WARNING // FLOOR BOSS";
              warn.appendChild(banner);
              if (typeof setTimeout === "function") setTimeout(() => { if (warn.remove) warn.remove(); }, 900);
            }
          }
          if (mapEl && mapEl.classList) mapEl.classList.add("map-launching");
          const allNodes = Object.values(mapNodeEls);
          allNodes.forEach(nodeEl => {
            if (nodeEl !== el && nodeEl.classList) nodeEl.classList.add("dimmed");
          });
          const routeEntry = mapWireEls.find(w =>
            w.fromL === run.layer && w.fromI === run.nodeIndex && w.toL === l && w.toI === i);
          const route = routeEntry ? routeEntry.el : null;
          if (route && route.classList) route.classList.add("launching");
          const clearLaunch = () => {
            el.classList.remove("launching");
            if (route && route.classList) route.classList.remove("launching");
            allNodes.forEach(nodeEl => {
              if (nodeEl.classList) nodeEl.classList.remove("dimmed");
            });
            if (mapEl && mapEl.classList) mapEl.classList.remove("map-launching");
            if (typeof document !== "undefined" && document.body && document.body.classList) {
              document.body.classList.remove("is-boss-lift");
            }
            clearMapArm();
            nodeLaunchBusy = false;
          };
          const launch = () => {
            enterNode(l, i);
            if (transitionRunning()) transitionDone().then(clearLaunch);
            else clearLaunch();
          };
          setTimeout(launch, NODE_LAUNCH_MS);
        });
      } else {
        el.addEventListener("pointerdown", () => clearMapArm());
      }
      nodesBox.appendChild(el);
    });
    mapEl.appendChild(row);
  });

  syncMapMotionState();
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(syncMapWirePositions);
  else syncMapWirePositions();
  // 樓層行距隨容器伸展後再對齊一次連線座標。
  if (typeof setTimeout === "function") setTimeout(syncMapWirePositions, 120);
  scheduleFitScale();
}

const NODE_FLIP_MS = 500;    // 節點 3D 翻轉鎖定＋連線能量脈衝
const NODE_HOLD_MS = 1500;   // v1.7.24：翻轉後停留——維持鎖定格／循環光束／電梯推進
const NODE_LAUNCH_MS = NODE_FLIP_MS + NODE_HOLD_MS + 60;   // 之後才交給雙閘轉場
let nodeLaunchBusy = false;

function enterNode(layer, index, openScene) {
  run.layer = layer;
  run.nodeIndex = index;
  beginLiftTravel();
  run.reachable = [];
  // 記錄走過的路徑（同一節點不重複記錄）
  if (!run.path) run.path = [];
  const last = run.path[run.path.length - 1];
  if (!last || last.layer !== layer || last.index !== index) run.path.push({ layer, index });
  const node = run.map[layer][index];
  updateHud();
  if (typeof openScene === "function") return openScene();
  if (node.type === "battle") startBattle("normal");
  else if (node.type === "elite") startBattle("elite");
  else if (node.type === "boss") startBattle("boss");
  else if (node.type === "arena") {
    run.arenaBonus = true;   // 競技場：勝利金幣 ×2
    startBattle("elite");
  }
  else if (node.type === "rest") openRest();
  else if (node.type === "shop") openShop();   // 商店節點（v1.6.1 修復：恢復入口）
  else if (node.type === "lamp-campfire" && typeof openLampCampfire === "function") {
    if (screenTransitionEnabled() && typeof pixelTransition === "function") {
      pixelTransition(() => openLampCampfire(), "shutter");
    } else {
      openLampCampfire();
    }
  }
  else if (node.type === "forge") openForgeNode();   // 鍛造爐：免費升級一張卡
  else if (node.type === "shrine") {
    if (screenTransitionEnabled() && typeof pixelTransition === "function") {
      pixelTransition(() => openShrineNode(), "shutter");
    } else {
      openShrineNode(); // 聖泉：回復 40% 最大行動值
    }
  }
  // 燈燈及聖泉的開場效果均已套用，此時才提交原手牌與敵棋。
  if (["battle", "elite", "boss", "arena"].includes(node.type) && typeof checkpointBattle === "function") checkpointBattle();
}

// 完成節點 → 更新可選路線
function finishNode() {
  const node = run.map[run.layer][run.nodeIndex];
  if (run.isEndless && typeof awardEndlessLayerShards === "function") {
    awardEndlessLayerShards();
  }
  if (node.type === "boss") {
    if (run.cycle >= CONFIG.standardClearCycle && !run.isEndless && !run.standardCleared &&
        typeof showVictoryChoice === "function") {
      return showVictoryChoice();
    }
    return showCycleClear();   // 無盡模式或未滿標準終點：進入下一輪
  }
  run.reachable = (node.links || []).map(j => ({ layer: run.layer + 1, index: j }));
  updateHud();
  // v1.8.x 旅人指南針：首勝後插入一次免費自選強化
  if (run.pendingForge) {
    run.pendingForge = false;
    run.compassUsed = true;
    if (typeof openForgeNode === "function") { openForgeNode(); return; }
  }
  if (typeof saveActiveRun === "function") saveActiveRun({ kind: "map" });
  showScreen("map");
  renderMap();
}
