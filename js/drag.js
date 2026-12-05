"use strict";


/* ============================================================
 * 【Pointer 拖曳系統】滑鼠 + 觸控
 *
 * 效能契約（v1.7.0）：
 *   1. pointermove 一律經 requestAnimationFrame 節流：高更新率滑鼠每秒數百次
 *      事件，合併成「每幀最多處理一次」，DOM 查詢與樣式寫入只發生在幀內。
 *   2. 同一格內移動只更新鬼影位置，不重算預覽、不重建節點。
 *   3. 高亮只記錄實際加過 class 的元素，收起時逐一摘除；
 *      絕不 document.querySelectorAll 全文件掃描（那會強制樣式重算）。
 *   4. 鬼影位移走 transform: translate3d（GPU 合成），不動 left/top。
 * ============================================================ */
let drag = null;

function setupPointerDrag(el, src, card, clickAction) {
  el.addEventListener("pointerdown", (e) => {
    if (battle.animating || battle.gameOver) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    drag = {
      ...(src || {}),
      pointerId: e.pointerId, targetEl: el,
      startX: e.clientX, startY: e.clientY,
      active: false, ghost: null, card, clickAction,
      overCell: null, overHand: false,
      overKey: "",          // 上一幀懸停的格子／手牌簽章（同格不重算）
      hoverIdx: -1
    };
  });
}

/* 本次拖曳動過 class 的格子：收起時只還原這幾個（不全文件掃描） */
let dragTouchedEls = [];

function markDragClass(el, cls) {
  if (!el || !el.classList) return;
  el.classList.add(cls);
  if (dragTouchedEls.indexOf(el) < 0) dragTouchedEls.push(el);
}

// 清除清單：.drag-over／.preview-ok／.preview-bad／.preview-star／.preview-fuse
// （只走本次動過的節點，不再全文件 querySelectorAll）
function clearDragHighlights() {
  if (!dragTouchedEls.length) return;
  for (let i = 0; i < dragTouchedEls.length; i++) {
    const el = dragTouchedEls[i];
    if (!el || !el.classList) continue;
    el.classList.remove("drag-over", "preview-ok", "preview-bad", "preview-star", "preview-fuse");
  }
  dragTouchedEls = [];
}

// 棋盤格索引：直接走 children 迴圈，不展開成陣列（每幀都跑，省配置）
function boardCellIndexOf(boardEl, cell) {
  if (!boardEl || !boardEl.children || !cell) return -1;
  const kids = boardEl.children;
  for (let i = 0; i < kids.length; i++) if (kids[i] === cell) return i;
  return -1;
}

// 拖曳多格卡時的空間預覽：合法＝綠框、非法＝紅虛線，並對會被機制影響的數字卡加星號
// v1.3.0：支援 rowcol／all／diag 範圍，超新星骰／過載蓄力骰預覽周圍 8 格濺射對象
function previewPlacement(card, r, c) {
  const boardEl = document.getElementById("board");
  if (!card || !boardEl || !boardEl.children || !battle.board) return;
  const chk = canPlaceAt(card, r, c);
  const cells = shapeCells(card, r, c);
  cells.forEach(p => {
    if (p.r < 0 || p.c < 0 || p.r >= CONFIG.gridSize || p.c >= CONFIG.gridSize) return;
    const el = boardEl.children[p.r * CONFIG.gridSize + p.c];
    if (el) markDragClass(el, chk.ok ? "preview-ok" : "preview-bad");
  });
  // 特殊骰：預覽放置後的濺射／引爆對象（周圍 8 格的數字卡）
  if (chk.ok && card.type === "number" &&
      (card.dice === "supernova" || (card.dice === "charge" && card.primed))) {
    markScopeCells(boardEl, cells, "around");
    return;
  }
  if (!chk.ok || card.type !== "mech") return;
  // 機制卡：標出會被吃到的數字卡
  markScopeCells(boardEl, cells, (mechParams(card).scope || "around"));
}

// 依 scope 標出會被影響的數字卡（preview-star）：位置策略看得見
function markScopeCells(boardEl, cells, scope) {
  for (let rr = 0; rr < CONFIG.gridSize; rr++) {
    for (let cc = 0; cc < CONFIG.gridSize; cc++) {
      const cell = battle.board[rr][cc];
      if (!cell || cell.type !== "number") continue;
      const hit = cells.some(p => {
        if (scope === "row") return p.r === rr;
        if (scope === "col") return p.c === cc;
        if (scope === "rowcol") return p.r === rr || p.c === cc;
        if (scope === "cross") return Math.abs(p.r - rr) + Math.abs(p.c - cc) === 1;
        if (scope === "diag") return Math.abs(p.r - rr) === Math.abs(p.c - cc);
        if (scope === "all") return true;
        return Math.abs(p.r - rr) <= 1 && Math.abs(p.c - cc) <= 1;   // around（預設）
      });
      if (!hit) continue;
      const el = boardEl.children[rr * CONFIG.gridSize + cc];
      if (el) markDragClass(el, "preview-star");
    }
  }
}

