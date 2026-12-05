"use strict";


/* ============================================================
 * 【地圖生成】
 * ============================================================ */
function pickNodeType(layer, layerCount) {
  if (layer === layerCount - 1) return "boss";
  if (layer === 0) return "battle";                 // 第一層固定普通戰鬥
  const r = Math.random();
  if (layer === layerCount - 2) {
    // Boss 前一層給補給：休息／鍛造爐／聖泉，少數競技場（高風險高報酬）
    if (r < 0.40) return "rest";
    if (r < 0.65) return "forge";
    if (r < 0.90) return "shrine";
    return "arena";
  }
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
 * 【畫面切換與 HUD】
 * ============================================================ */
const SCREENS = ["title", "map", "battle", "reward", "shop", "rest", "deck", "cycle", "end"];
// 立即切換 active（不播溶解轉場）——初始畫面與測試用
let desiredScreen = null;   // 最後要求的畫面（過時轉場不覆蓋）
function activateScreen(name) {
  desiredScreen = name;
  SCREENS.forEach(s => {
    document.getElementById("screen-" + s).classList.toggle("active", s === name);
  });
  updateLiftScene(name);
  scheduleFitScale();
  if (typeof I18N !== "undefined" && I18N.apply) I18N.apply(document.body);   // 英文模式：切換畫面後補翻譯
}

// 背景電梯：城市夜晚景，依輪次加深地平線紅；戰鬥中窗外照樣持續上升（.stopped 只加車廂微浮）
let liftLast = { scene: null, tone: null, stopped: null };
let liftShiftTimer = null;
let liftDepartTimer = null;

// 換樓層的那一下：一道光掠過窗外
function playLiftPass() {
  const bg = document.getElementById("bg-lift");
  if (!bg || !bg.classList || typeof bg.classList.add !== "function") return;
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
  const bg = document.getElementById("bg-lift");
  const sc = bg && bg.querySelector ? bg.querySelector(".lift-scroll") : null;
  if (!sc || !sc.classList || typeof sc.classList.add !== "function") return;
  if (typeof setTimeout !== "function") return;
  sc.classList.add("depart");
  if (liftDepartTimer) clearTimeout(liftDepartTimer);
  liftDepartTimer = setTimeout(() => {
    const el = document.querySelector ? document.querySelector("#bg-lift .lift-scroll") : null;
    if (el && el.classList && typeof el.classList.remove === "function") el.classList.remove("depart");
    liftDepartTimer = null;
  }, 620);
}

// 城市黃昏只有一種景：無論第幾層都固定 "city"（樓層只影響 data-tone 色調）
function liftSceneFor(layer) {
  return "city";
}

function updateLiftScene(name) {
  const bg = document.getElementById("bg-lift");
  if (!bg) return;
  const hasRun = typeof run !== "undefined" && run;
  const layer = hasRun && typeof run.layer === "number" ? run.layer : 0;
  const scene = liftSceneFor(layer);
  const tone = Math.max(1, Math.min(3, (hasRun && run.cycle) || 1));
  const stopped = name === "battle";
  const movedToNewLayer = liftLast.scene !== null && (liftLast.scene !== scene || liftLast.tone !== tone);
  const leavingStation = liftLast.stopped === true && !stopped;
  bg.setAttribute("data-scene", scene);
  bg.setAttribute("data-tone", String(tone));
  bg.classList.toggle("stopped", stopped);
  if (stopped) {
    // 進站就不要再播起步動畫
    const sc = bg.querySelector ? bg.querySelector(".lift-scroll") : null;
    if (sc && sc.classList) sc.classList.remove("depart");
  }
  if (movedToNewLayer) playLiftPass();
  if (leavingStation) playLiftDepart();
  liftLast = { scene, tone, stopped };
}

function showScreen(name) {
  desiredScreen = name;
  if (CONFIG.screenTransition === false) {
    activateScreen(name);   // 過場動畫暫時關閉：直接切換
    return;
  }
  pixelTransition(() => {
    if (desiredScreen === name) activateScreen(name);   // 轉場期間已有更新要求 → 跳過
  });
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
  const raw = Math.max(0.5, Math.min(
    (window.innerWidth - 16) / app.offsetWidth,
    (window.innerHeight - 16) / app.offsetHeight,
    1.6 * fontFactor
  ));
  const s = Math.round(raw * 100) / 100;   // 量化到 0.01，濾掉 1~2px 的量測誤差
  if (!Number.isFinite(s)) return;
  if (s === lastScale) return;
  lastScale = s;
  app.style.transform = `scale(${s})`;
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

function updateHud() {
  // v1.3.5 去冗余：頂部 HUD 不再顯示 AP——行動值以戰鬥畫面左緣的直式條為準
  const hpEl = document.getElementById("hud-hp");
  if (hpEl) hpEl.textContent = `${run.act}`;
  document.getElementById("hud-gold").textContent = run.gold;
  document.getElementById("hud-deck").textContent = run.deck.length + " 張";
  document.getElementById("hud-layer").textContent =
    `輪${run.cycle} 層${run.layer < 0 ? "0" : run.layer + 1}`;
}

/* ============================================================
 * 【地圖繪製與互動】
 * ============================================================ */
function renderMap() {
  const mapEl = document.getElementById("map");
  mapEl.innerHTML = "";
  const layerCount = run.map.length;

  // 連線
  for (let l = 0; l < layerCount - 1; l++) {
    const from = run.map[l], to = run.map[l + 1];
    from.forEach((node, i) => {
      const p1 = nodePos(l, i, layerCount, from.length);
      if (!node.links) return;
      node.links.forEach(j => {
        const p2 = nodePos(l + 1, j, layerCount, to.length);
        const dx = p2.x - p1.x, dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx) * 180 / Math.PI;
        const line = document.createElement("div");
        const active = run.layer === l && run.nodeIndex === i;
        const passed = isLinkPassed(l, i, j);
        line.className = "link" + (passed ? " passed" : "") + (active ? " active flow" : "");   // 流動虛線表示可前進方向
        line.style.left = p1.x + "px";
        line.style.top = p1.y + "px";
        line.style.width = len + "px";
        line.style.transform = `rotate(${angle}deg)`;
        mapEl.appendChild(line);
      });
    });
  }

  // 節點
  run.map.forEach((layerNodes, l) => {
    layerNodes.forEach((node, i) => {
      const pos = nodePos(l, i, layerCount, layerNodes.length);
      const el = document.createElement("div");
      const reachableIdx = run.reachable.findIndex(x => x.layer === l && x.index === i);
      const isReachable = reachableIdx >= 0;
      const isCurrent = run.layer === l && run.nodeIndex === i;
      const isDone = isNodeDone(l, i);
      // reachable 清單中的節點記錄編號，供點擊使用
      el.className = "node" + (isReachable ? " reachable" : "") +
        (isDone ? " done" : "") + (isCurrent ? " current" : "");
      el.style.left = pos.x + "px";
      el.style.top = pos.y + "px";
      el.innerHTML = `${pxSvg(NODE_ICONS[node.type])}<div class="nlabel">${NODE_NAMES[node.type]}</div>`;
      if (isReachable) {
        el.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          enterNode(l, i);
        });
      }
      mapEl.appendChild(el);
    });
  });
  scheduleFitScale();
}

