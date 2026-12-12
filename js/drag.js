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
    if (drag) { e.preventDefault(); return; }   // 單一拖曳所有權：不覆蓋進行中的拖曳
    if (battle.animating || battle.gameOver) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    drag = {
      ...(src || {}),
      pointerId: e.pointerId, targetEl: el,
      startX: e.clientX, startY: e.clientY,
      active: false, ghost: null, card, clickAction,
      overCell: null, overHand: false,
      overHandEl: null, hoverIdx: -1, hoverBoard: null, hoverPhase: null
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

function hitTestBoard(x, y) {
  const under = document.elementFromPoint(x, y);
  const hand = under && under.closest ? under.closest("#hand") : null;
  if (hand) return { kind: "hand", el: hand };

  const board = document.getElementById("board");
  const candidate = under && under.closest ? under.closest(".cell") : null;
  const directIdx = candidate ? boardCellIndexOf(board, candidate) : -1;
  const total = CONFIG.gridSize * CONFIG.gridSize;
  if (directIdx >= 0 && directIdx < total) {
    return { kind: "cell", r: Math.floor(directIdx / CONFIG.gridSize), c: directIdx % CONFIG.gridSize, el: candidate };
  }
  // 抽屜或外框擋在上面時，不穿透到棋格；只有露出的格縫才吸附。
  if (under !== board || !board) return null;
  const n = CONFIG.gridSize;
  let nearest = -1;
  let best = Infinity;
  for (let i = 0; i < total && i < board.children.length; i++) {
    const rect = board.children[i].getBoundingClientRect();
    const dx = Math.max(rect.left - x, x - rect.right, 0);
    const dy = Math.max(rect.top - y, y - rect.bottom, 0);
    if (dx && dy) continue;  // 雙軸格縫交叉處沒有明確落點。
    if (dx + dy < best) {
      nearest = i;
      best = dx + dy;
    }
  }
  return nearest < 0 ? null : { kind: "cell", r: Math.floor(nearest / n), c: nearest % n, el: board.children[nearest] };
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
    // 配對快照：拖曳期間棋盤固定，只建一次（R1）
    drag.fuseSnapshot = (typeof buildBasePairSnapshot === "function") ? buildBasePairSnapshot() : null;
  }
  moveDragGhost(e.clientX, e.clientY);
  const hit = hitTestBoard(e.clientX, e.clientY);
  const cell = hit && hit.kind === "cell" ? hit.el : null;
  const hand = hit && hit.kind === "hand" ? hit.el : null;
  const idx = hit && hit.kind === "cell" ? hit.r * CONFIG.gridSize + hit.c : -1;
  const hoverIdx = cell ? idx : -1;
  const board = cell ? battle.board : null;
  const phase = cell ? battle.phase : null;
  // 同一 DOM 目標（含盤外）不重建預覽；重繪後同索引的新格子仍須更新。
  if (cell === drag.overCell && hand === drag.overHandEl && hoverIdx === drag.hoverIdx &&
      board === drag.hoverBoard && phase === drag.hoverPhase) return;
  drag.overCell = cell;
  drag.overHand = !!hand;
  drag.overHandEl = hand;
  drag.hoverIdx = hoverIdx;
  drag.hoverBoard = board;
  drag.hoverPhase = phase;
  clearDragHighlights();
  hideFieldFusePreview();
  hideEnemyAuraPreview();
  if (cell) {
    markDragClass(cell, "drag-over");
    if (drag.from === "hand" && drag.card) {
      const rr = hit.r, cc = hit.c;
      previewPlacement(drag.card, rr, cc);
      showFieldFusePreview(drag.card, rr, cc, e.clientX, e.clientY, drag.fuseSnapshot);
      showEnemyAuraPreview(drag.card, rr, cc);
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
  handleDragMove(e);   // 放手前同步最後座標，讓最後一格高亮與落點共用同一判定
  cancelScheduledDragMove();
  const d = drag;
  drag = null;
  if (d.active) {
    const hit = hitTestBoard(e.clientX, e.clientY);
    if (hit && hit.kind === "cell") {
      onDropCell(hit.r, hit.c, d);
    } else if (hit && hit.kind === "hand") {
      onDropHand(d);
    } else {
      log("拖曳沒有放到棋盤格子或手牌區，卡牌已放回原位。");
    }
    teardownDrag(d);   // 放下：統一清理 rAF／鬼影／捕捉／高亮／預覽
  } else if (d.clickAction) {
    d.clickAction();
  }
});

/* 統一清理：pointercancel／失焦／capture 遺失都走這裡（pointerup 另含落子分派） */
function teardownDrag(d) {
  cancelScheduledDragMove();
  try { d.targetEl.releasePointerCapture(d.pointerId); } catch (err) {}
  if (d.ghost && d.ghost.remove) d.ghost.remove();
  document.body.classList.remove("is-dragging");
  clearDragHighlights();
  hideFieldFusePreview();
  hideEnemyAuraPreview();
}

document.addEventListener("pointercancel", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;   // 只受理擁有指標的 cancel
  teardownDrag(drag);
  drag = null;
});

window.addEventListener("blur", () => {
  if (!drag) return;
  teardownDrag(drag);
  drag = null;
});

document.addEventListener("lostpointercapture", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  // 觸控會先捕捉卡面子節點；子節點把捕捉移交給卡片時，不取消拖曳。
  if (e.target !== drag.targetEl && e.target !== document) return;
  teardownDrag(drag);
  drag = null;
});
