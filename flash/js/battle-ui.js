"use strict";

/* ============================================================
 * 【戰鬥：繪製】
 * ============================================================ */
// 疾風餘勢：本回合「下一個」道具不消耗的機率
// 特殊骰的種類提示（v1.3.1）：家族邊框 class＋像素小圖示＋蓄能進度角標
// 讓特殊骰跟純骰一眼分得出來，不用滑鼠懸浮看說明
function diceHintParts(card) {
  const t = cardTrait(card);
  if (!t) return { famClass: "", iconHtml: "" };
  const famClass = t.family ? " fam-" + t.family : "";
  const iconHtml = t.icon ? `<span class="dice-icon">${pxSvg(t.icon)}</span>` : "";
  return { famClass, iconHtml };
}

// 蓄力骰的面值和蓄能用相同像素風格；過載保留獨立紅光與角標。
function numberFaceHtml(card) {
  const face = numberFace(card);
  return face === "🪞" ? pxInlineIcon("mirror") : face;
}
function chargeTagHtml(card) {
  if (card.type !== "number" || card.dice !== "charge" || card.primed) return "";
  return `<span class="charge-tag">${pxInlineIcon("bolt")}${Math.min(2, card.chargeRounds || 0)}/2</span>`;
}

/* ============================================================
 * 【機制卡效果徽章】（v1.3.5）手牌與棋盤上的機制卡直接顯示核心數值
 *   （×2、+3、盾60% 之類），不用點開詳情就能比較強度
 * ============================================================ */
function mechBadgeText(card) {
  const lv = card.level || 0;
  const f = (n) => String(Math.round(n * 100) / 100);
  switch (card.mech) {
    case "berserk": return "×" + f(2 + lv);
    case "boost": return "+" + (3 + 2 * lv);
    case "chain": return "+" + (4 + 2 * lv);
    case "peak": return "MAX";
    case "corrode": return "+" + (60 + 20 * lv) + "%";
    case "spring": return "♥" + (30 + 10 * lv) + "%";
    case "rowboost": return "列+" + (6 + 3 * lv);
    case "colossus": return "×" + f(3 + 0.5 * lv);
    case "bolt": return "+" + (15 + 5 * lv) + "擊";
    case "sacrifice": return "×" + f(2.5 + 0.25 * lv);
    case "parity": return "×" + f(2.5 + 0.4 * lv);
    case "crosshair": return "十+" + (6 + 3 * lv);
    case "lone_wolf": return "×" + f(4 + 0.5 * lv);
    case "devourer": return "吞≤10";
    case "overclock": return "×" + f(2.4 + 0.3 * lv);
    case "altar": return "盾" + (60 + 20 * lv) + "%";
    case "railgun": return "+" + (10 + 4 * lv) + "/張";
    case "synergy_bridge": return "合併";
    case "amp_tower": return "全+" + (4 + 2 * lv);
    case "storm_matrix": return "+" + (8 + 2 * lv) + "/張";
    case "perfect_sync": return "同步";
    case "void_rift": return "×" + f(2.5 + 0.25 * lv);
    case "star_cannon": return "+" + (8 + 2 * lv);
    case "titan": return "×" + f(3.5 + 0.5 * lv);
    case "heaven_bolt": return "+" + (25 + 5 * lv);
    case "blood_altar": return "×" + f(3 + 0.25 * lv);
    case "absolute_order": return "×" + f(2.8 + 0.2 * lv);
    case "assassin_star": return "×" + f(3 + 0.5 * lv);
    case "abyss_maw": return "吞×2";
    case "overclock_core": return "×" + f(2.8 + 0.3 * lv);
    case "holy_bastion": return "盾" + (100 + 10 * lv) + "%";
    case "rail_array": return "+" + (12 + 4 * lv) + "/張";
    case "infinite_loop": return "合併";
    case "perpetual_core": return "+" + (6 + 2 * lv);
    case "golden_idol": return "盾" + (80 + 10 * lv) + "%";
    case "soul_scythe": return "魂25%";
    case "cornerstone": return "全+" + (5 + 3 * lv);
    case "fullhouse": return "列+" + (3 + lv);
    case "diagonal": return "×" + f(2 + 0.4 * lv);
    case "verdant": return "+" + (4 + 2 * lv);
    case "thorn": return "×" + f(2.2 + 0.2 * lv);
    case "clover": return "+" + (6 + 3 * lv);
    default: return "";
  }
}

function mechBadgeHtml(card) {
  const t = mechBadgeText(card);
  return t ? `<span class="mech-badge">${t.startsWith("盾") ? pxInlineIcon("block") : ""}${t}</span>` : "";
}

function cardHtml(card) {
  const lv = card.level ? `<span class="lvl">★${card.level}</span>` : "";
  if (card.type === "number") {
    const hint = diceHintParts(card);
    return `<div class="card number big${hint.famClass}">${numberFaceHtml(card)}${lv}${hint.iconHtml}${chargeTagHtml(card)}</div>`;
  }
  if (card.type === "curse") {
    return `<div class="card curse big">${pxInlineIcon("curse")}${lv}</div>`;
  }
  if (card.type === "mech") {
    const m = MECHANISMS[card.mech];
    const green = typeof GREEN_MECHS !== "undefined" && GREEN_MECHS.includes(card.mech) ? " green" : "";
    return `<div class="card mech big${green}">${pxSvg(m.icon)}${lv}${mechBadgeHtml(card)}<div class="card-name">${m.name}</div></div>`;
  }
  const f = FUNC_CARDS[card.func];
  return `<div class="card func big">${pxSvg(f.icon)}${lv}<div class="card-name">${f.name}</div></div>`;
}

// 怪物名稱與頭像（種類由 MONSTER_TYPES 決定；雙特性時名稱追加第二特性出處）
function renderMonsterInfo() {
  if (battle.monsterHp > 0 && monsterHudDeath) clearMonsterDeathMarks();
  const def = MONSTER_TYPES[battle.monsterType];
  if (!def) return;
  // 雙特性顯示：附加特性來自哪隻怪物，就借用它的名字標記（例：史萊姆 × 冰霜）
  const extraKey = battle.monsterExtraTrait || null;
  const extraDef = extraKey
    ? Object.keys(MONSTER_TYPES).find(k => MONSTER_TYPES[k].trait === extraKey && k !== battle.monsterType)
    : null;
  const shownName = extraDef ? `${def.name} × ${MONSTER_TYPES[extraDef].name}` : def.name;
  const shownDesc = extraDef
    ? `${def.desc}／${MONSTER_TYPES[extraDef].desc}` : def.desc;
  const nameEl = document.getElementById("monster-name");
  if (nameEl) {
    nameEl.textContent = shownName;
    nameEl.setAttribute("data-desc", shownDesc);
  }
  const av = document.getElementById("monster-avatar");
  if (av) av.innerHTML = pxSvg(def.icon);
  // 怪物特性說明卡（放在怪物陣型正下方，不必去日誌裡翻）
  const traitEl = document.getElementById("monster-trait");
  if (traitEl) {
    traitEl.textContent = shownDesc;
    traitEl.setAttribute("data-desc", `${shownName}：${shownDesc}`);
  }
}

// 可熔合高光（v1.4.6）：renderBattle／局部重繪前重算一次，「這對卡按確認會熔合」的格子查表加 class
let fuseReadyCache = new Set();
// v1.6.x 落點快取：每組配對「主材料 A（會被滑入合體的那格）」的佔格——
// 搭配方向箭頭（B → A）讓玩家在按「確認攻擊」前就預判哪張會滑向哪張
let fuseAnchorCache = new Set();
function refreshFuseReadyCells() {
  fuseReadyCache = (typeof fuseReadyCells === "function") ? fuseReadyCells() : new Set();
  fuseAnchorCache = new Set();
  if (!fuseReadyCache.size || typeof fieldMergePreviewPairs !== "function" ||
      typeof footprintOf !== "function" || !battle.board) return;
  for (const p of fieldMergePreviewPairs()) {
    footprintOf(battle.board, p.a).forEach(cl => fuseAnchorCache.add(cl.r + "," + cl.c));
  }
}

// v1.5.0 敵棋光環拖曳預覽：採用 AI 2 的 showEnemyAuraPreview／hideEnemyAuraPreview
// （innerHTML 快照還原＋.enemy-warning 紅框＋enemyEffectiveAttack 同源算式），見下方實作。

/* ============================================================
 * 【融合方向箭頭】（v1.4.10）佈陣時，相鄰且「按確認攻擊會自動熔合」的兩張卡，
 *   在兩格接縫正中間浮出「B → A」方向箭頭＋產物微縮標籤。
 *   與 fuseReadyCells() 同一套掃描（正交相鄰、掃描序前張＝主材料 A／錨點格，
 *   後張＝副材料 B）與代價過濾——箭頭由 B 指向 A，代表 B 會被吸入 A 原地合成。
 *   浮層掛在 .board-stage（#board 的父層，inset 對齊），pointer-events:none，
 *   不進 #board 以免破壞 renderBoardCellsAt 依賴的 children[idx] 索引。
 * ============================================================ */
let fuseArrowEls = [];
function clearFuseArrows() {
  fuseArrowEls.forEach(el => { if (el && el.remove) el.remove(); });
  fuseArrowEls = [];
}

function refreshFuseArrows() {
  clearFuseArrows();
  if (!battle.board || battle.fieldMergeUsed || battle.animating ||
      battle.gameOver || battle.phase === "SETTLING") return;
  // v1.4.11：改用共用配對掃描 fieldMergePreviewPairs()（配方優先＋usedCells 鎖定）
  //   → 箭頭與高光／日誌預告看到的是同一份「真正會合」配對，多組同時顯示
  if (typeof fieldMergePreviewPairs !== "function") return;
  const boardEl = document.getElementById("board");
  const stage = document.getElementById("board-stage") || (boardEl && boardEl.parentNode);
  if (!stage || !stage.appendChild) return;
  const N = CONFIG.gridSize;
  for (const p of fieldMergePreviewPairs()) {
    const el = document.createElement("div");
    el.className = "fuse-arrow";
    const dir = p.dr === 1 ? "⬆" : "⬅";   // 垂直：B 在下被往上吸進 A；水平：B 在右被往左吸進 A
    // v1.4.14：純方向箭頭（無文字、無底框）——產物名由左側「本回合可熔合」面板與游標預覽顯示
    el.innerHTML = `<span class="fa-dir">${dir}</span>`;
    el.style.left = ((p.c + p.c2 + 1) / 2 / N * 100) + "%";   // 兩格中心＝接縫正中（百分比不受字體縮放影響）
    el.style.top = ((p.r + p.r2 + 1) / 2 / N * 100) + "%";
    stage.appendChild(el);
    fuseArrowEls.push(el);
  }
}

let boardKillFxTimers = [];
let boardKillFxLayers = [];
let boardKillFxGeneration = 0;
let boardKillFxMode = null;
const BOARD_KILL_WAVE_CLASSES = ["board-wave-gold", "board-wave-red", "board-wave-boss-surge"];