/* pointermove 節流：只留最後一個事件，每個畫面幀處理一次 */
let dragMoveEvent = null;
let dragMoveRaf = 0;

function scheduleDragMove(e) {
  dragMoveEvent = e;
  if (dragMoveRaf) return;
  const run = () => {
    dragMoveRaf = 0;
    const ev = dragMoveEvent;
    dragMoveEvent = null;
    if (ev) handleDragMove(ev);
  };
  if (typeof requestAnimationFrame === "function") dragMoveRaf = requestAnimationFrame(run);
  else dragMoveRaf = setTimeout(run, 16);
}

function cancelScheduledDragMove() {
  if (!dragMoveRaf) return;
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(dragMoveRaf);
  else clearTimeout(dragMoveRaf);
  dragMoveRaf = 0;
  dragMoveEvent = null;
}

// 鬼影位移：只寫 transform（合成層），不再碰 left/top 觸發版面重算
function moveDragGhost(x, y) {
  if (!drag || !drag.ghost || !drag.ghost.style) return;
  drag.ghost.style.transform =
    "translate3d(" + x + "px, " + y + "px, 0) translate(-50%, -50%)";
}

function handleDragMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.from) return;
  if (!drag.active) {
    if (Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) < 8) return;
    drag.active = true;
    try { drag.targetEl.setPointerCapture(e.pointerId); } catch (err) {}
    battle.selectedHandIndex = -1;
    document.body.classList.add("is-dragging");
    hideFieldFusePreview();   // 點選流程殘留的預覽先收掉，拖到格子上會重新計算
    hideEnemyAuraPreview();
    const g = document.createElement("div");
    g.className = "drag-ghost";
    if (g.style) { g.style.left = "0px"; g.style.top = "0px"; }
    if (typeof cardHtml === "function") g.innerHTML = cardHtml(drag.card);
    document.body.appendChild(g);
    drag.ghost = g;
  }
  moveDragGhost(e.clientX, e.clientY);
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const cell = under && under.closest ? under.closest(".cell") : null;
  const hand = !cell && under && under.closest ? under.closest("#hand") : null;
  // 同一格／同一區塊內移動：只更新鬼影，預覽與 class 一律不重算（省掉每幀 DOM 查詢）
  const key = cell ? ("cell:" + boardCellIndexOf(document.getElementById("board"), cell))
    : (hand ? "hand" : "");
  if (key && key === drag.overKey) return;
  drag.overKey = key;
  drag.overCell = cell;
  drag.overHand = !!hand;
  clearDragHighlights();
  hideFieldFusePreview();   // 離開格子／懸在非格子上：先收，進到格子上方再重算
  hideEnemyAuraPreview();   // v1.5.1 敵方光環警告預覽：同步收
  if (cell) {
    markDragClass(cell, "drag-over");
    if (drag.from === "hand" && drag.card) {
      const boardEl = document.getElementById("board");
      const idx = boardCellIndexOf(boardEl, cell);
      if (idx >= 0) {
        const rr = Math.floor(idx / CONFIG.gridSize), cc = idx % CONFIG.gridSize;
        previewPlacement(drag.card, rr, cc);
        // v1.4.5 戰地熔合放置預覽：這格放下去會自動合成 → 游標旁浮出「A＋B→產物」
        showFieldFusePreview(drag.card, rr, cc, e.clientX, e.clientY);
        // v1.5.1 敵方光環警告預覽：機制卡光環範圍涵蓋敵方棋子 → 該格紅框脈動＋數值預演
        showEnemyAuraPreview(drag.card, rr, cc);
      }
    }
    return;
  }
  if (hand) markDragClass(hand, "drag-over");
}

document.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  scheduleDragMove(e);
});

document.addEventListener("pointerup", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  cancelScheduledDragMove();
  const d = drag;
  drag = null;
  if (d.active) {
    let cell = d.overCell;
    let hand = d.overHand ? document.getElementById("hand") : null;
    if (!cell && !hand) {
      const under = document.elementFromPoint(e.clientX, e.clientY);
      cell = under && under.closest ? under.closest(".cell") : null;
      hand = under && under.closest ? under.closest("#hand") : null;
    }
    if (cell) {
      const idx = boardCellIndexOf(document.getElementById("board"), cell);
      onDropCell(Math.floor(idx / CONFIG.gridSize), idx % CONFIG.gridSize, d);
    } else if (hand) {
      onDropHand(d);
    } else {
      log("拖曳沒有放到棋盤格子或手牌區，卡牌已放回原位。");
    }
    if (d.ghost) d.ghost.remove();
    document.body.classList.remove("is-dragging");
    clearDragHighlights();
    hideFieldFusePreview();   // 放下／取消拖曳：預覽面板跟著收
    hideEnemyAuraPreview();
  } else if (d.clickAction) {
    d.clickAction();
  }
});

document.addEventListener("pointercancel", () => {
  cancelScheduledDragMove();
  if (!drag) return;
  if (drag.ghost) drag.ghost.remove();
  document.body.classList.remove("is-dragging");
  clearDragHighlights();
  hideFieldFusePreview();
  hideEnemyAuraPreview();
  drag = null;
});