function enterNode(layer, index) {
  run.layer = layer;
  run.nodeIndex = index;
  run.reachable = [];
  // 記錄走過的路徑（同一節點不重複記錄）
  if (!run.path) run.path = [];
  const last = run.path[run.path.length - 1];
  if (!last || last.layer !== layer || last.index !== index) run.path.push({ layer, index });
  const node = run.map[layer][index];
  updateHud();
  if (node.type === "battle") startBattle("normal");
  else if (node.type === "elite") startBattle("elite");
  else if (node.type === "boss") startBattle("boss");
  else if (node.type === "arena") {
    run.arenaBonus = true;   // 競技場：勝利金幣 ×2
    startBattle("elite");
  }
  else if (node.type === "rest") openRest();
  else if (node.type === "shop") openShop();   // 商店節點（v1.6.1 修復：恢復入口）
  else if (node.type === "forge") openForgeNode();   // 鍛造爐：免費升級一張卡
  else if (node.type === "shrine") openShrineNode(); // 聖泉：回復 40% 最大行動值
}

// 完成節點 → 更新可選路線
function finishNode() {
  const node = run.map[run.layer][run.nodeIndex];
  if (node.type === "boss") return showCycleClear();   // 無盡模式：進入下一輪
  run.reachable = (node.links || []).map(j => ({ layer: run.layer + 1, index: j }));
  updateHud();
  showScreen("map");
  renderMap();
}