function clearBoardKillFx() {
  boardKillFxGeneration++;
  boardKillFxTimers.forEach(timer => clearTimeout(timer));
  boardKillFxTimers = [];
  boardKillFxLayers.forEach(({ cell, layer }) => {
    if (cell && cell.classList) cell.classList.remove(...BOARD_KILL_WAVE_CLASSES);
    if (layer && layer.remove) layer.remove();
  });
  boardKillFxLayers = [];
  boardKillFxMode = null;
  const board = (typeof document !== "undefined" && document) ? document.getElementById("board") : null;
  const stage = (typeof document !== "undefined" && document)
    ? document.getElementById("board-stage") : null;
  if (board && board.classList) board.classList.remove("shock-ring-outer", "shock-ring-boss");
  if (stage && stage.classList) stage.classList.remove("board-kill-flash", "board-kill-boss");
}

function replaceBoardKillWave(cells, phase, generation) {
  if (generation !== boardKillFxGeneration) return;
  cells.forEach(cell => {
    if (cell.classList) cell.classList.remove(...BOARD_KILL_WAVE_CLASSES);
    for (let i = boardKillFxLayers.length - 1; i >= 0; i--) {
      if (boardKillFxLayers[i].cell !== cell) continue;
      const oldLayer = boardKillFxLayers[i].layer;
      if (oldLayer && oldLayer.remove) oldLayer.remove();
      boardKillFxLayers.splice(i, 1);
    }
    if (!phase) return;
    if (cell.classList) cell.classList.add(phase);
    const layer = document.createElement("div");
    layer.className = "board-wave-layer " + phase;
    cell.appendChild(layer);
    boardKillFxLayers.push({ cell, layer });
  });
}

function scheduleBoardKillFx(delay, callback, generation) {
  const timer = setTimeout(() => {
    if (generation === boardKillFxGeneration) callback();
  }, delay);
  boardKillFxTimers.push(timer);
}

function playEnemyKillBoardFx(isBoss) {
  if (typeof feedbackMotionOff === "function" && feedbackMotionOff()) {
    clearBoardKillFx();
    return false;
  }
  const board = document.getElementById("board");
  const stage = document.getElementById("board-stage") || (board && board.parentNode);
  const size = CONFIG.gridSize || 5;
  const cells = board && board.children
    ? Array.from(board.children).filter(cell =>
      cell.classList && cell.classList.contains("cell")).slice(0, size * size)
    : [];
  if (!board || !stage || cells.length < size * size) return false;
  if (boardKillFxMode === "boss" || (boardKillFxMode === "normal" && !isBoss)) return true;

  clearBoardKillFx();
  const generation = boardKillFxGeneration;
  const boss = !!isBoss;
  const stepMs = boss ? 55 : 75;
  const finishMs = boss ? 880 : 560;
  boardKillFxMode = boss ? "boss" : "normal";
  board.classList.add("shock-ring-outer");
  if (boss) board.classList.add("shock-ring-boss");
  stage.classList.add("board-kill-flash");
  if (boss) stage.classList.add("board-kill-boss");

  const center = Math.floor(size / 2);
  const rings = new Map();
  cells.forEach((cell, index) => {
    const r = Math.floor(index / size);
    const c = index % size;
    const distance = Math.hypot(r - center, c - center);
    const key = distance.toFixed(3);
    if (!rings.has(key)) rings.set(key, { distance, cells: [] });
    rings.get(key).cells.push(cell);
  });
  rings.forEach(ring => {
    const delay = Math.round(ring.distance * stepMs);
    const playGold = () => replaceBoardKillWave(ring.cells, "board-wave-gold", generation);
    if (delay === 0) playGold();
    else scheduleBoardKillFx(delay, playGold, generation);
    scheduleBoardKillFx(delay + 140, () =>
      replaceBoardKillWave(ring.cells, "board-wave-red", generation), generation);
    if (boss) {
      scheduleBoardKillFx(delay + 210, () =>
        replaceBoardKillWave(ring.cells, "board-wave-boss-surge", generation), generation);
      scheduleBoardKillFx(delay + 420, () =>
        replaceBoardKillWave(ring.cells, null, generation), generation);
    } else {
      scheduleBoardKillFx(delay + 290, () =>
        replaceBoardKillWave(ring.cells, null, generation), generation);
    }
  });
  scheduleBoardKillFx(finishMs, clearBoardKillFx, generation);
  return true;
}

// v1.4.3：單一棋盤格的 DOM 建構（renderBattle 全量重繪與戰地熔合局部重繪共用同一份邏輯）
function buildBoardCell(r, c, effByCell, displayMode) {
  const cell = document.createElement("div");
  const card = battle.board[r][c];
  const shape = card ? cardShape(card) : null;
  const isMulti = !!shape && (shape.w > 1 || shape.h > 1);
  const isAnchor = !card ? false : !isMulti || (card.anchor && card.anchor.r === r && card.anchor.c === c);
  // 特殊骰種類提示：棋盤格內框色＋小圖示（v1.3.1）
  const cellHint = (card && card.type === "number") ? diceHintParts(card) : { famClass: "", iconHtml: "" };
  cell.className = "cell" + (card ? " filled" : "") + (isMulti ? " multi" : "") +
    (card && card.type === "mech" ? " mech" : "") +
    (card && card.type === "func" ? " func" : "") +   // 白色物品卡放上棋盤：白籌碼
    (card && card.type === "mech" && typeof GREEN_MECHS !== "undefined" && GREEN_MECHS.includes(card.mech) ? " green" : "") +
    cellHint.famClass;
  // 可熔合高光：這兩張卡按「確認攻擊」會自動熔合 → 金框脈動（v1.4.6）
  // v1.6.x：再掛 fuse-anchor 標出「落點」（方向箭頭指過去的合體目的地），
  // 讓玩家在佈陣階段就預判「哪一張會滑向哪一張」
  if (card && fuseReadyCache && fuseReadyCache.has(r + "," + c)) {
    cell.classList.add("fuse-ready");
    if (fuseAnchorCache && fuseAnchorCache.has(r + "," + c)) cell.classList.add("fuse-anchor");
  }
  // 選了手牌時，空格子輕微發光提示（柔和，不刺眼）
  if (!card && battle.selectedHandIndex >= 0) cell.classList.add("targetable");
  // 冰霜法師：凍結格不能放卡
  if (!card && battle.frozenCells && battle.frozenCells.has(r + "," + c)) {
    cell.classList.add("frozen");
    cell.innerHTML = pxSvg("ui_ice_crystal");
    cell.setAttribute("data-desc", "被冰霜法師凍結：本回合不能放卡");
  }
  // v1.5.0/5.1 敵方棋子（AI 3 平行層）：board 格為 null 但 enemyAt(r,c) 有棋 → 渲染敵方棋子。
  //   暗紅像素框＋深紅微光底＋怪物像素圖示＋右下攻擊徽章；禁拖曳禁點擊（不攔放置流程）。
  //   敵棋資料沒有 type／mech／func，必須在通用渲染分支之前早期返回，避免查表炸裂。
  //   v1.5.1 光環顯示：已放置的範圍機制卡波及此棋 → 徽章直接顯示「6→12」＋紅框（與
  //   showEnemyAuraPreview 的拖曳預覽同一條 enemyEffectiveAttack 算式）。
  const epPiece = (!card && typeof enemyAt === "function") ? enemyAt(r, c) : null;
  if (epPiece) {
    cell.className += " enemy-pawn";
    // v1.7.25：預計真傷足以收掉這顆敵棋 → 格內亮「真傷斬殺」角標（文字走 CSS ::after）
    if (truePreviewCache && truePreviewCache.lethalPieces &&
        !battle.animating && battle.phase !== "SETTLING" &&
        truePreviewCache.lethalPieces.indexOf(epPiece) >= 0) {
      cell.className += " true-lethal";
    }
    const eff = (typeof enemyEffectiveAttack === "function") ? enemyEffectiveAttack(epPiece) : epPiece.attack;
    // v1.6.0：紅框/紅字只代表「被玩家的無差別光環波及」；敵方自家機制卡的增益不算警告，
    //   但數字仍顯示加成後的實際攻擊（含敵方機制卡），才不會低估反擊傷害。
    const playerAura = (typeof enemyAuraList === "function") ? enemyAuraList(epPiece) : [];
    const auraHit = playerAura.length > 0 && eff != null && epPiece.attack != null && eff !== epPiece.attack;
    if (auraHit) cell.className += " aura-hit";
    const atk = auraHit ? `${epPiece.attack}→${eff}` : (epPiece.attack != null ? epPiece.attack : "?");
    // v1.5.2：棋子本體包一層 .ep-fig——放下狀態整顆跳出到棋盤正後方舞台線只動它，
    //   格子留在原位畫虛線佔位；--r 讓每列跳到同一條舞台線、群怪另算 --ep-dx 避免同欄疊圖或鄰欄狀態框重疊。
    if (cell.style && cell.style.setProperty) {
      cell.style.setProperty("--r", r);
      const alive = (typeof aliveEnemyPieces === "function") ? aliveEnemyPieces().slice() : [];
      if (alive.length >= 2) {
        alive.sort((a, b) => (a.c - b.c) || (a.r - b.r));
        const idx = alive.indexOf(epPiece);
        if (idx >= 0) {
          const step = alive.length >= 5 ? 80 : alive.length === 4 ? 84 : alive.length === 3 ? 88 : 96;
          const stageX = (idx - (alive.length - 1) / 2) * step;
          const dx = Math.round((2 - c) * 54 + stageX);
          cell.className += " ep-spread";
          cell.style.setProperty("--ep-dx", dx + "px");
        }
      }
    }
    // v1.6.0：敵棋＝紫色卡面（拿起）＋立繪（放下）雙態，內容由 enemy-board.js 產生；
    //   css/enemy-cards.css 依 #battle-view.is-gauntlet／.board-down 決定顯示哪一個。
    // v1.7.26：這顆敵棋會被真傷預扣多少（與血條預扣／拆解列共用同一份試算）
    const epCut = (truePreviewCache && truePreviewCache.splashEach > 0 &&
      !battle.animating && battle.phase !== "SETTLING")
      ? Math.min(epPiece.hp || 0, truePreviewCache.splashEach) : 0;
    const epCutText = epCut > 0
      ? ` ／ 預計真傷 -${epCut} → 剩 ${Math.max(0, (epPiece.hp || 0) - epCut)}`
      : "";
    cell.innerHTML = (typeof enemyPieceInnerHtml === "function")
      ? enemyPieceInnerHtml(epPiece, { trueCut: epCut })
      : `<span class="ep-fig">${pxSvg(epPiece.icon || "monster")}<span class="enemy-atk">${atk}</span></span>`;
    cell.setAttribute("data-desc",
      ((typeof enemyPieceDesc === "function")
        ? enemyPieceDesc(epPiece)
        : `敵方棋子：攻擊力 ${atk}${auraHit ? "（受範圍機制卡光環波及）" : ""}／血量 ${epPiece.hp != null ? epPiece.hp : "?"}（打倒全部棋子獲勝）`) + epCutText);
    return cell;   // 不掛 setupPointerDrag／滑過預覽：敵格完全不可互動
  }
  // 防禦性舊契約：若敵棋資料直接放進 board 格（owner === "enemy"）也照樣渲染
  if (card && card.owner === "enemy") {
    cell.className += " enemy-pawn";
    const atk = card.value != null ? card.value : "?";
    if (cell.style && cell.style.setProperty) cell.style.setProperty("--r", r);
    cell.innerHTML = `<span class="ep-fig">${pxSvg(card.icon || "monster")}<span class="enemy-atk">${atk}</span></span>`;
    cell.setAttribute("data-desc",
      `${card.name || "敵方棋子"}：攻擊力 ${atk}（受機制卡無差別光環波及時數值會變）`);
    return cell;   // 不掛 setupPointerDrag／滑過預覽：敵格完全不可互動
  }
  if (card) {
    let liveDesc = "";
    if (isAnchor) {
      if (card.type === "number") {
        const p = effByCell[r + "," + c];
        const raw = Math.round(p ? p.raw : card.value);
        const shown = Math.round(p ? p.value : card.value);
        if (p && shown !== raw) {
          cell.classList.add("buffed");
          if (displayMode === "arrow") {
            // 5 → 10 一行顯示
            cell.innerHTML = cellHint.iconHtml + `<span class="val-arrow">${raw}→${shown}</span>`;
          } else if (displayMode === "plain") {
            // 只顯示結算後數值，不加原值（純骰走 textContent 原路）
            if (cellHint.iconHtml) cell.innerHTML = cellHint.iconHtml + shown;
            else cell.textContent = shown;
          } else {
            // 大字顯示結算後數值，小字劃掉原始值
            cell.innerHTML = cellHint.iconHtml + `<span class="val-eff">${shown}</span><span class="val-raw">${raw}</span>`;
          }
          liveDesc = ` ／ 本回合實際 ${shown}`;
        } else {
          if (cellHint.iconHtml) cell.innerHTML = cellHint.iconHtml + shown;
          else cell.textContent = shown;
        }
      } else if (card.type === "curse") { cell.classList.add("curse-cell"); cell.innerHTML = pxInlineIcon("curse"); }
      else {
        cell.innerHTML = (card.type === "mech"
          ? pxSvg(MECHANISMS[card.mech].icon) + mechBadgeHtml(card)
          : pxSvg(FUNC_CARDS[card.func].icon));
        // v1.5.0 無差別光環警示：這張範圍機制卡會波及敵棋 → ⚠️ 角標＋紅框（CSS ::after）
        if (card.type === "mech" && typeof mechAffectsEnemy === "function" &&
            mechAffectsEnemy(card, r, c)) {
          cell.classList.add("aura-danger");
        }
      }
      // 升級／融合後的星數：棋盤格右上角也要顯示（手牌用 cardHtml 已有）
      if (card.level > 0 && card.type !== "curse") {
        const lvEl = document.createElement("span");
        lvEl.className = "lvl";
        lvEl.textContent = "★" + card.level;
        cell.appendChild(lvEl);
      }
    } else {
      cell.classList.add("multi-body");
    }
    cell.setAttribute("data-desc", cardDesc(card) + liveDesc);
  }
  setupPointerDrag(cell, card ? { from: "board", r, c } : null, card,
    () => { if (battle.board[r][c]) removeFromCell(r, c); else placeOnCell(r, c); });
  // v1.4.5 點選放置流程的熔合預覽：已選手牌滑過空格 → 即時預覽戰地熔合；
  // v1.5.1 追加敵方光環警告：選的是機制卡 → 光環範圍涵蓋的敵方棋子即時變紅（AI 3 光環的前端層）
  // 拖曳流程由 drag.js 直接呼叫（pointer capture 期間 mouseenter 不會落到格子）
  cell.addEventListener("mouseenter", (e) => {
    if (battle.animating || battle.gameOver || battle.phase === "SETTLING") return;
    if (battle.selectedHandIndex < 0 || battle.board[r][c]) return;
    const sel = battle.hand[battle.selectedHandIndex];
    if (!sel) return;
    showFieldFusePreview(sel, r, c, e.clientX, e.clientY);
    showEnemyAuraPreview(sel, r, c);
  });
  cell.addEventListener("mouseleave", () => { hideFieldFusePreview(); hideEnemyAuraPreview(); });
  return cell;
}

