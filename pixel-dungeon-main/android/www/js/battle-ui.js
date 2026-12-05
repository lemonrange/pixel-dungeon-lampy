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

// 蓄力骰的蓄能進度角標（⚡N/2）；已過載時不顯示（改由 primed 紅光＋💥角標表示）
function chargeTagHtml(card) {
  if (card.type !== "number" || card.dice !== "charge" || card.primed) return "";
  return `<span class="charge-tag">⚡${Math.min(2, card.chargeRounds || 0)}/2</span>`;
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
  return t ? `<span class="mech-badge">${t}</span>` : "";
}

function cardHtml(card) {
  const lv = card.level ? `<span class="lvl">★${card.level}</span>` : "";
  if (card.type === "number") {
    const hint = diceHintParts(card);
    return `<div class="card number big${hint.famClass}">${numberFace(card)}${lv}${hint.iconHtml}${chargeTagHtml(card)}</div>`;
  }
  if (card.type === "curse") {
    return `<div class="card curse big">☠${lv}</div>`;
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
function refreshFuseReadyCells() {
  fuseReadyCache = (typeof fuseReadyCells === "function") ? fuseReadyCells() : new Set();
}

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
    el.innerHTML = `<span class="fa-dir">${dir}</span><span class="fa-prod">→ ${cardName(p.res.card)}</span>`;
    el.style.left = ((p.c + p.c2 + 1) / 2 / N * 100) + "%";   // 兩格中心＝接縫正中（百分比不受字體縮放影響）
    el.style.top = ((p.r + p.r2 + 1) / 2 / N * 100) + "%";
    stage.appendChild(el);
    fuseArrowEls.push(el);
  }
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
  if (card && fuseReadyCache && fuseReadyCache.has(r + "," + c)) cell.classList.add("fuse-ready");
  // 選了手牌時，空格子輕微發光提示（柔和，不刺眼）
  if (!card && battle.selectedHandIndex >= 0) cell.classList.add("targetable");
  // 冰霜法師：凍結格不能放卡
  if (!card && battle.frozenCells && battle.frozenCells.has(r + "," + c)) {
    cell.classList.add("frozen");
    cell.textContent = "❄";
    cell.setAttribute("data-desc", "被冰霜法師凍結：本回合不能放卡");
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
      } else if (card.type === "curse") { cell.classList.add("curse-cell"); cell.textContent = "☠"; }
      else cell.innerHTML = (card.type === "mech"
        ? pxSvg(MECHANISMS[card.mech].icon) + mechBadgeHtml(card)
        : pxSvg(FUNC_CARDS[card.func].icon));
    } else {
      cell.classList.add("multi-body");
    }
    cell.setAttribute("data-desc", cardDesc(card) + liveDesc);
  }
  setupPointerDrag(cell, card ? { from: "board", r, c } : null, card,
    () => { if (battle.board[r][c]) removeFromCell(r, c); else placeOnCell(r, c); });
  // v1.4.5 點選放置流程的熔合預覽：已選手牌滑過空格 → 即時預覽戰地熔合；
  // 拖曳流程由 drag.js 直接呼叫（pointer capture 期間 mouseenter 不會落到格子）
  cell.addEventListener("mouseenter", (e) => {
    if (battle.animating || battle.gameOver || battle.phase === "SETTLING") return;
    if (battle.selectedHandIndex < 0 || battle.board[r][c]) return;
    const sel = battle.hand[battle.selectedHandIndex];
    if (sel) showFieldFusePreview(sel, r, c, e.clientX, e.clientY);
  });
  cell.addEventListener("mouseleave", hideFieldFusePreview);
  return cell;
}

// v1.4.3：只重建傳入座標集合的棋盤格（戰地熔合用，避免結算動畫途中整盤 innerHTML 重建造成閃爍）
// cells：[{r,c}] 或 Set<"r,c">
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

function hideFieldFusePreview() {
  if (fieldFusePreviewEl && fieldFusePreviewEl.remove) fieldFusePreviewEl.remove();
  fieldFusePreviewEl = null;
  fieldFuseCells.forEach(el => { if (el && el.classList) el.classList.remove("preview-fuse"); });
  fieldFuseCells = [];
}

function showFieldFusePreview(card, r, c, x, y) {
  hideFieldFusePreview();
  if (battle.animating || battle.gameOver) return;
  const info = previewFieldFusionAt(card, r, c);
  if (!info) return;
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
  title.textContent = "⚗️ 戰地熔合預覽（確認攻擊時自動合成）";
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
  // 游標跟隨：往右下偏移避開拖曳鬼影；快撞視窗邊緣就翻到左側／夾在上下緣內
  const px = (typeof x === "number") ? x : 0;
  const py = (typeof y === "number") ? y : 0;
  const vw = (typeof window !== "undefined" && window.innerWidth) || 1280;
  const vh = (typeof window !== "undefined" && window.innerHeight) || 900;
  panel.style.left = (px + 22 + 300 > vw ? Math.max(8, px - 320) : px + 22) + "px";
  panel.style.top = Math.max(8, Math.min(py - 24, vh - 150)) + "px";
}