/* ============================================================
 * 【敵方光環警告預覽】（v1.5.1，AI 3 的「機制卡無差別光環」前端層）
 *   拖曳／點選機制卡滑過 5×5 格子 → 光環範圍涵蓋的敵方棋子：
 *     ① 格子加 .enemy-warning：紅色警告脈動邊框
 *     ② 攻擊徽章即時顯示「6→12」（原值→光環後數值，紅字放大）
 *   判定與數值優先交給 AI 3 的核心 API（enemy-board.js，已 typeof 防衛）：
 *     aliveEnemyPieces()／enemyAuraList(piece, extra)／enemyEffectiveAttack(piece, extra)
 *   ——extra 即「假想放置 { card, r, c }」，與他們的反擊結算同一條算式。
 *   核心 API 不在場時退化：掃 board 上 owner:"enemy" 的格＋mechParams scope 幾何判定；
 *   敵棋沒被波及就完全不警示。回傳值＝本次警示的敵格數（測試用）。
 *   離開／放下／結算 → hideEnemyAuraPreview() 全部還原（innerHTML 原樣回存）。
 * ============================================================ */
let enemyWarnCells = [];   // 本次預覽動過的敵格（還原用）

function hideEnemyAuraPreview() {
  enemyWarnCells.forEach(({ el, prevHtml }) => {
    if (!el) return;
    if (el.classList) el.classList.remove("enemy-warning");
    el.innerHTML = prevHtml;   // 原本就是 buildBoardCell 的輸出，存回即完全還原
  });
  enemyWarnCells = [];
}

function showEnemyAuraPreview(card, r, c, opts) {
  hideEnemyAuraPreview();
  if (!card || !battle.board) return 0;
  if (card.type !== "mech") return 0;
  if (battle.animating || battle.gameOver || battle.phase === "SETTLING") return 0;
  const boardEl = document.getElementById("board");
  if (!boardEl || !boardEl.children) return 0;
  const N = CONFIG.gridSize;
  const useCore = (typeof aliveEnemyPieces === "function" &&
    typeof enemyEffectiveAttack === "function");
  const extra = { card, r, c };   // 假想放置：與 AI 3 的 enemyAuraList(extra) 契約一致
  const valueAt = (opts && typeof opts.enemyValueAt === "function") ? opts.enemyValueAt : null;
  let warned = 0;
  const handle = (piece, rr, cc) => {
    const el = boardEl.children[rr * N + cc];
    if (!el) return;
    const prevHtml = el.innerHTML;
    if (el.classList) el.classList.add("enemy-warning");
    let next = valueAt ? valueAt(rr, cc) : null;
    if (next == null && useCore) next = enemyEffectiveAttack(piece, extra);
    if (next != null) {
      const cur = piece.attack != null ? piece.attack : piece.value;
      // v1.6.0：預覽也走同一份卡面＋立繪結構，紫卡與立繪上的數字同步變成「原值→新值」
      el.innerHTML = (typeof enemyPieceInnerHtml === "function")
        ? enemyPieceInnerHtml(piece, { warnAtk: String(next), warnFrom: String(cur) })
        : `${pxSvg(piece.icon || "monster")}<span class="enemy-atk warn">${next}</span>`;
    }
    enemyWarnCells.push({ el, prevHtml });
    warned++;
  };
  if (useCore) {
    for (const p of aliveEnemyPieces()) {
      // 這張卡放 (r,c) 是否真的進入該棋子的光環（AI 3 的權威判定；非光環機制卡回 []）
      const affected = (typeof enemyAuraList === "function")
        ? enemyAuraList(p, extra).some(m => m.card === card)
        : false;
      if (affected) handle(p, p.r, p.c);
    }
    return warned;
  }
  // 退化路徑（核心未載入）：敵棋直接放 board 格（owner === "enemy"），UI 幾何近似判定
  const scope = (mechParams(card).scope) || "around";
  const cells = shapeCells(card, r, c);
  for (let rr = 0; rr < N; rr++) {
    for (let cc = 0; cc < N; cc++) {
      const cd = battle.board[rr][cc];
      if (!cd || cd.owner !== "enemy") continue;
      const hit = cells.some(p => {
        if (scope === "row") return p.r === rr;
        if (scope === "col") return p.c === cc;
        if (scope === "rowcol") return p.r === rr || p.c === cc;
        if (scope === "cross") return Math.abs(p.r - rr) + Math.abs(p.c - cc) === 1;
        if (scope === "diag") return Math.abs(p.r - rr) === Math.abs(p.c - cc);
        if (scope === "all") return true;
        return Math.abs(p.r - rr) <= 1 && Math.abs(p.c - cc) <= 1;   // around（預設）
      });
      if (hit) handle(cd, rr, cc);
    }
  }
  return warned;
}

/* ============================================================
 * 【棋盤拿起／放下雙態】（v1.5.3）
 *   拿起（預設）：佈陣特寫——棋盤上緣 top 112px、敵棋站在盤內格。
 *   放下：交鋒舞台——棋盤整塊往下沉 53px（top 165px）並微幅下傾收縮，
 *      在怪物血條與棋盤上緣之間留出舞台高度，敵棋依原欄位（col 0..4）
 *      「跳出」並排站在棋盤正後方舞台線（盤內原格留虛線佔位）。
 *      v1.5.3：手牌區與操作提示列維持原位置可見（不再 display:none），
 *      所以右下角「拿起棋盤」與「確認攻擊」兩態座標完全相同；
 *      操作鎖定交給 .is-resolving（真的按下確認攻擊、播結算動畫時才鎖）。
 *      DAMAGE 總傷害框已搬到右側欄聖物卡下方，只在結算演出期間（.is-resolving）出現。
 *   純 UI 狀態（#battle-view.is-gauntlet），不碰任何傷害計算；
 *   確認攻擊自動放下、結算完進下一回合由 renderBattle 自動收回拿起。
 * ============================================================ */
function isBoardDown() {
  const v = document.getElementById("battle-view");
  return !!(v && v.classList && v.classList.contains("is-gauntlet"));
}

function setBoardLift(lifted) {
  const v = document.getElementById("battle-view");
  if (!v || !v.classList) return;
  // v1.6.0：放下狀態同時掛 .board-down（對外語意名稱），與既有的 .is-gauntlet 等價；
  //   敵方紫色卡牌的交鋒態切換（卡面 ↔ 立繪）兩種選擇器都認。
  if (lifted) { v.classList.remove("is-gauntlet"); v.classList.remove("board-down"); }
  else { v.classList.add("is-gauntlet"); v.classList.add("board-down"); }
  const btn = document.getElementById("lift-btn");
  if (btn) {
    btn.textContent = lifted ? "放下棋盤" : "拿起棋盤";
    // 視角切換鈕是 toggle：讓讀屏與樣式知道目前是不是「放下」狀態
    if (typeof btn.setAttribute === "function") {
      btn.setAttribute("aria-pressed", lifted ? "false" : "true");
    }
  }
}

// v1.4.3：只重建傳入座標集合的棋盤格（戰地熔合用，避免結算動畫途中整盤 innerHTML 重建造成閃爍）// cells：[{r,c}] 或 Set<"r,c">
function renderBoardCellsAt(cells) {
  const list = [];
  if (Array.isArray(cells)) list.push(...cells);
  else if (cells && cells.forEach) cells.forEach(v => list.push(v));
  if (!list.length) return;
  const boardEl = document.getElementById("board");
  if (!boardEl) return;
  const displayMode = (typeof OPTIONS !== "undefined" ? OPTIONS.display : "buffed");
  const preview = displayMode === "off" ? null : previewDamage();
  const effByCell = {};
  if (preview) preview.numbers.forEach(n => { effByCell[n.r + "," + n.c] = n; });
  refreshFuseReadyCells();   // 局部重繪也要重算可熔合高光，否則重建的格子會掉 class
  const seen = new Set();
  for (const item of list) {
    const key = (typeof item === "string") ? item : item.r + "," + item.c;
    if (seen.has(key)) continue;
    seen.add(key);
    const parts = key.split(",");
    const r = Number(parts[0]), c = Number(parts[1]);
    if (!(r >= 0 && r < CONFIG.gridSize && c >= 0 && c < CONFIG.gridSize)) continue;
    const idx = r * CONFIG.gridSize + c;
    if (idx >= boardEl.children.length) continue;
    const fresh = buildBoardCell(r, c, effByCell, displayMode);
    const old = boardEl.children[idx];
    // 原格若帶著尚未播完的動畫 class，搬到新格讓特效不中斷（發光／彈跳）
    if (old && old.classList && typeof old.classList.contains === "function") {
      ["glow", "pop", "bounce", "merge-pulse"].forEach(cls => {
        if (old.classList.contains(cls)) fresh.classList.add(cls);
      });
    }
    if (Array.isArray(boardEl.children)) {
      // 測試環境的假 DOM（children 為陣列）：直接原地替換
      boardEl.children[idx] = fresh;
    } else {
      // 真實瀏覽器：移除舊格後插回原位（append 會排到最後，會破壞棋盤順序）
      boardEl.removeChild(old);
      if (boardEl.children.length === idx) boardEl.appendChild(fresh);
      else boardEl.insertBefore(fresh, boardEl.children[idx]);
    }
  }
  refreshFuseArrows();   // v1.4.10：局部重繪後重算方向箭頭（結算中守衛會自動清空不殘留）
}

/* ============================================================
 * 【戰地熔合放置預覽】（v1.4.5）拖曳／點選放置前滑過格子：若「這格放這張卡」
 *   會在確認攻擊時自動熔合 → 游標旁浮出「材料 ＋ 材料 → 產物」小面板，
 *   對象卡的佔格加 .preview-fuse 紅框脈動。面板 pointer-events:none，
 *   不攔拖曳、不擋點擊；離開棋盤／放下卡／進結算時即收起。
 * ============================================================ */
let fieldFusePreviewEl = null;
let fieldFuseCells = [];   // 這次預覽高亮了哪些格：收預覽時精準還原（不掃全 DOM）
let fieldFusePreviewKey = "";   // 目前面板對應的簽章（同格同卡只更新位置，不重建 DOM）

function hideFieldFusePreview() {
  fieldFusePreviewKey = "";
  if (fieldFusePreviewEl && fieldFusePreviewEl.remove) fieldFusePreviewEl.remove();
  fieldFusePreviewEl = null;
  for (let i = 0; i < fieldFuseCells.length; i++) {
    const el = fieldFuseCells[i];
    if (el && el.classList) el.classList.remove("preview-fuse");
  }
  fieldFuseCells = [];
}

// 面板定位（v1.7.0）：只寫 transform，left/top 固定 0 —— 每幀移動都在合成層完成
function positionFieldFusePreview(x, y) {
  const panel = fieldFusePreviewEl;
  if (!panel || !panel.style) return;
  const px = (typeof x === "number") ? x : 0;
  const py = (typeof y === "number") ? y : 0;
  const vw = (typeof window !== "undefined" && window.innerWidth) || 1280;
  const vh = (typeof window !== "undefined" && window.innerHeight) || 900;
  // 游標跟隨：往右下偏移避開拖曳鬼影；快撞視窗邊緣就翻到左側／夾在上下緣內
  const left = (px + 22 + 300 > vw ? Math.max(8, px - 320) : px + 22);
  const top = Math.max(8, Math.min(py - 24, vh - 150));
  if (panel.style.left !== undefined) { panel.style.left = "0px"; panel.style.top = "0px"; }
  panel.style.transform = "translate3d(" + left + "px, " + top + "px, 0)";
}

function showFieldFusePreview(card, r, c, x, y) {
  if (battle.animating || battle.gameOver) { hideFieldFusePreview(); return; }
  const info = previewFieldFusionAt(card, r, c);
  if (!info) { hideFieldFusePreview(); return; }
  // 同一個落點、同一組材料：面板內容不變 → 只挪位置（拖曳每幀都走這條快路徑）
  const key = r + "," + c + "|" + cardDesc(info.a) + "→" + cardDesc(info.res.card);
  if (fieldFusePreviewEl && fieldFusePreviewKey === key) {
    positionFieldFusePreview(x, y);
    return;
  }
  hideFieldFusePreview();
  // 對象卡佔格高亮：放置目標格自己有 preview-ok 綠框，對象格給紅框脈動
  const boardEl = document.getElementById("board");
  (info.partnerCells || []).forEach(p => {
    const el = boardEl && boardEl.children && boardEl.children[p.r * CONFIG.gridSize + p.c];
    if (el && el.classList) { el.classList.add("preview-fuse"); fieldFuseCells.push(el); }
  });
  // 面板：材料A ＋ 材料B → 產物（主材料是掃描順序的前一張，與實際合成一致）
  const panel = document.createElement("div");
  panel.id = "field-fuse-preview";
  panel.className = "merge-preview field-fuse-preview";
  const title = document.createElement("p");
  title.className = "mp-title";
  title.innerHTML = `${pxInlineIcon("ui_alembic")} 戰地熔合預覽（確認攻擊時自動合成）`;
  panel.appendChild(title);
  const row = document.createElement("div");
  row.className = "mp-row";
  const mkSlot = (cd, tag) => {
    const slot = document.createElement("div");
    slot.className = "mp-slot";
    const tagEl = document.createElement("div");
    tagEl.className = "mp-tag";
    tagEl.textContent = tag;
    slot.appendChild(tagEl);
    const box = document.createElement("div");
    box.innerHTML = cardHtml(cd);
    slot.appendChild(box);
    return slot;
  };
  row.appendChild(mkSlot(info.a, "材料"));
  const plus = document.createElement("div");
  plus.className = "mp-op";
  plus.textContent = "＋";
  row.appendChild(plus);
  row.appendChild(mkSlot(info.b, "材料"));
  const arrow = document.createElement("div");
  arrow.className = "mp-op";
  arrow.textContent = "→";
  row.appendChild(arrow);
  const out = document.createElement("div");
  out.className = "mp-out";
  out.innerHTML = cardHtml(info.res.card);
  row.appendChild(out);
  panel.appendChild(row);
  const note = document.createElement("p");
  note.className = "mp-note";
  note.textContent = "兩張材料會永久消失（盤面上每組相鄰配方都會自動合成）" +
    (info.res.cost ? "，代價" + mergeCostText(info.res.cost) : "") + "。";
  panel.appendChild(note);
  document.body.appendChild(panel);
  fieldFusePreviewEl = panel;
  fieldFusePreviewKey = key;
  positionFieldFusePreview(x, y);
}

/* ============================================================
 * 【提示合併＋選牌快路徑】（v1.7.23，v1.7.24 修正）
 *   可熔合提示面板每次要掃約 600 組 findMerge，同一幀內多次請求只算一次；
 *   __test 或沒有 requestAnimationFrame 時一律同步（測試與舊瀏覽器行為不變）。
 *   v1.7.24：互動路徑改回全量重建——多格卡從身體格觸發時，格層 dirty 集合以 (r,c)
 *   當左上角會漏掉錨點方向的格子（clearCardAt 清的是整個 footprint），殘留舊卡圖；
 *   而且預覽數字／敵棋徽章是全盤相依，只重建少數格也會留下舊值。
 *   唯一保留的部分更新是「選牌」：只切 class，不重建任何格子。
 * ============================================================ */
let fusionHintsRaf = 0;

function scheduleFusionHints() {
  if (typeof __test !== "undefined" || typeof requestAnimationFrame !== "function") {
    paintBattlePreviews();
    return;
  }
  if (fusionHintsRaf) return;
  fusionHintsRaf = requestAnimationFrame(() => {
    fusionHintsRaf = 0;
    paintBattlePreviews();   // v1.7.25：提示＋真傷拆解＋乘區徽章共用同一幀
  });
}

function cancelScheduledFusionHints() {
  if (!fusionHintsRaf) return;
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(fusionHintsRaf);
  fusionHintsRaf = 0;
}

// 選牌／取消選牌只改空白格的 .targetable（條件與 buildBoardCell 一致），不重建任何節點。
function refreshTargetableCells() {
  const boardEl = document.getElementById("board");
  if (!boardEl || !boardEl.children) return;
  const picked = battle.selectedHandIndex >= 0;
  for (let r = 0; r < CONFIG.gridSize; r++) {
    for (let c = 0; c < CONFIG.gridSize; c++) {
      const el = boardEl.children[r * CONFIG.gridSize + c];
      if (!el || !el.classList) continue;
      if (!battle.board[r][c] && picked) el.classList.add("targetable");
      else el.classList.remove("targetable");
    }
  }
}

/* ============================================================
 * 【出招前可讀性：血條真傷預扣＋拆解列＋純乘區徽章】（v1.7.25）
 *   全部只讀盤面狀態，不參與傷害結算；更新一律跟「本回合可熔合」提示
 *   合併在同一幀（scheduleFusionHints 的 rAF），放牌不會多一次同步重排。
 *   拆解列嵌在左側可熔合面板底部、乘區徽章鎖在右側戰報欄頂部——
 *   兩者都不佔用棋盤與手牌之間的垂直空間。
 * ============================================================ */
let truePreviewCache = null;   // 本幀真傷試算（棋盤格內斬殺角標共用）
let multZonePref = null;       // localStorage 記憶體快取：null＝尚未讀取
let multZoneBound = false;
const MULT_ZONE_KEY = "pd_mult_zone";

function computeTruePreview() {
  return (typeof fusionTruePreview === "function") ? fusionTruePreview() : null;
}

// 棋盤上是否已有這張物品卡（放下即生效的乘區來源；確認攻擊時才套用數值）
function boardFuncCard(funcName) {
  if (!battle.board) return null;
  for (const row of battle.board) {
    for (const card of row) {
      if (card && card.type === "func" && card.func === funcName) return card;
    }
  }
  return null;
}

// 已啟動／本回合預備啟動的純乘區（只列名稱與倍率，不組成任何最終傷害算式）
function activeMultZones() {
  const out = [];
  if (!battle || battle.gameOver) return out;
  // 共鳴：已累積的融合倍率，或本回合預計熔合組數換算（每次熔合 +0.2）
  let fusion = battle.fusionMult || 1;
  if (typeof fusionTruePreview === "function") {
    const tp = fusionTruePreview();
    if (tp && tp.groups > 0) {
      const pred = Math.round((1 + 0.2 * tp.groups) * 100) / 100;
      if (pred > fusion) fusion = pred;
    }
  }
  if (fusion > 1) out.push({ label: "共鳴", val: "×" + fusion });
  // 狙擊：已套用的倍率，或棋盤上待結算的狙擊物品卡（1.5 + 0.2×等級）
  let pierce = battle.roundPierceMult || 1;
  if (!(pierce > 1)) {
    const pc = boardFuncCard("pierce");
    if (pc) pierce = Math.round((1.5 + 0.2 * (pc.level || 0)) * 10) / 10;
  }
  if (pierce > 1) out.push({ label: "狙擊", val: "×" + pierce });
  // 破防：已套用或棋盤上待結算
  if (battle.roundExpose || boardFuncCard("expose")) out.push({ label: "破防", val: "+30%" });
  const act = (typeof run !== "undefined" && run) ? run.act : null;
  if (act != null && act <= (CONFIG.desperActLow || 15)) {
    out.push({ label: "不屈", val: act <= 8 ? "×2" : "×1.5" });
  }
  return out;
}