function renderBattle() {
  hideFieldFusePreview();   // 重繪會銷毀滑過中的格子（mouseleave 不會發）→ 預覽面板一律先收
  renderMonsterInfo();
  // 即時傷害預覽：放下紅色機制卡／白色物品卡後，棋盤上的數字立刻變
  // 呈現方式由「選項 → 傷害呈現」決定（buffed / arrow / plain / off）
  const displayMode = (typeof OPTIONS !== "undefined" ? OPTIONS.display : "buffed");
  const preview = displayMode === "off" ? null : previewDamage();
  const effByCell = {};
  if (preview) preview.numbers.forEach(n => { effByCell[n.r + "," + n.c] = n; });
  // 棋盤
  const boardEl = document.getElementById("board");
  refreshFuseReadyCells();   // 可熔合高光查表（全量重繪前重算一次）
  boardEl.innerHTML = "";
  for (let r = 0; r < CONFIG.gridSize; r++) {
    for (let c = 0; c < CONFIG.gridSize; c++) {
      boardEl.appendChild(buildBoardCell(r, c, effByCell, displayMode));
    }
  }
  refreshFuseArrows();   // v1.4.10：棋盤建成後重算融合方向箭頭（放卡／收回／開場都走這裡）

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
      div.innerHTML = `<div class="card number ${i === battle.selectedHandIndex ? "selected" : ""} ${card.primed ? "primed" : ""}${hint.famClass}" data-desc="${cardDesc(card)}${card.primed ? " ／ 💥 過載：打出或自動引爆時 ×3" : ""}">${numberFace(card)}${lv}${hint.iconHtml}${chargeTagHtml(card)}${card.primed ? `<span class="primed-tag">💥</span>` : ""}</div>`;
    } else if (card.type === "curse") {
      div.innerHTML = `<div class="card curse ${i === battle.selectedHandIndex ? "selected" : ""}" data-desc="${cardDesc(card)}">☠${lv}</div>`;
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

  renderMonsterBoard();
  renderMonsterStrip();   // 出牌鏡頭怪物縮圖條（迷你陣型＋特性）
  renderBattleSide();     // 戰情側欄（怪物特性卡＋聖物欄）
  renderFusionHints();    // 左側可熔合提示面板（只讀盤面，不影響戰鬥狀態）
  updateBattleBars();
}

/* ============================================================
 * 【出牌鏡頭怪物縮圖條】（v1.3.5）佈陣時直接看怪物 3×3 陣型與特性，
 *   不必來回切觀戰鏡頭（次元魔鏡複製最高點數、時鐘守衛限放 3 張等）
 * ============================================================ */
function renderMonsterStrip() {
  const wrap = document.getElementById("monster-strip");
  if (!wrap) return;
  const def = MONSTER_TYPES[battle.monsterType];
  if (!def) { wrap.innerHTML = ""; return; }
  const extraKey = battle.monsterExtraTrait || null;
  const extraDef = extraKey
    ? Object.keys(MONSTER_TYPES).find(k => MONSTER_TYPES[k].trait === extraKey && k !== battle.monsterType)
    : null;
  let mini = "";
  for (let r = 0; r < CONFIG.monsterGridSize; r++) {
    for (let c = 0; c < CONFIG.monsterGridSize; c++) {
      const card = battle.monsterBoard[r] && battle.monsterBoard[r][c];
      mini += `<span class="mmini${card ? " filled" : ""}">${
        card ? (card.type === "number" ? card.value : "⚙") : ""}</span>`;
    }
  }
  // v1.3.6：縮圖條只留「頭像＋3×3 陣型＋名稱」，特性文字統一由 #monster-trait 顯示，
  // 避免同一段特性說明在畫面上出現兩次（原本中央橫幅／紫框底部／側欄各一份）
  wrap.innerHTML =
    `<span class="ms-ava">${pxSvg(def.icon)}</span>` +
    `<div class="ms-board">${mini}</div>` +
    `<p class="ms-name">${extraDef ? def.name + " × " + MONSTER_TYPES[extraDef].name : def.name}</p>`;
}

/* ============================================================
 * 【戰情側欄】（v1.3.6）右側單一垂直面板：戰報鈕 → 怪物特性卡 → 聖物欄
 *   怪物特性文字由 renderMonsterInfo() 寫進 #monster-trait（全畫面唯一一處），
 *   3×3 陣型縮圖由 renderMonsterStrip() 寫進卡片內的 #monster-strip；
 *   這裡只負責聖物欄，避免同一段特性說明被兩個函式重複渲染。
 * ============================================================ */