function multZoneEnabled() {
  if (multZonePref !== null) return multZonePref;
  let raw = "1";
  try {
    if (typeof localStorage !== "undefined" && localStorage) {
      raw = localStorage.getItem(MULT_ZONE_KEY) || "1";
    }
  } catch (e) { raw = "1"; }   // 隱私模式／停用儲存：一律視為開啟，不影響戰鬥
  multZonePref = raw !== "0";
  return multZonePref;
}

function setMultZoneEnabled(on) {
  multZonePref = !!on;
  try {
    if (typeof localStorage !== "undefined" && localStorage) {
      localStorage.setItem(MULT_ZONE_KEY, on ? "1" : "0");
    }
  } catch (e) { /* 沒有儲存權限就只在本次戰鬥內生效 */ }
  paintMultZone();
}

function bindMultZoneToggle() {
  if (multZoneBound) return;
  const btn = document.getElementById("mult-zone-toggle");
  if (!btn || !btn.addEventListener) return;
  multZoneBound = true;
  btn.addEventListener("click", () => setMultZoneEnabled(!multZoneEnabled()));
}

function paintMultZone() {
  const bar = document.getElementById("mult-zone-bar");
  if (!bar || !bar.classList) return;
  const on = multZoneEnabled();
  // v1.7.26：關閉時只收 chips，面板與「乘區：開/關」鈕永遠留在畫面上，才能再打開
  bar.classList.remove("hidden");
  const btn = document.getElementById("mult-zone-toggle");
  if (btn) btn.textContent = on ? "乘區：開" : "乘區：關";
  const chips = document.getElementById("mult-zone-chips");
  const list = document.getElementById("mult-zone-chip-list");
  if (!chips || !list) return;
  if (on) {
    const zones = activeMultZones();
    const markup = zones.length
      ? zones.map(z => `<span class="mult-chip is-on">${z.label} <b>${z.val}</b></span>`).join("")
      : `<span class="mult-chip">無乘區</span>`;
    if (list.innerHTML !== markup) list.innerHTML = markup;
  }
  setUiFoldOpen(chips, on, btn);
}

// 真傷預扣＋拆解列＋乘區徽章：全部只寫既有節點，不重建棋盤
function paintPreBattleZones() {
  const tp = computeTruePreview();
  truePreviewCache = tp;
  // ① 怪物血條：硬邊斜紋預扣區段（剩餘血量右側那段）
  const bar = document.getElementById("monster-hp-true");
  const maxHp = Math.max(1, battle.monsterMaxHp || 0);
  const curHp = Math.min(maxHp, Math.max(0, battle.monsterHp || 0));
  // v1.7.30：牌面數字用「回合累計真傷」（所有熔合組 × 存活敵棋），條長才用剩血 clamp
  const roundTrue = (tp && tp.total) || 0;
  const cut = roundTrue > 0 ? Math.min(curHp, roundTrue) : 0;
  if (bar && bar.classList) {
    if (!roundTrue || curHp <= 0) {
      bar.classList.add("hidden");
      bar.classList.remove("is-full");
    } else {
      bar.classList.remove("hidden");
      // 斜紋自「扣完真傷後的剩血位置」一路貼到最右緣（= -N 框左邊界）
      const round1 = (v) => Math.round(v * 10) / 10;
      const remainPct = round1(Math.max(0, Math.min(100, ((curHp - cut) / maxHp) * 100)));
      const fillPct = round1(Math.max(0, Math.min(100, 100 - remainPct)));
      bar.style.left = remainPct + "%";
      bar.style.width = fillPct + "%";
      if (fillPct >= 100) bar.classList.add("is-full");
      else bar.classList.remove("is-full");
    }
  }
  const tag = document.getElementById("monster-hp-true-tag");
  if (tag && tag.classList) {
    if (!roundTrue || curHp <= 0) {
      tag.classList.add("hidden");
      tag.innerHTML = "";
    } else {
      tag.classList.remove("hidden");
      // 牌面只留「-N」＝回合累計真傷；完整算式收進 hover 提示
      tag.innerHTML = `-${roundTrue}`;
      tag.setAttribute("title", `回合真傷 ${roundTrue}／打掉後剩 ${Math.max(0, curHp - cut)}`);
    }
  }
  // ② 拆解列：嵌在左側「本回合可熔合」面板底部；沒有真傷就整列隱藏
  const strip = document.getElementById("splash-breakdown");
  if (strip && strip.classList) {
    if (!tp || tp.splashEach <= 0 || tp.groups <= 0) {
      strip.classList.add("hidden");
      strip.innerHTML = "";
    } else {
      strip.classList.remove("hidden");
      strip.innerHTML =
        `<span class="sb-row">真傷濺射 <b>${tp.groups}</b> 組</span>` +
        `<span class="sb-row">每敵棋 <b class="sb-true">${tp.splashEach}</b></span>` +
        `<span class="sb-row sb-base">基礎 ${tp.base} ＋ 成長/連動 +${tp.bonus}</span>`;
    }
  }
  // ③ 純乘區徽章（可開關、localStorage 記憶）
  paintMultZone();
}

// v1.8.x 流暢度：提示＋真傷拆解＋乘區＋血條合併到同一幀，避免連續多次寫 DOM 觸發重排。
// __test／無 requestAnimationFrame 時同步執行（測試與舊瀏覽器行為不變）。
let battlePaintRaf = 0;
function scheduleBattlePaint() {
  if (typeof __test !== "undefined" || typeof requestAnimationFrame !== "function") {
    paintBattlePreviews();
    updateBattleBars();
    return;
  }
  if (battlePaintRaf) return;
  battlePaintRaf = requestAnimationFrame(() => {
    battlePaintRaf = 0;
    paintBattlePreviews();
    updateBattleBars();
  });
}

function paintBattlePreviews() {
  renderFusionHints();
  paintPreBattleZones();
}
function renderBattle(opts) {
  refreshOpeningMulligan();
  const o = opts || {};
  hideFieldFusePreview();   // 重繪會銷毀滑過中的格子（mouseleave 不會發）→ 預覽面板一律先收
  // v1.5.2：結算結束／新回合的自動恢復——不在動畫與結算中就一定是「拿起」佈陣態
  if (!battle.animating && battle.phase !== "SETTLING" && isBoardDown()) setBoardLift(true);
  renderMonsterInfo();
  // 即時傷害預覽：放下紅色機制卡／白色物品卡後，棋盤上的數字立刻變
  // 呈現方式由「選項 → 傷害呈現」決定（buffed / arrow / plain / off）
  const displayMode = (typeof OPTIONS !== "undefined" ? OPTIONS.display : "buffed");
  // 棋盤
  const boardEl = document.getElementById("board");
  // v1.7.24：選牌快路徑——選取只影響手牌高亮與空白格 .targetable，棋盤不重建。
  bindMultZoneToggle();   // v1.7.25：乘區開關只綁一次
  if (o.handOnly) {
    refreshTargetableCells();
  } else {
    // v1.7.25：斬殺角標與血條預扣／拆解列共用同一份唯讀試算
    truePreviewCache = computeTruePreview();
    const preview = displayMode === "off" ? null : previewDamage();
    const effByCell = {};
    if (preview) preview.numbers.forEach(n => { effByCell[n.r + "," + n.c] = n; });
    refreshFuseReadyCells();   // 可熔合高光查表（全量重繪前重算一次）
    // v1.7.0：25 格先組進 DocumentFragment 再一次掛上棋盤 → 只觸發一次重排
    const canFragment = typeof document !== "undefined" && document &&
      typeof document.createDocumentFragment === "function";
    const frag = canFragment ? document.createDocumentFragment() : null;
    if (boardEl) {
      boardEl.innerHTML = "";
      for (let r = 0; r < CONFIG.gridSize; r++) {
        for (let c = 0; c < CONFIG.gridSize; c++) {
          const cellEl = buildBoardCell(r, c, effByCell, displayMode);
          if (frag) frag.appendChild(cellEl);
          else boardEl.appendChild(cellEl);
        }
      }
      if (frag) boardEl.appendChild(frag);
      refreshFuseArrows();   // v1.4.10：棋盤建成後重算融合方向箭頭（放卡／收回／開場都走這裡）
    }
  }

  // 手牌：分兩行渲染——上行＝藍色數字卡、下行＝紅色機制卡＋詛咒卡
  //（selectedHandIndex 仍是 battle.hand 的原始索引，與行無關）
  const blueRow = document.getElementById("hand-blue");
  const redRow = document.getElementById("hand-red");
  if (blueRow) blueRow.innerHTML = "";
  if (redRow) redRow.innerHTML = "";
  handElByIndex = {};   // 可熔合提示面板：手牌卡 DOM 索引表（每次重繪重建）
  battle.hand.forEach((card, i) => {
    const div = document.createElement("div");
    const lv = card.level ? `<span class="lvl">★${card.level}</span>` : "";
    if (card.type === "number") {
      const hint = diceHintParts(card);
      div.innerHTML = `<div class="card number ${i === battle.selectedHandIndex ? "selected" : ""} ${card.primed ? "primed" : ""}${hint.famClass}" data-desc="${cardDesc(card)}${card.primed ? " ／ 過載：打出或自動引爆時 ×3" : ""}">${numberFaceHtml(card)}${lv}${hint.iconHtml}${chargeTagHtml(card)}${card.primed ? `<span class="primed-tag">${pxInlineIcon("bolt")}</span>` : ""}</div>`;
    } else if (card.type === "curse") {
      div.innerHTML = `<div class="card curse ${i === battle.selectedHandIndex ? "selected" : ""}" data-desc="${cardDesc(card)}">${pxInlineIcon("curse")}${lv}</div>`;
    } else if (card.type === "mech") {
      const m = MECHANISMS[card.mech];
      div.innerHTML = `<div class="card mech ${card.mech && GREEN_MECHS && GREEN_MECHS.includes(card.mech) ? "green" : ""} ${i === battle.selectedHandIndex ? "selected" : ""}" data-desc="${cardDesc(card)}">${pxSvg(m.icon)}${lv}${mechBadgeHtml(card)}<div class="card-name">${m.name}</div></div>`;
    } else {
      const f = FUNC_CARDS[card.func];
      div.innerHTML = `<div class="card func ${i === battle.selectedHandIndex ? "selected" : ""}" data-desc="${cardDesc(card)}">${pxSvg(f.icon)}${lv}<div class="card-name">${f.name}</div></div>`;
    }
    const el = div.firstChild;
    handElByIndex[i] = el;   // 熔合提示滑過時要對這張卡加高亮
    // 發牌動畫：每張卡依序滑入
    if (battle.pendingDeal) {
      el.classList.add("deal");
      el.style.animationDelay = (i * 60) + "ms";
    }
    setupPointerDrag(el, { from: "hand", index: i }, card, () => selectHandCard(i));
    const row = card.type === "number" ? blueRow : redRow;
    if (row) row.appendChild(div);
  });
  battle.pendingDeal = false;

  // v1.3.5 手牌自動縮放：牌多時縮小卡寬塞進框內，不溢出、不出現原生捲軸
  fitHandRow(blueRow);
  fitHandRow(redRow);

  // v1.5.0 敵方棋子直接渲染在 #board 格內（buildBoardCell 的敵棋分支）——
  //   舊的獨立 3×3 怪物陣型（renderMonsterBoard）已整組移除
  renderBattleSide();     // 戰情側欄（怪物特性卡＋聖物欄）；v1.5.1 縮圖條已隨敵我共用棋盤移除
  // 左側可熔合提示面板（只讀盤面，不影響戰鬥狀態）：互動路徑合併到同一幀
  if (o.deferHints) {
    scheduleBattlePaint();   // v1.8.x：提示＋血條合併同一幀（原本血條是同步再寫一次）
  } else {
    cancelScheduledFusionHints();
    paintBattlePreviews();   // v1.7.25：提示＋真傷拆解＋乘區同一幀
    updateBattleBars();
  }
}

/* ============================================================
 * 【戰情側欄】（v1.3.6）右側單一垂直面板：戰報鈕 → 怪物特性卡 → 聖物欄
 *   怪物特性文字由 renderMonsterInfo() 寫進 #monster-trait（全畫面唯一一處）。
 *   v1.5.1 敵我共用 5×5 棋盤：怪物直接站上主棋盤（AI 3 的 enemy-board 資料），
 *   舊的迷你 3×3 縮圖（renderMonsterStrip／#monster-strip）已整組移除；
 *   這裡只負責聖物欄，避免同一段特性說明被兩個函式重複渲染。
 * ============================================================ */
function renderBattleSide() {
  const relicEl = document.getElementById("side-relic-body");
  if (!relicEl) return;
  const T = (s) => (typeof I18N !== "undefined" && I18N ? I18N.t(s) : s);
  const colon = typeof I18N !== "undefined" && I18N && I18N.active() ? ": " : "：";
  const rows = [];
  const board = (battle.board || []).flat().filter(Boolean);
  const numberCards = board.filter(c => c.type === "number").length;
  const mechCards = board.filter(c => c.type === "mech").length;
  const deckSize = (run.deck || []).length;
  const maxAct = run.maxAct || CONFIG.playerMaxAct || 50;
  const relicDisplay = (id, relic) => {
    const pending = (status, formula, active) => ({ status, formula, active: !!active });
    switch (id) {
      case "adrenaline":
        return pending(battle.relicAdrenalineUsed ? "本回合已觸發" : "待受擊",
          "受擊後抽 1 張牌；每回合限 1 次", battle.relicAdrenalineUsed);
      case "vampire_clock":
        return pending("傷害後回復 10%", "每次造成傷害後，回復總傷害的 10% 行動值", false);
      case "crucible":
        return pending("常駐 +8G", "每次融合成功獲得 8 金幣", true);
      case "supercoil":
        return pending("目前 +" + (mechCards * 2), "每張場上機制卡，結算傷害 +2", mechCards > 0);
      case "fuse":
        return pending("常駐免疫", "抵銷過載冷卻；受影響數字牌不減半", true);
      case "ice_hammer": {
        const frozen = (battle.frozenCells && battle.frozenCells.size) || 0;
        return pending(frozen ? "可清除 " + frozen + " 格" : "待凍結",
          "回合開始時清除所有凍結格", frozen > 0);
      }
      case "compass":
        return pending(run.pendingForge ? "強化已備妥" :
          (run.layer === 0 && !run.compassUsed ? "首勝待觸發" : "首勝已過"),
        "首場戰鬥勝利時，額外獲得 1 張自選強化卡", !!run.pendingForge);
      case "tongs":
        return pending("常駐 +2", "每次戰地熔合的真傷濺射額外 +2", true);
      case "scope":
        return pending(battle.roundPierceMult > 1 ? "已觸發 ×1.5" :
          (numberCards === 1 ? "可觸發 ×1.5" : "需 1 張數字牌"),
        "當回合只打 1 張數字牌時，傷害 ×1.5", battle.roundPierceMult > 1 || numberCards === 1);
      case "beads":
        return pending(deckSize <= 10 ? "生效 ×1.25" : "未達標 " + deckSize + " 張",
          "牌庫 ≤ 10 張時，所有傷害 ×1.25", deckSize <= 10);
      case "shard": {
        const active = run.act <= maxAct * 0.5;
        return pending(active ? "生效 ×1.5" :
          "未達標 " + Math.floor(run.act / maxAct * 100) + "%",
        "行動值 ≤ 50% 時，傷害 ×1.5；勝利不回血", active);
      }
      case "crucible_twin":
        return pending(battle.crucibleUsed ? "本回合已複製" : "待首張數字牌",
          "每回合首張數字牌複製 1 張同點卡到手牌", battle.crucibleUsed);
      case "bulwark": {
        const reflect = battle.roundBlock && battle.shield > 0
          ? Math.floor(battle.shield / 2)
          : 0;
        return pending(reflect > 0 ? "反彈 +" + reflect : "待格擋",
          "回合格擋時保留 50% 剩餘護盾並反彈等量傷害", reflect > 0);
      }
      case "hourglass": {
        if (!run.playLimit) return pending("未配置", "單回合放滿上限張牌時，額外判定融合", false);
        const remaining = Math.max(0, (run.playLimit || 0) - (battle.placedThisRound || 0));
        const ready = !!run.playLimit && remaining === 0 && !battle.hourglassUsed;
        return pending(battle.hourglassUsed ? "本回合已觸發" :
          (ready ? "達標待觸發" : "還差 " + remaining + " 張"),
        "單回合放滿 " + (run.playLimit || 0) + " 張牌時，額外判定融合", ready || battle.hourglassUsed);
      }
      case "scale": {
        const perHit = Math.min(6, Math.floor((run.gold || 0) / 50));
        return pending("目前 +" + perHit + "／擊",
          "每持有 50G，每擊 +1 基礎點數（上限 +6）", perHit > 0);
      }
      case "cube":
        return pending("常駐 ±2／+4", "回合開始手牌隨機 ±2；熔合真傷額外 +4", true);
      default:
        return pending("常駐", T(relic.desc || ""), true);
    }
  };
  // 局內與起手聖物共用列表；狀態直接讀取當前戰鬥條件。
  for (const id of (run.relics || [])) {
    const r = (typeof RELICS !== "undefined") ? (RELICS[id] || (typeof STARTER_RELICS !== "undefined" ? STARTER_RELICS[id] : null)) : null;
    if (r) {
      const state = relicDisplay(id, r);
      rows.push(`<div class="relic-row" title="${T(r.name)}${colon}${T(r.desc)}">` +
        `<div class="relic-top"><span class="relic-name-wrap"><span class="relic-icon px-inline-icon" aria-hidden="true">${getRelicIconSvg(id)}</span><span>${T(r.name)}</span></span>` +
        `<span class="state-pill${state.active ? " active" : ""}">${T(state.status)}</span></div>` +
        `<div class="sub-formula">${T(state.formula)}</div></div>`);
    }
  }
  // 商店永久被動（沿用舊聖物欄的顯示，加上 Tooltip）
  const passiveRows = [];
  for (const g of (typeof PASSIVE_GOODS !== "undefined" ? PASSIVE_GOODS : [])) {
    const n = (run.passives && run.passives[g.key]) || 0;
    if (n > 0) {
      const status = g.key === "hand" ? "常駐 +" + n + " 張"
        : (g.key === "recover" ? "常駐 +" + (n * 3) : "開局 +" + (n * 5));
      const formula = g.key === "hand" ? "每回合多抽 1 張 ×" + n
        : (g.key === "recover" ? "每次戰勝後恢復 +3 行動值 ×" + n
          : "每場戰鬥開場護盾 +5 ×" + n);
      passiveRows.push(`<div class="relic-row" title="${T(g.desc)}">` +
        `<div class="relic-top"><span class="relic-name-wrap"><span class="relic-icon">${g.icon}</span>${T(g.name)} ×${n}</span>` +
        `<span class="state-pill active">${T(status)}</span></div>` +
        `<div class="sub-formula">${T(formula)}</div></div>`);
    }
  }
  const all = rows.concat(passiveRows);
  const alert = typeof getLampBattleAlert === "function" ? getLampBattleAlert() : null;
  const alertMarkup = typeof lampBattleAlertMarkup === "function"
    ? lampBattleAlertMarkup(alert)
    : "";
  relicEl.innerHTML = alertMarkup + (all.length
    ? all.join("")
    : `<p class="relic-row relic-none">尚無聖物（精英／BOSS 掉落；商店可購永久強化）</p>`);
}

// 手牌行寬度自適應：n 張牌等寬塞進可用寬度（44px 下限；塞不下才縮）
function fitHandRow(row) {
  if (!row || !row.style || !row.style.setProperty) return;
  const count = row.children ? row.children.length : 0;
  if (!count) return;
  const MAXW = 472;   // 置中手牌框內寬上限（與右側 248px 動作欄保持安全間距）
  const w = Math.max(44, Math.min(60, Math.floor((MAXW - 4 * (count - 1)) / count)));
  row.style.setProperty("--cw", w + "px");
  if (row.classList) row.classList.toggle("crowded", w < 60);
}

/* ============================================================
 * 【即時傷害預覽】呼叫 calculateDamage 取得結算後數值（純計算，不改狀態）
 *   放置機制卡／使用道具後立刻反映在棋盤數字上
 * ============================================================ */
function previewDamage() {
  const res = calculateDamage(battle.board, {
    warp: battle.warpActive,
    warpAdd: battle.warpAdd || 0,
  });
  // 石像鬼：每張卡 -3（至少 1），預覽也要算進去才會跟實際結算一致
  // 狙擊：本回合無視怪物減傷 → 減傷不計入（棋盤上的物品卡尚未結算也要算）
  const mult = Math.max(battle.roundPierceMult > 1 ? battle.roundPierceMult : 1,
    typeof boardItemPierceMult === "function" ? boardItemPierceMult() : 1);
  const pierce = mult > 1;
  const exposed = battle.roundExpose === true ||
    (typeof boardItemHas === "function" && boardItemHas("expose"));
  const reduction = (hasMonsterTrait("gargoyle") && !pierce) ? 3 : 0;
  const numbers = res.numbers.map(n => ({
    r: n.r,
    c: n.c,
    raw: n.raw,
    value: Math.max(1, Math.round(n.value) - reduction),
  }));
  const base = numbers.reduce((s, n) => s + n.value, 0) + (res.bonus || 0);
  // 與 confirmAttack 同一條算式：狙擊乘算 → 破防易傷，兩者都以「額外一擊」送出
  const pierceBonus = pierce && base > 0
    ? Math.max(1, Math.round(base * (mult - 1))) : 0;
  const afterPierce = base + pierceBonus;
  const vulnerable = (exposed && afterPierce > 0)
    ? Math.max(1, Math.round(afterPierce * 0.3)) : 0;
  const itemBonus = pierceBonus + vulnerable;
  return {
    numbers,
    base,
    itemBonus,
    total: base + itemBonus,
    shield: res.shield,
  };
}