function renderBattleSide() {
  const relicEl = document.getElementById("side-relic-body");
  if (!relicEl) return;
  const T = (s) => (typeof I18N !== "undefined" && I18N ? I18N.t(s) : s);
  const rows = [];
  // 局內聖物（Run Relics）：精英／BOSS 掉落；滑鼠停留顯示 Tooltip（title）
  for (const id of (run.relics || [])) {
    const r = (typeof RELICS !== "undefined") ? RELICS[id] : null;
    if (r) {
      rows.push(`<p class="relic-row" title="${T(r.name)}：${T(r.desc)}">${r.icon} ${T(r.name)}</p>`);
    }
  }
  // 商店永久被動（沿用舊聖物欄的顯示，加上 Tooltip）
  const passiveRows = [];
  for (const g of (typeof PASSIVE_GOODS !== "undefined" ? PASSIVE_GOODS : [])) {
    const n = (run.passives && run.passives[g.key]) || 0;
    if (n > 0) passiveRows.push(`<p class="relic-row" title="${T(g.desc)}">${g.icon} ${T(g.name)} ×${n}</p>`);
  }
  const all = rows.concat(passiveRows);
  relicEl.innerHTML = all.length
    ? all.join("")
    : `<p class="relic-row relic-none">尚無聖物（精英／BOSS 掉落；商店可購永久強化）</p>`;
}

// 手牌行寬度自適應：n 張牌等寬塞進可用寬度（44px 下限；塞不下才縮）
function fitHandRow(row) {
  if (!row || !row.style || !row.style.setProperty) return;
  const count = row.children ? row.children.length : 0;
  if (!count) return;
  const MAXW = 716;   // 手牌框內寬上限（1000px 版面 − 側欄與 padding 後的安全值）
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
    pin.textContent = "📍";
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
    const landingHtml = entry.auto
      ? (entry.landing
        ? `<span class="fh-land">📍 第${entry.landing.r + 1}列第${entry.landing.c + 1}行</span>`
        : `<span class="fh-land">📍 放不下→手牌</span>`)
      : "";
    row.innerHTML =
      fuseHintChipHtml(entry.a) +
      `<span class="fh-arrow">＋</span>` +
      fuseHintChipHtml(entry.b) +
      `<span class="fh-arrow">→</span>` +
      `<span class="fh-out">${cardName(entry.product)}</span>` +
      landingHtml +
      fuseHintCostHtml(entry.cost) +
      (entry.affordable === false ? `<span class="fh-lack">${fuseHintLackText(entry.cost)}</span>` : "") +
      (fromHand ? `<span class="fh-hand-tag">✋ 手牌</span>` : "");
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
  const next = view === "play" ? "play" : "stage";
  const changed = battle.view !== next;
  battle.view = next;
  const host = document.getElementById("battle-view");
  if (host && host.classList) {
    host.classList.toggle("view-stage", next === "stage");
    host.classList.toggle("view-play", next === "play");
  }
  // 切鏡頭後讓教學提示（refreshGuide）重新整理高亮目標
  if (changed) {
    if (!(opts && opts.silent) && typeof sfx !== "undefined") {
      sfx.play(next === "play" ? "pickup" : "putdown");
    }
    if (typeof tutorial !== "undefined" && tutorial.active) refreshGuide();
  }
  // v1.4.3：切回佈陣鏡頭且不在結算演出中 → 清掉殘留特效（光球／跳字／高亮）。
  //   結算中偷看（board-catcher）不算：不能誤殺正在飛行/落地的結算特效
  if (next === "play" && !battle.animating) clearBattleFx();
  if (next === "play" && !battle.animating) renderFusionHints();   // 回佈陣鏡頭：重算可熔合提示（含方向箭頭）
  if (next === "stage") clearFuseArrows();   // v1.4.10：進結算／觀戰鏡頭，融合方向箭頭立即退場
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
    mark.textContent = "🔻";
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

/* ============================================================
 * 【怪物死亡演出】白閃 → 抖動 → 碎成像素 → 聚光燈熄滅
 *   playMonsterDeath 回傳 Promise，結算流程 await 它播完才進勝利畫面
 * ============================================================ */
function clearMonsterDeathMarks() {
  ["monster-avatar", "monster-board"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.classList) el.classList.remove("monster-death", "monster-board-dead");
  });
  const scene = document.getElementById("stage-scene");
  if (scene && scene.classList) scene.classList.remove("stage-dark");
}

async function playMonsterDeath() {
  const mAvatar = document.getElementById("monster-avatar");
  const mBoard = document.getElementById("monster-board");
  const scene = document.getElementById("stage-scene");
  const def = (typeof MONSTER_TYPES !== "undefined") ? MONSTER_TYPES[battle.monsterType] : null;

  clearMonsterDeathMarks();
  if (mAvatar && mAvatar.classList) {
    void mAvatar.offsetWidth;           // 強制 reflow，動畫才會重播
    mAvatar.classList.add("monster-death");
  }
  if (mBoard && mBoard.classList) mBoard.classList.add("monster-board-dead");
  if (scene && scene.classList) scene.classList.add("stage-dark");
  if (typeof monsterDeathPixels === "function") monsterDeathPixels(mAvatar, 18);
  if (typeof sfx !== "undefined") sfx.play("slay");

  battle.damageNote = "擊破！";
  renderDamagePanel();
  log(`💀 ${def ? def.name : "怪物"} 被擊破，倒下！`);

  await sleep(CONFIG.animDeathMs != null ? CONFIG.animDeathMs : 720);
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