/* ============================================================
 * 【左側可熔合提示面板】（v1.4.6）容器 #battle-fusion-hints
 *   只讀盤面資料（findMerge），不改任何戰鬥狀態，也不插手結算：
 *     ① 棋盤上十字相鄰、確認攻擊時「一定自動熔合」的組合（金線標記 .auto）
 *     ② 其他可湊出的融合機會：手牌×棋盤／手牌×手牌／棋盤非相鄰（標「✋ 手牌」）
 *   v1.4.7 全面配對：掃描池＝手牌＋棋盤（物品卡 v1.4.6 起住手牌／棋盤，跨界配方自動涵蓋），
 *   兩兩跑 findMerge——順序敏感配方（雙子＋鏡像 vs 鏡像＋雙子）兩種順序都列出；
 *   同名卡 ★+1 升級照列、通用同類升星（generic）不入列避免洗版；
 *   奇蹟代價付不起也列出（半透明＋「金幣／行動值不足」），看得到目標才好規劃。
 *   滑過／點擊條目 → 對應的棋盤格或手牌卡加 .fuse-hint-glow 脈動，
 *   讓玩家一眼找到兩張材料（棋盤格用 cellEl、手牌用 renderBattle 建的索引表）。
 *   面板只在出牌鏡頭出現（CSS .view-stage 隱藏），超過 12 組由 .fh-list 內部捲動。
 * ============================================================ */
let handElByIndex = {};     // 手牌卡 DOM（索引＝battle.hand 位置；renderBattle 重建）
let fuseHintGlowEls = [];   // 目前被高亮的元素（滑離／換條目時清除）

const FUSE_HINT_MAX = 12;   // 面板最多列幾組（其餘靠捲動看不到，避免一次算太多）

function fuseHintAffordable(cost) {
  if (!cost) return true;
  if (cost.gold && run.gold < cost.gold) return false;
  if (cost.act && run.act <= cost.act) return false;
  return true;
}

// 代價缺哪樣：金幣不足／行動值不足／兩者都缺
function fuseHintLackText(cost) {
  if (!cost) return "";
  const noGold = cost.gold && run.gold < cost.gold;
  const noAct = cost.act && run.act <= cost.act;
  if (noGold && noAct) return "金幣／行動值不足";
  if (noGold) return "金幣不足";
  if (noAct) return "行動值不足";
  return "";
}

// 收集本回合所有「可湊出的融合組合」（v1.4.7 全面配對升級）
function fusionHintEntries() {
  const out = [];
  if (!battle.board) return out;
  const N = CONFIG.gridSize;
  // 手牌池（物品卡 v1.4.6 起也住手牌 → 跨界配方材料自動在池內）
  const pool = (battle.hand || []).map((h, idx) => ({ card: h, ref: { src: "hand", index: idx } }));
  // 棋盤池：多格卡以物件身分去重，ref 用錨點格（發光聯動找得到）
  const byObj = new Set();
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const cd = battle.board[r][c];
      if (!cd || byObj.has(cd)) continue;
      byObj.add(cd);
      const an = (cd.anchor && cd.anchor.r >= 0 && cd.anchor.c >= 0) ? cd.anchor : { r, c };
      pool.push({ card: cd, ref: { src: "board", r: an.r, c: an.c }, cells: shapeCells(cd, an.r, an.c) });
    }
  }
  // 以「產物＋兩張材料名」簽章去重：三張同名卡只提示一組，不洗版。
  // v1.4.9 修正：手牌裡有「同名卡」時，棋盤相鄰的那組（auto＝一定會熔合）不能被
  //   手牌搭配版蓋掉——同名時 auto 版優先，落點預演與金線標記才不會憑空消失。
  const seen = new Map();
  const add = (x, y, res, auto) => {
    const sig = cardName(res.card) + "＜" + cardName(x.card) + "＋" + cardName(y.card);
    const entry = {
      a: x.card, aRef: x.ref, b: y.card, bRef: y.ref,
      product: res.card,
      cost: res.cost || null,
      kind: res.kind,   // recipe / upgrade：熔合順序模擬用（配方優先，同 tryFieldMerge）
      affordable: fuseHintAffordable(res.cost),
      auto: !!auto,
    };
    const prev = seen.get(sig);
    if (prev) {
      if (auto && !prev.auto) {
        out.splice(out.indexOf(prev), 1, entry);   // 升級成 auto 版（棋盤相鄰一定發生）
        seen.set(sig, entry);
      }
      return;
    }
    seen.set(sig, entry);
    out.push(entry);
  };
  // 棋盤十字相鄰判定（以佔格兩兩比對，多格卡的身體格相鄰也算 auto）
  const crossAdj = (p, q) =>
    (p.r === q.r && Math.abs(p.c - q.c) === 1) || (p.c === q.c && Math.abs(p.r - q.r) === 1);
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const x = pool[i], y = pool[j];
      if (!x.card || !y.card || x.card === y.card) continue;
      // v1.5.1 敵方棋子不是融合材料（type 未定義，findMerge 會誤判成同名升級）
      if (x.card.owner === "enemy" || y.card.owner === "enemy") continue;
      const isAuto = x.ref.src === "board" && y.ref.src === "board" && x.cells && y.cells &&
        x.cells.some(px => y.cells.some(py => crossAdj(px, py)));
      // 正序（x 當主材料）
      const fwd = findMerge(x.card, y.card);
      if (fwd.ok && (fwd.kind === "recipe" || fwd.kind === "upgrade")) add(x, y, fwd, isAuto);
      // 反序：順序敏感配方（正反序產物不同）兩種順序都列出
      const bwd = findMerge(y.card, x.card);
      if (bwd.ok && (bwd.kind === "recipe" || bwd.kind === "upgrade") &&
          (!fwd.ok || fwd.kind === "generic" || cardName(bwd.card) !== cardName(fwd.card))) {
        add(y, x, bwd, isAuto);
      }
    }
  }
  // 自動熔合排最前面（確認攻擊一定發生），其餘照發現順序（stable sort）
  return out.sort((p, q) => (q.auto ? 1 : 0) - (p.auto ? 1 : 0));
}

function fuseHintChipHtml(card) {
  const cls = card.type === "mech" ? "mech"
    : card.type === "func" ? "func"
      : card.type === "curse" ? "curse" : "num";
  return `<span class="fh-chip ${cls}">${cardName(card)}</span>`;
}

/* 【產物落點預演】（v1.4.9）按「確認攻擊」之前就先算好每組自動熔合的產物會落在哪一格，
 *   讓玩家能先看落點決定機制卡怎麼擺（貼著落點放＝最高傷害）。
 *   - 放置邏輯與 tryFieldMerge 完全同一條：先放主材料錨點，放不下就掃第一個可放格
 *   - 多組同時熔合：照 tryFieldMerge 的偏好（配方優先、再掃描順序）逐組沙盤推演，
 *     前一組清掉的格與新產物的佔格都算進去，連鎖時落點也準
 *   - 純讀盤面模擬，不動任何戰鬥狀態；回 null＝盤面放不下（tryFieldMerge 會改塞手牌）
 */
function fuseLandingPlan(entries) {
  const N = CONFIG.gridSize;
  const grid = [];
  for (let r = 0; r < N; r++) {
    const row = [];
    for (let c = 0; c < N; c++) row.push(battle.board[r][c] || null);
    grid.push(row);
  }
  const anchorOf = (card, ref) =>
    (card && card.anchor && card.anchor.r >= 0 && card.anchor.c >= 0) ? card.anchor
      : (ref && ref.src === "board" ? { r: ref.r, c: ref.c } : null);
  // tryFieldMerge 的合併偏好：配方優先、其餘照掃描順序 → 模擬照同樣順序跑
  const autos = entries.map((e, i) => ({ e, i })).filter(x => x.e.auto)
    .sort((x, y) => ((y.e.kind === "recipe") ? 1 : 0) - ((x.e.kind === "recipe") ? 1 : 0));
  const landings = entries.map(() => null);
  for (const item of autos) {
    const e = item.e;
    const anA = anchorOf(e.a, e.aRef);
    const anB = anchorOf(e.b, e.bRef);
    const cellsA = anA ? shapeCells(e.a, anA.r, anA.c) : [];
    const cellsB = anB ? shapeCells(e.b, anB.r, anB.c) : [];
    const free = (r, c) => {
      if (!(r >= 0 && c >= 0 && r < N && c < N)) return false;
      const cd = grid[r][c];
      return !cd || cd === e.a || cd === e.b;   // 兩張材料即將清空 → 視為可放
    };
    const fit = (r, c) => {
      const cells = shapeCells(e.product, r, c);
      return cells.every(p => free(p.r, p.c)) ? cells : null;
    };
    let cells = null;
    let anchor = anA || anB;   // tryFieldMerge 放「掃描序第一張」的錨點；a 就是先掃到的那張
    if (anchor) cells = fit(anchor.r, anchor.c);
    if (!cells) {
      outer: for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          const tryCells = fit(r, c);
          if (tryCells) { cells = tryCells; anchor = { r, c }; break outer; }
        }
      }
    }
    if (cells) {
      cellsA.concat(cellsB).forEach(p => { if (grid[p.r]) grid[p.r][p.c] = null; });
      cells.forEach(p => { if (grid[p.r]) grid[p.r][p.c] = e.product; });
      landings[item.i] = { r: anchor.r, c: anchor.c, cells };
    }
    // cells === null：放不下（多格產物擠爆）→ tryFieldMerge 會把產物先塞進手牌
  }
  return landings;
}

function fuseHintCostHtml(cost) {
  if (!cost) return "";
  const parts = [];
  if (cost.gold) parts.push(cost.gold + "G");
  if (cost.act) parts.push(cost.act + " AP");
  return parts.length ? `<span class="fh-cost">${parts.join(" ")}</span>` : "";
}

let fuseHintPinEls = [];    // 落點 📍 大頭釘（highlightFuseHint 掛、clear 時摘）

function clearFuseHintGlow() {
  fuseHintGlowEls.forEach(el => {
    if (el && el.classList) {
      el.classList.remove("fuse-hint-glow");
      el.classList.remove("fuse-land-glow");
    }
  });
  fuseHintGlowEls = [];
  fuseHintPinEls.forEach(pin => { if (pin && typeof pin.remove === "function") pin.remove(); });
  fuseHintPinEls = [];
}

// 把一組提示的兩張材料標亮（棋盤格或手牌卡）＋標出產物落點（v1.4.9）
function highlightFuseHint(entry) {
  clearFuseHintGlow();
  [entry.aRef, entry.bRef].forEach(ref => {
    if (!ref) return;
    const el = ref.src === "board" ? cellEl(ref.r, ref.c) : handElByIndex[ref.index];
    if (el && el.classList) {
      el.classList.add("fuse-hint-glow");
      fuseHintGlowEls.push(el);
    }
  });
  // 產物落點：auto 熔合才預演（手牌搭配要等玩家放了才確定位置）
  if (!entry.auto || !entry.landing) return;
  const land = entry.landing;
  const el = cellEl(land.r, land.c);
  if (!el) return;
  const onMaterial = [entry.aRef, entry.bRef].some(ref =>
    ref && ref.src === "board" && ref.r === land.r && ref.c === land.c);
  // 落點不是材料格 → 綠框脈動；落點就是材料格（原地合成）→ 金框上補 📍 大頭釘
  if (!onMaterial && el.classList) {
    el.classList.add("fuse-land-glow");
    fuseHintGlowEls.push(el);
  }
  if (el.appendChild) {
    const pin = document.createElement("span");
    pin.className = "fuse-land-pin";
    pin.innerHTML = pxInlineIcon("ui_fuse_pin");
    el.appendChild(pin);
    fuseHintPinEls.push(pin);
  }
}

function renderFusionHints() {
  const list = document.getElementById("fusion-hint-list");
  const empty = document.getElementById("fusion-hint-empty");
  if (!list) return;
  clearFuseHintGlow();
  refreshFuseArrows();   // v1.4.10：方向箭頭與提示面板同一時間重算（戰地熔合完成後即時刷新）
  const entries = (battle.phase === "SETTLING" || battle.gameOver) ? [] : fusionHintEntries();
  list.innerHTML = "";
  const shown = entries.slice(0, FUSE_HINT_MAX);
  // v1.4.9 產物落點預演：auto 熔合先算好「按確認攻擊後產物會落在哪一格」
  const landings = fuseLandingPlan(shown);
  shown.forEach((entry, idx) => {
    entry.landing = landings[idx];
    const row = document.createElement("div");
    // v1.4.7：代價付不起 → 半透明＋附註（看得到目標，規劃下一步）
    row.className = "fh-row" + (entry.auto ? " auto" : "") +
      (entry.affordable === false ? " unaffordable" : "");
    // classList 也補上（測試假 DOM 的 classList 與 className 不同步；真實瀏覽器重複 add 無害）
    if (entry.auto) row.classList.add("auto");
    if (entry.affordable === false) row.classList.add("unaffordable");
    const fromHand = entry.aRef.src === "hand" || entry.bRef.src === "hand";
    const fusionPlus = typeof I18N !== "undefined" && I18N && I18N.active() ? "+" : "＋";
    const landingHtml = entry.auto
      ? (entry.landing
        ? `<span class="fh-land">${pxInlineIcon("ui_fuse_pin")} 第${entry.landing.r + 1}列第${entry.landing.c + 1}行</span>`
        : `<span class="fh-land">${pxInlineIcon("ui_fuse_pin")} 放不下→手牌</span>`)
      : "";
    row.innerHTML =
      fuseHintChipHtml(entry.a) +
      `<span class="fh-arrow">${fusionPlus}</span>` +
      fuseHintChipHtml(entry.b) +
      `<span class="fh-arrow">→</span>` +
      `<span class="fh-out">${cardName(entry.product)}</span>` +
      landingHtml +
      fuseHintCostHtml(entry.cost) +
      (entry.affordable === false ? `<span class="fh-lack">${fuseHintLackText(entry.cost)}</span>` : "") +
      (fromHand ? `<span class="fh-hand-tag">${pxInlineIcon("ui_hand_plus")} 手牌</span>` : "");
    row.addEventListener("mouseenter", () => highlightFuseHint(entry));
    row.addEventListener("mouseleave", clearFuseHintGlow);
    row.addEventListener("click", () => {
      const wasActive = !!(row.classList && row.classList.contains("active"));
      const kids = list.children || [];
      for (let i = 0; i < kids.length; i++) {
        if (kids[i] && kids[i].classList) kids[i].classList.remove("active");
      }
      if (wasActive) { clearFuseHintGlow(); return; }
      if (row.classList) row.classList.add("active");
      highlightFuseHint(entry);
    });
    list.appendChild(row);
  });
  if (empty) empty.classList.toggle("hidden", entries.length > 0);
}

/* ============================================================
 * 【雙鏡頭】圖一 觀戰／結算（stage）、圖二 出牌（play）
 *   切換時 CSS 會把棋盤「撿起來」：躺著 → 立正
 * ============================================================ */
function setBattleView(view, opts) {
  // v1.5.0 一鏡到底：觀戰／佈陣雙鏡頭已廢除，戰鬥畫面永遠停在正面 5×5 主戰場。
  //   保留函式簽名相容所有舊呼叫點（confirmAttack／startBattle／教學），一律收斂到 "play"。
  const next = "play";
  const changed = battle.view !== next;
  battle.view = next;
  const host = document.getElementById("battle-view");
  if (host && host.classList) {
    host.classList.remove("view-stage");
    host.classList.add("view-play");
  }
  // 鏡頭狀態變動後讓教學提示（refreshGuide）重新整理高亮目標
  if (changed) {
    if (!(opts && opts.silent) && typeof sfx !== "undefined") {
      sfx.play("pickup");
    }
    if (typeof tutorial !== "undefined" && tutorial.active) refreshGuide();
  }
  // v1.4.3：回到主戰場且不在結算演出中 → 清掉殘留特效（光球／跳字／高亮）
  if (!battle.animating) clearBattleFx();
  if (!battle.animating) renderFusionHints();   // 重算可熔合提示（含方向箭頭）
  renderDamagePanel();
}

/* ===== 傷害面板：結算時逐擊累加 ===== */
function renderDamagePanel() {
  const total = document.getElementById("damage-total");
  const note = document.getElementById("damage-note");
  if (total) total.textContent = String(battle.damageShown || 0);
  if (note) {
    note.textContent = battle.damageNote || (battle.damageShown ? "本回合累計" : "等待攻擊");
  }
}

function addDamageShown(amount, noteText) {
  battle.damageShown = Math.round((battle.damageShown || 0) + (amount || 0));
  if (noteText) battle.damageNote = noteText;
  renderDamagePanel();
  const total = document.getElementById("damage-total");
  if (total && total.classList) {
    total.classList.remove("bump");
    void total.offsetWidth;
    total.classList.add("bump");
  }
}

function resetDamageShown(noteText) {
  battle.damageShown = 0;
  battle.damageNote = noteText || "等待攻擊";
  renderDamagePanel();
}

/* ============================================================
 * 【動畫輔助】
 * ============================================================ */
// 放置後讓格子「拍」一下
function popCell(r, c) {
  const boardEl = document.getElementById("board");
  const cell = boardEl && boardEl.children ? boardEl.children[r * CONFIG.gridSize + c] : null;
  if (cell && cell.classList) cell.classList.add("pop");
}

// 格擋護盾光環（掛在玩家頭像上）
function addShieldAura() {
  const av = document.getElementById("player-avatar");
  if (!av || !av.appendChild) return;
  removeShieldAura();
  const s = document.createElement("span");
  s.className = "shield-aura";
  av.appendChild(s);
}

// 格擋護盾碎裂
function breakShieldAura() {
  const av = document.getElementById("player-avatar");
  if (!av || !av.children) return removeShieldAura();
  const aura = [...av.children].find(c => c && c.className === "shield-aura");
  if (!aura) return;
  if (aura.classList) aura.classList.add("shield-break");
  setTimeout(() => { if (aura.remove) aura.remove(); }, 460);
}

// 破防標記（怪物頭像的紅色碎盾 + 血條虛線）
function addExposeMark() {
  const av = document.getElementById("monster-avatar");
  if (av && av.appendChild) {
    removeExposeMark();
    const mark = document.createElement("span");
    mark.className = "expose-mark";
    mark.innerHTML = pxInlineIcon("ui_vuln_down");
    av.appendChild(mark);
  }
  const wrap = document.getElementById("monster-hp-wrap");
  if (wrap && wrap.classList) wrap.classList.add("exposed");
}

function removeExposeMark() {
  const av = document.getElementById("monster-avatar");
  if (av && av.children) {
    [...av.children].forEach(c => {
      if (c && c.className === "expose-mark" && c.remove) c.remove();
    });
  }
  const wrap = document.getElementById("monster-hp-wrap");
  if (wrap && wrap.classList) wrap.classList.remove("exposed");
}

// 回合結束清掉所有狀態標記
function clearRoundMarks() {
  removeExposeMark();
}

/* 怪物總 HP 歸零：先保留上一格血量，擊破節拍才縮條並閃滅。 */
let monsterHudDeath = null;

function getMonsterDeathHud() {
  const hud = document.getElementById("monster-hp-wrap")?.closest?.(".bv-monster");
  return hud?.classList && hud.style && typeof hud.addEventListener === "function" ? hud : null;
}

function prepareMonsterDeathHud(hud) {
  monsterHudDeath = { hud, finish: null, playing: null };
}

function rememberLethalMonsterHud(hpBefore) {
  if (monsterHudDeath || !(hpBefore > 0 && battle.monsterHp <= 0) || feedbackMotionOff()) return;
  const hud = getMonsterDeathHud();
  if (hud) prepareMonsterDeathHud(hud);
}

function clearMonsterDeathMarks() {
  const effect = monsterHudDeath;
  monsterHudDeath = null;
  if (effect) {
    effect.hud.classList.remove("hud-death-prepared", "hud-death-glitch");
    effect.hud.style.removeProperty("--hud-death-from");
    effect.finish?.();
  }
  const mWrap = document.getElementById("monster-hp-wrap");
  mWrap?.classList?.toggle("is-zero", battle.monsterHp <= 0);
  const avatar = document.getElementById("monster-avatar");
  avatar?.classList?.remove("monster-death");
  const scene = document.getElementById("stage-scene");
  scene?.classList?.remove("stage-dark");
}

async function playMonsterDeath() {
  if (!(battle.monsterHp <= 0)) return;
  if (monsterHudDeath?.playing) return monsterHudDeath.playing;
  const def = typeof MONSTER_TYPES !== "undefined" ? MONSTER_TYPES[battle.monsterType] : null;
  if (typeof sfx !== "undefined") sfx.play("slay");
  battle.damageNote = "擊破！";
  renderDamagePanel();
  log(`${def ? def.name : "怪物"} 被擊破，倒下！`);

  const hud = feedbackMotionOff() ? null : getMonsterDeathHud();
  const fill = document.getElementById("monster-hp");
  const label = document.getElementById("monster-hp-label");
  if (!hud || !fill || !label) { clearMonsterDeathMarks(); return; }
  if (monsterHudDeath?.hud !== hud) {
    clearMonsterDeathMarks();
    const width = fill.style?.width || "";
    const percent = width.endsWith("%") ? parseFloat(width) : 0;
    prepareMonsterDeathHud(hud, percent || 0);
  }
  const scene = document.getElementById("stage-scene");
  scene?.classList?.add("stage-dark");
  const effect = monsterHudDeath;
  effect.playing = new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      hud.removeEventListener("animationend", onEnd);
      effect.finish = null;
      resolve();
    };
    const onEnd = e => {
      if (e.target === hud && e.animationName === "hudGlitchKill") finish();
    };
    const timer = setTimeout(finish, 550);
    effect.finish = finish;
    hud.addEventListener("animationend", onEnd);
    hud.classList.add("hud-death-glitch");
  });
  return effect.playing;
}

function removeShieldAura() {
  const av = document.getElementById("player-avatar");
  if (!av || !av.children) return;
  [...av.children].forEach(child => {
    if (child.className === "shield-aura" && child.remove) child.remove();
  });
}

// 玩家血條綠色閃光（治療 / 吸血）
function flashHpGreen() {
  const bar = document.getElementById("player-hp");
  if (!bar || !bar.classList) return;
  bar.classList.remove("hp-flash-green");
  void bar.offsetWidth;
  bar.classList.add("hp-flash-green");
}
